// Reads T's Tables data: rooms and table types (config), each room's default standard layout,
// and event layouts from the shared calendar. Nothing here writes to floorplans.
import { fp, must } from './supabase.js'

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
    return { key: k, name: R.name, w: R.w, h: R.h, poly: R.poly, cuts: R.cuts, std, tables, fixtures: std?.data?.fixtures || [], items: std?.data?.items || [] }
  })
  return { rooms, types: c.types || {} }
}

export function tablesOf(items, types) {
  return items.filter(i => i.kind === 'table').map(i => {
    const t = types[i.type] || {}
    const seats = i.seats ?? t.seats ?? 0
    return { id: String(i.label || i.id), label: String(i.label || ''), x: i.x, y: i.y, rot: i.rot || 0, w: t.w || 36, h: t.h || 36, shape: t.shape || 'rect', seats, max: t.max || seats, service: t.group === 'service' }
  }).filter(t => !t.service)
}

// Event layouts that touch a date. One row per event; rooms listed in data.event.rooms.
export async function loadEvents(date) {
  const rows = await must(fp.from('layouts').select('id,name,data').eq('kind', 'layout'))
  return rows.filter(r => {
    const e = r.data?.event || {}
    if (!e.date) return false
    const end = e.multi && e.endDate ? e.endDate : e.date
    return date >= e.date && date <= end
  }).map(r => ({ id: r.id, name: r.data.event.name || leaf(r.name), rooms: r.data.event.rooms || [], data: r.data }))
}
const leaf = s => String(s || '').split('/').pop()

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
