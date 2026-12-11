// Guest Rooms data: rooms, stays (one booking, one or more rooms), settings, invoices.
import { sb, must, members } from '../lib/supabase.js'
import { addDays, parseYmd } from '../lib/time.js'
import { createInvoice } from '../lib/club.js'

export const gr = sb.schema('guestrooms')

export const ROOM_STATUS = ['Available', 'Booked', 'Occupied', 'Vacant', 'Storage', 'Out of Order', 'Attention Required']
export const STAY_STATUS = { hold: 'Hold', confirmed: 'Confirmed', checked_in: 'Checked In', checked_out: 'Checked Out', canceled: 'Canceled' }
export const FLAGS = ['Frequent Guest', 'Needs Call-Back', 'Special Request', 'Blacklist']
export const DEFAULTS = { checkIn: '14:00', checkOut: '11:00', cancelFee: 50, cancelHours: 24, reminderHours: 48, emails: false }

export const nightsOf = s => Math.round((parseYmd(s.check_out) - parseYmd(s.check_in)) / 864e5)
// Each night of a stay ("2026-12-12", "2026-12-13" for a 12th to 14th stay).
export const nightList = (from, to) => { const out = []; for (let d = from; d < to; d = addDays(d, 1)) out.push(d); return out }
const mmmd = d => parseYmd(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
export const stayDates = s => `${mmmd(s.check_in)} to ${mmmd(s.check_out)}`
export const money = n => '$' + Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })

export async function loadRooms() {
  return must(gr.from('rooms').select('*').eq('active', true).order('sort'))
}
export async function loadSettings() {
  const r = await must(gr.from('settings').select('data').limit(1))
  return { ...DEFAULTS, ...(r[0]?.data || {}) }
}
export async function saveSettings(data) {
  await must(gr.from('settings').update({ data }).eq('org_id', '00000000-0000-4000-8000-000000000001'))
}
export async function saveRoom(id, patch) {
  await must(gr.from('rooms').update(patch).eq('id', id))
}
export async function setRoomStatus(id, status) {
  const { error } = await gr.rpc('set_room_status', { p_room: id, p_status: status })
  if (error) throw new Error(error.message)
}

// Stays touching [from, to): live ones and canceled ones, each with its rooms ([{ room_id, rate }]).
export async function loadStays(from, to) {
  const stays = await must(gr.from('stays').select('*').lt('check_in', to).gt('check_out', from).order('check_in'))
  if (!stays.length) return []
  const links = await must(gr.from('stay_rooms').select('stay_id,room_id,rate').in('stay_id', stays.map(s => s.id)))
  return stays.map(s => ({ ...s, rooms: links.filter(l => l.stay_id === s.id) }))
}
export async function getStay(id) {
  const s = (await must(gr.from('stays').select('*').eq('id', id)))[0]
  if (!s) return null
  return { ...s, rooms: await must(gr.from('stay_rooms').select('stay_id,room_id,rate').eq('stay_id', id)) }
}

// Rooms with no live stay on any night in [from, to).
export async function freeRooms(rooms, from, to, ignoreStay) {
  const busy = new Set()
  for (const s of await loadStays(from, to)) if (s.status !== 'canceled' && s.id !== ignoreStay) s.rooms.forEach(r => busy.add(r.room_id))
  return rooms.filter(r => !busy.has(r.id))
}

// Overnight guests go in the shared Guest Book (club.members, status guest).
export async function searchGuests(q) {
  const s = String(q || '').trim().replace(/[%_,()]/g, '')
  if (s.length < 2) return []
  const w = s.split(/\s+/)
  let query = members().select('id,first_name,last_name,phone,email,status,sponsor_id').eq('status', 'guest')
  query = w.length > 1 ? query.ilike('first_name', `${w[0]}%`).ilike('last_name', `${w.slice(1).join(' ')}%`) : query.or(`first_name.ilike.%${s}%,last_name.ilike.%${s}%`)
  return must(query.order('last_name').limit(8))
}
async function guestRecord(g, sponsorId) {
  if (g.id) return g.id
  const parts = g.name.trim().split(/\s+/)
  const last = parts.length > 1 ? parts.pop() : ''
  const row = { first_name: parts.join(' '), last_name: last, status: 'guest', sponsor_id: sponsorId || null, phone: g.phone || null, email: g.email || null }
  return (await must(members().insert(row).select('id')))[0].id
}

