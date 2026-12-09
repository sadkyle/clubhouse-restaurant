// Shared club calendar (club.events), saved places, and Function Sheets day sheets (fsheets.sheets).
import { sb, fp, must } from './supabase.js'
import { loadEventRanges } from './floor.js'
import { addDays } from './time.js'

export const club = sb.schema('club')
export const fs = sb.schema('fsheets')

// Every day an event covers, start to end.
export function daysOf(ev) {
  const out = []
  for (let d = ev.start_date; d <= ev.end_date && out.length < 60; d = addDays(d, 1)) out.push(d)
  return out
}

// outlook: false leaves out Outlook-only items, 'events' keeps the ones tagged Club or Private event,
// true keeps them all (the calendar filters them itself).
// Outlook "Club Closed" entries are ignored: closures live in Reservations settings.
const clubClosed = e => e.source === 'outlook' && /^\s*club\s+closed\b/i.test(e.title || '')
export async function listEvents(from, to, { outlook = false } = {}) {
  const rows = (await must(club.from('events').select('*').lte('start_date', to).gte('end_date', from).order('start_date').order('title'))).filter(e => !clubClosed(e))
  if (outlook === true) return rows
  if (outlook === 'events' && rows.some(e => e.source === 'outlook')) {
    const tags = await eventTags().catch(() => ({}))
    return rows.filter(e => isEvent(e, tags))
  }
  return rows.filter(e => e.source !== 'outlook')
}

// Tags on any calendar event: { key: tag }. An Outlook series is tagged once for all its dates.
export const TAGS = [['club', 'Club event'], ['private', 'Private event'], ['meeting', 'Meeting']]
export const tagKey = e => e.outlook_series || e.outlook_id || e.id
export const tagOf = (e, tags) => tags[tagKey(e)] || ''
// Counts as an event (dashboard, Function Sheets): hub events unless tagged Meeting, Outlook items once tagged Club or Private.
export const isEvent = (e, tags) => {
  const t = tagOf(e, tags)
  return e.source === 'outlook' ? t === 'club' || t === 'private' : t !== 'meeting'
}
export async function eventTags() {
  const rows = await must(club.from('event_tags').select('key,tag'))
  return Object.fromEntries(rows.map(r => [r.key, r.tag]))
}
export async function setEventTag(key, tag) {
  if (!tag) { await must(club.from('event_tags').delete().eq('key', key)); return }
  await must(club.from('event_tags').upsert({ key, tag, updated_at: new Date().toISOString() }, { onConflict: 'key' }))
}

// Floor plan links (club.events.floor_id = a T's Tables layout id).
export async function linkFloor(eventId, floorId) {
  // One event per plan: a plan moved here leaves the event it was on.
  if (floorId) await must(club.from('events').update({ floor_id: null }).eq('floor_id', floorId).neq('id', eventId))
  await must(club.from('events').update({ floor_id: floorId || null }).eq('id', eventId))
  if (!floorId) return
  // The event holds the times. The plan's own times move onto it (when it has none) and the plan's copy goes.
  const [ev] = await must(club.from('events').select('start_time,end_time').eq('id', eventId))
  const [t] = await must(club.from('floor_times').select('start_time,end_time').eq('layout_id', floorId))
  if (t && ev && !ev.start_time && !ev.end_time) await must(club.from('events').update({ start_time: t.start_time, end_time: t.end_time }).eq('id', eventId))
  if (t) await must(club.from('floor_times').delete().eq('layout_id', floorId))
}
// Unlink a function sheet and keep both: the sheets move to a copy of the event. Returns the copy's id.
export async function splitSheets(eventId) {
  const { data, error } = await club.rpc('split_sheets', { p_event: eventId })
  if (error) throw new Error(error.message)
  return data
}

// T's Tables addresses. open: a linked plan. create: a new plan filled in from the event.
export function floorUrl(ev, rooms = []) {
  if (ev.floor_id) return `/floorplans/?open=${encodeURIComponent(ev.floor_id)}`
  const q = new URLSearchParams({ new: '1', event: ev.id, name: ev.title || '', date: ev.start_date || '' })
  if (ev.end_date && ev.end_date !== ev.start_date) q.set('end', ev.end_date)
  if (ev.start_time) q.set('start', String(ev.start_time).slice(0, 5))
  if (ev.end_time) q.set('until', String(ev.end_time).slice(0, 5))
  if (ev.host) q.set('host', ev.host)
  const rk = (ev.rooms || []).filter(k => !rooms.length || rooms.some(r => r.key === k))
  if (rk.length) q.set('rooms', rk.join(','))
  return `/floorplans/?${q}`
}

