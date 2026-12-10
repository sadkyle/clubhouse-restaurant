// Reads T's Tables data: rooms and table types (config), each room's default standard layout,
// and event layouts from the shared calendar. Nothing here writes to floorplans.
import { sb, fp, must } from './supabase.js'
import { tinfo, isSvc, chairCounts } from './tdraw.js'

export async function loadFloor() {
  const [cfg, stds, places] = await Promise.all([
    must(fp.from('layouts').select('data').eq('kind', 'config').order('updated_at', { ascending: false }).limit(1)),
    must(fp.from('layouts').select('id,room,name,data,updated_at').eq('kind', 'standard').eq('is_default', true)),
    must(sb.schema('club').from('places').select('id,name,kind,seats,more,sort').order('sort').order('name')).catch(() => []),
  ])
  const c = cfg[0]?.data || { rooms: {}, roomOrder: [], types: {} }
  const order = (c.roomOrder || Object.keys(c.rooms)).filter(k => c.rooms[k] && !c.rooms[k].hidden && !c.rooms[k].gone)
  const standards = {}
  for (const s of stds) standards[s.room] = s
  const rooms = order.map(k => {
    const R = c.rooms[k], std = standards[k]
    const tables = tablesOf(std?.data?.items || [], c.types)
    return { key: k, name: R.name, w: R.w, h: R.h, poly: R.poly, cuts: R.cuts, rr: R.rr, std, tables, fixtures: std?.data?.fixtures || [], items: std?.data?.items || [] }
  })
  // Spaces from the shared list: private spaces and walk-in spaces become rooms of tiles, one tile per space.
  const space = (key, name, list) => {
    if (!list.length) return null
    const cols = 2, tw = 132, th = 72, gap = 24
    const items = list.map((p, i) => ({ id: 'pl-' + p.id, kind: 'table', type: '_space', label: p.name, seats: p.seats || 0, rot: 0,
      x: gap + (i % cols) * (tw + gap) + tw / 2, y: gap + Math.floor(i / cols) * (th + gap) + th / 2 }))
    const tables = items.map(i => ({ id: i.label, label: i.label, item: i, T: SPACE_T, seats: i.seats || null, service: false, space: true }))
    return { key, name, w: gap + cols * (tw + gap), h: gap + Math.ceil(list.length / cols) * (th + gap), tables, fixtures: [], items, more: list.every(p => p.more) }
  }
  const extra = [space('private', 'Private', places.filter(p => p.kind === 'private')), space('outside', 'Outside', places.filter(p => p.kind === 'walkin'))].filter(Boolean)
  return { rooms: [...rooms, ...extra], types: { ...(c.types || {}), _space: SPACE_T } }
}
const SPACE_T = { name: 'Space', group: 'dining', shape: 'rect', w: 132, h: 72, seats: 0 }

export function tablesOf(items, types) {
  return items.filter(i => i.kind === 'table').map(i => {
    const T = tinfo(i, types)
    const seats = i.seats ? chairCounts(i).n : 0
    return { id: String(i.label || i.id), label: String(i.label || ''), item: i, T, seats, service: isSvc(T) && !seats }
  }).filter(t => !t.service && t.label)
}