// A new booking starts on Hold.
export async function createStay({ member, guest, from, to, rooms, occupants = '', arrival = '' }) {
  const guestId = await guestRecord(guest, member?.id).catch(() => null)
  const stay = (await must(gr.from('stays').insert({
    status: 'hold', member_id: member?.id || null, sponsor: member?.name || '', sponsor_email: member?.email || '',
    guest_id: guestId, guest: guest.name.trim(), guest_phone: guest.phone || '', guest_email: guest.email || '',
    occupants, arrival, check_in: from, check_out: to,
  }).select()))[0]
  try {
    await must(gr.from('stay_rooms').insert(rooms.map(r => ({ stay_id: stay.id, room_id: r.id, rate: r.rate }))))
  } catch (e) {
    await gr.from('stays').delete().eq('id', stay.id)
    throw e
  }
  return stay.id
}
export async function updateStay(id, patch) {
  return (await must(gr.from('stays').update(patch).eq('id', id).select()))[0]
}
// Swap a stay's rooms (dates already saved). Rates follow each room's current rate.
export async function setStayRooms(id, rooms) {
  const cur = await must(gr.from('stay_rooms').select('room_id').eq('stay_id', id))
  const want = new Set(rooms.map(r => r.id))
  const drop = cur.filter(c => !want.has(c.room_id)).map(c => c.room_id)
  if (drop.length) await must(gr.from('stay_rooms').delete().eq('stay_id', id).in('room_id', drop))
  const add = rooms.filter(r => !cur.some(c => c.room_id === r.id))
  if (add.length) await must(gr.from('stay_rooms').insert(add.map(r => ({ stay_id: id, room_id: r.id, rate: r.rate }))))
}

// Status changes move the rooms along: check in makes them Occupied, check out makes them Vacant.
export async function moveStay(stay, status) {
  const patch = { status }
  if (status === 'confirmed') patch.confirmed_at = new Date().toISOString()
  const s = await updateStay(stay.id, patch)
  const roomStatus = status === 'checked_in' ? 'Occupied' : status === 'checked_out' ? 'Vacant' : null
  if (roomStatus) await Promise.all(stay.rooms.map(r => setRoomStatus(r.room_id, roomStatus)))
  return s
}

// What a stay bills: every night it ran, or for a no-show every night until we heard from them;
// a canceled stay bills the cancellation fee per room when it was charged.
export function billLines(stay, rooms, set) {
  const name = id => rooms.find(r => r.id === id)?.name || 'Room'
  if (stay.status === 'canceled') {
    if (!stay.cancel_fee) return []
    return stay.rooms.map(r => ({ label: `${name(r.room_id)}, cancellation`, amount: Number(set.cancelFee) || 0 }))
  }
  let nights = nightsOf(stay)
  if (stay.no_show) nights = stay.heard_from ? Math.max(0, Math.min(nights, Math.round((parseYmd(stay.heard_from) - parseYmd(stay.check_in)) / 864e5))) : nights
  return stay.rooms.map(r => ({ label: `${name(r.room_id)}, ${nights} night${nights === 1 ? '' : 's'} at ${money(r.rate)}${stay.no_show ? ' (no-show)' : ''}`, amount: nights * Number(r.rate) }))
}

// The invoice for a stay, in the shared invoice system. Made once; opened after that.
export async function invoiceFor(stay, rooms, set) {
  if (stay.invoice_id) return stay.invoice_id
  const lines = billLines(stay, rooms, set)
  const inv = await createInvoice({
    stay_id: stay.id, day: stay.check_out,
    head: { title: stay.guest, sponsor: stay.sponsor, member_id: stay.member_id, email: stay.sponsor_email, phone: stay.guest_phone, contact: stay.guest },
    data: {
      kind: 'stay', timing: stayDates(stay) + ', ' + stay.check_out.slice(0, 4), guests: '', blocks: [], bev: [], setup: '', menuToRead: '',
      charges: lines.map((l, i) => ({ id: 'r' + i, label: l.label, src: 'fixed', amount: String(l.amount), house: false, tax: 0 })),
    },
  })
  await updateStay(stay.id, { invoice_id: inv.id })
  return inv.id
}

// Confirmation and reminder emails: wired to Resend, off until Settings turns them on.
export async function sendStayEmail(stayId, kind) {
  const { data, error } = await sb.functions.invoke('guest-room-email', { body: { stayId, kind } })
  if (error) throw new Error(error.message)
  return data
}

// Tonight's overnight guests (guest, sponsor, guest count) for the dashboard and dining.
export async function overnightsOn(day) {
  const { data, error } = await gr.rpc('overnights_on', { p_day: day })
  if (error) return []
  return data || []
}
