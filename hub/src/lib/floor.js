// Reads T's Tables data: rooms and table types (config), each room's default standard layout,
// and event layouts from the shared calendar. Nothing here writes to floorplans.
import { sb, fp, must } from './supabase.js'
import { tinfo, isSvc, chairCounts } from './tdraw.js'

export async function loadFloor() {
  const [cfg, stds] = await Promise.all([
    must(fp.from('layouts').select('data').eq('kind', 'config').order('updated_at', { ascending: false }).limit(1)),
    must(fp.from('layouts').select('id,room,name,data,updated_at').eq('kind', 'standard').eq('is_default', true)),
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
  return { rooms, types: c.types || {} }
}

export function tablesOf(items, types) {
  return items.filter(i => i.kind === 'table').map(i => {
    const T = tinfo(i, types)
    const seats = i.seats ? chairCounts(i).n : 0
    return { id: String(i.label || i.id), label: String(i.label || ''), item: i, T, seats, service: isSvc(T) && !seats }
  }).filter(t => !t.service && t.label)
}

// Event layouts that touch a date. One row per event; rooms listed in data.event.rooms.
export async function loadEvents(date) {
  const [rows, hub] = await Promise.all([
    must(fp.from('layouts').select('id,name,data').eq('kind', 'layout')),
    // Club Calendar events with rooms close those rooms too.
    must(sb.schema('club').from('events').select('id,title,rooms').lte('start_date', date).gte('end_date', date)).catch(() => []),
  ])
  const fromHub = hub.filter(e => e.rooms?.length).map(e => ({ id: 'club-' + e.id, name: e.title, rooms: e.rooms, data: null, club: true }))
  return [...rows.filter(r => {
    const e = r.data?.event || {}
    if (!e.date) return false
    const end = e.multi && e.endDate ? e.endDate : e.date
    return date >= e.date && date <= end
  }).map(r => ({ id: r.id, name: r.data.event.name || leaf(r.name), rooms: r.data.event.rooms || [], data: r.data })), ...fromHub]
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

// Room availability for a day: events close rooms; manager day overrides win over defaults.
export function roomState(room, { events, roomDays, settings }) {
  const ev = events.find(e => e.rooms.includes(room.key))
  if (ev) return { open: false, reason: ev.name, event: ev }
  const o = roomDays.find(r => r.room === room.key)
  if (o) return { open: o.open, reason: o.open ? '' : 'Closed today', override: true }
  const closed = (settings.roomsClosedByDefault || []).includes(room.key)
  if (!room.tables.length) return { open: false, reason: 'No standard layout' }
  return { open: !closed, reason: closed ? 'Closed by default' : '' }
}