export async function getEvent(id) {
  const rows = await must(club.from('events').select('*').eq('id', id).limit(1))
  return rows[0] || null
}
export async function saveEvent(ev) {
  const { id, created_at, updated_at, created_by, org_id, location_id, ...body } = ev
  body.start_time = body.start_time || null
  body.end_time = body.end_time || null
  // Edited in the hub: the daily ForeTees pull stops changing its name, date and times.
  if (id && body.source === 'foretees') body.source = 'hub'
  if (id) return (await must(club.from('events').update(body).eq('id', id).select()))[0]
  return (await must(club.from('events').insert(body).select()))[0]
}
export async function deleteEvent(id) {
  await must(club.from('events').delete().eq('id', id))
}

// Floor plan events from T's Tables, for the calendar: [{ id, name, rooms, start, end }].
export async function floorEvents() {
  try { return await loadEventRanges() } catch { return [] }
}

// Dining rooms from T's Tables config, in her order.
export async function diningRooms() {
  const cfg = await must(fp.from('layouts').select('data').eq('kind', 'config').order('updated_at', { ascending: false }).limit(1))
  const c = cfg[0]?.data || { rooms: {}, roomOrder: [] }
  const order = (c.roomOrder || Object.keys(c.rooms)).filter(k => c.rooms[k] && !c.rooms[k].gone)
  return order.map(k => ({ key: k, name: c.rooms[k].name }))
}

export async function listPlaces() {
  return must(club.from('places').select('id,name,sort').order('sort').order('name'))
}
export async function addPlace(name) {
  return (await must(club.from('places').insert({ name }).select()))[0]
}

export async function sheetsFor(eventId) {
  return must(fs.from('sheets').select('*').eq('event_id', eventId).order('day'))
}
export async function sheetDaysIn(eventIds) {
  if (!eventIds.length) return []
  return must(fs.from('sheets').select('event_id,day').in('event_id', eventIds))
}
export async function saveSheet(eventId, day, data) {
  return (await must(fs.from('sheets').upsert({ event_id: eventId, day, data }, { onConflict: 'event_id,day' }).select()))[0]
}

// Package library and Function Sheets settings (one row per org).
const ORG = '00000000-0000-4000-8000-000000000001'
export async function listPackages() {
  return must(fs.from('packages').select('*').eq('active', true).order('sort').order('name'))
}
export async function savePackage(p) {
  const { id, updated_at, org_id, location_id, ...body } = p
  if (id) return (await must(fs.from('packages').update(body).eq('id', id).select()))[0]
  return (await must(fs.from('packages').insert(body).select()))[0]
}
export async function removePackage(id) {
  await must(fs.from('packages').update({ active: false }).eq('id', id))
}
export async function getSettings() {
  const rows = await must(fs.from('settings').select('data').eq('org_id', ORG).limit(1))
  return rows[0]?.data || null
}
export async function saveSettings(data) {
  await must(fs.from('settings').upsert({ org_id: ORG, data }, { onConflict: 'org_id' }))
}
export async function removePlace(id) {
  await must(club.from('places').delete().eq('id', id))
}

// Invoices (managers only by RLS). The public view goes through invoice_public(token).
export async function listInvoices() {
  return must(fs.from('invoices').select('id,event_id,day,head,status,sent_at,created_at,token').order('day', { ascending: false, nullsFirst: true }).order('created_at', { ascending: false }))
}
export async function getInvoice(id) {
  return (await must(fs.from('invoices').select('*').eq('id', id).limit(1)))[0] || null
}
export async function createInvoice(row) {
  return (await must(fs.from('invoices').insert(row).select()))[0]
}
export async function saveInvoice(id, patch) {
  await must(fs.from('invoices').update(patch).eq('id', id))
}
export async function deleteInvoice(id) {
  await must(fs.from('invoices').delete().eq('id', id))
}
export async function publicInvoice(token) {
  const { data, error } = await fs.rpc('invoice_public', { p_token: token })
  if (error) throw new Error(error.message)
  return data
}

// Start and end times for T's floor plan events (kept on the hub side).
export async function floorTimes() {
  return must(club.from('floor_times').select('layout_id,start_time,end_time'))
}
export async function saveFloorTime(layoutId, start, end) {
  if (!start && !end) { await must(club.from('floor_times').delete().eq('layout_id', layoutId)); return }
  await must(club.from('floor_times').upsert({ layout_id: layoutId, start_time: start || null, end_time: end || null }, { onConflict: 'layout_id' }))
}