// Event layouts that touch a date. One row per event; rooms listed in data.event.rooms.
// win = [startMin, endMin] when the event has times (rooms close only then), or null for all day.
const hm = t => { if (!t) return null; const [h, m] = String(t).split(':').map(Number); return h * 60 + (m || 0) }
const clock = m => { const h = Math.floor(m / 60) % 24, mm = String(m % 60).padStart(2, '0'); return `${h % 12 || 12}:${mm} ${h < 12 ? 'AM' : 'PM'}` }
const winOf = (s, e) => { const a = hm(s), b = hm(e); return a == null || b == null || b <= a ? null : [a, b] }
export async function loadEvents(date) {
  const club = sb.schema('club')
  const [rows, hub, times] = await Promise.all([
    must(fp.from('layouts').select('id,name,data').eq('kind', 'layout')),
    // Club Calendar events with rooms close those rooms too.
    must(club.from('events').select('id,title,rooms,start_time,end_time,floor_id').eq('draft', false).lte('start_date', date).gte('end_date', date)).catch(() => []),
    must(club.from('floor_times').select('layout_id,start_time,end_time')).catch(() => []),
  ])
  const onDay = r => {
    const e = r.data?.event || {}
    if (!e.date) return false
    const end = e.multi && e.endDate ? e.endDate : e.date
    return date >= e.date && date <= end
  }
  // A floor plan linked to an event is that event: one closure, the event's times, both sets of rooms.
  const linked = new Set(hub.map(e => e.floor_id).filter(Boolean))
  const fromHub = hub.map(e => {
    const plan = e.floor_id && rows.find(r => r.id === e.floor_id)
    const rooms = [...new Set([...(e.rooms || []), ...(plan?.data?.event?.rooms || [])])]
    return { id: 'club-' + e.id, name: e.title, rooms, data: plan?.data || null, club: true, win: winOf(e.start_time, e.end_time) }
  }).filter(e => e.rooms.length)
  const fromFloor = rows.filter(r => onDay(r) && !linked.has(r.id)).map(r => {
    const t = times.find(x => x.layout_id === r.id)
    const rooms = r.data.event.rooms || []
    // No times of its own: borrow them from a Club Calendar event that shares a room that day.
    const twin = !t && fromHub.find(h => h.win && h.rooms.some(k => rooms.includes(k)))
    return { id: r.id, name: r.data.event.name || leaf(r.name), rooms, data: r.data, win: t ? winOf(t.start_time, t.end_time) : twin ? twin.win : null }
  })
  return [...fromFloor, ...fromHub]
}
const leaf = s => String(s || '').split('/').pop()

// Every dated event, for calendar markers: [{ name, rooms, start, end }].
export async function loadEventRanges() {
  const rows = await must(fp.from('layouts').select('id,name,data').eq('kind', 'layout'))
  return rows.filter(r => r.data?.event?.date).map(r => {
    const e = r.data.event
    return { id: r.id, name: e.name || leaf(r.name), rooms: e.rooms || [], start: e.date, end: e.multi && e.endDate ? e.endDate : e.date }
  })
}

// Room availability: events close rooms (all day, or only where their times overlap win); manager day overrides win over defaults.
// win: [startMin, endMin] for the meal or booking being checked; null checks the whole day.
export const eventApplies = (e, win) => !e.win || !win || (e.win[0] < win[1] && win[0] < e.win[1])
export function roomState(room, { events, roomDays, settings, win = null }) {
  const ev = events.find(e => e.rooms.includes(room.key) && eventApplies(e, win))
  if (ev) return { open: false, reason: ev.name, event: ev }
  const o = roomDays.find(r => r.room === room.key)
  const ow = o && !o.open ? winOf(o.start_time, o.end_time) : null
  // A block for a time only closes the room where it overlaps what is being checked.
  if (o && (o.open || !ow || !win || (ow[0] < win[1] && win[0] < ow[1]))) return { open: o.open, reason: o.open ? '' : ow ? `Closed ${clock(ow[0])} to ${clock(ow[1])}` : 'Closed today', override: true }
  // Rarely used spaces (More spaces) are closed unless opened for the day.
  const closed = room.more || (settings.roomsClosedByDefault || []).includes(room.key)
  if (!room.tables.length) return { open: false, reason: 'No standard layout' }
  return { open: !closed, reason: closed ? 'Closed by default' : '' }
}
export const statesFor = (rooms, day, settings, win) => Object.fromEntries(rooms.map(r => [r.key, roomState(r, { events: day.events || [], roomDays: day.roomDays || [], settings, win })]))
// Meal windows: lunch runs until dinner starts, dinner runs to the end of the day.
export function mealWin(meal, settings) {
  const d = hm(settings.dinnerStart || '17:30')
  return meal === 'dinner' ? [d, 24 * 60] : [0, d]
}
// A booking at a time: the event has to be running when the party is due.
export const bookingWin = t => { const m = hm(t); return m == null ? null : [m, m + 1] }
