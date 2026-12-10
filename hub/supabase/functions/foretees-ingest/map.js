// Pure mapping from what the Pi sends to rows for the hub. No I/O here, so it can be tested on its own.

const DINNER_START = 17 * 60 + 30

// "Pesce, Kyle" -> "Kyle Pesce"
export const firstLast = s => {
  const t = String(s || '').trim()
  if (!t.includes(',')) return t
  const [last, first] = t.split(',').map(x => x.trim())
  return `${first} ${last}`.trim()
}
const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '')

// "12/7/2026" or "2026-12-07" -> "2026-12-07"
export function isoDate(s) {
  const t = String(s || '').trim()
  let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/)
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`
  m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/)
  if (m) return `${m[3].length === 2 ? '20' + m[3] : m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`
  return null
}
// "4:30 PM", "16:30", "16:30:00", "2026-12-07 16:30:00" -> "16:30"
export function hhmm(s) {
  const t = String(s || '').trim()
  let m = t.match(/(\d{1,2}):(\d{2})\s*([ap])\.?m?\.?/i)
  if (m) {
    let h = Number(m[1]) % 12
    if (/p/i.test(m[3])) h += 12
    return `${String(h).padStart(2, '0')}:${m[2]}`
  }
  m = t.match(/(\d{1,2}):(\d{2})(?::\d{2})?\s*$/)
  if (m) return `${m[1].padStart(2, '0')}:${m[2]}`
  return null
}
const mins = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m }

// Golf: one export row per tee time -> club.tee_sheet rows.
export function teeRows(rows, now) {
  const out = []
  for (const r of rows || []) {
    const day = isoDate(r.date), time = hhmm(r.time)
    if (!day || !time) continue
    const golfers = (r.golfers || []).map(g => ({ name: firstLast(g.name), mem: String(g.mem || '').trim(), mot: String(g.mot || '').trim() }))
      .filter(g => g.name && !/^x$/i.test(g.name))
    const holes = /9/.test(String(r.holes || '')) && !/18/.test(String(r.holes || '')) ? 9 : 18
    out.push({
      day, tee_time: time, players: golfers.length, holes, course: String(r.course || '').trim(), start_side: String(r.side || '').trim(),
      event_name: String(r.event || '').trim(), label: String(r.event || '').trim(), golfers, source: 'foretees', synced_at: now,
    })
  }
  return out
}

// Dining reservation -> fields the hub owns from ForeTees. rooms: [{ key, name }] (T's Tables rooms),
// places: private spaces [{ name, aliases }] that sit as tiles in Reservations' Private room.
// Guest Rooms bookings are overnight stays: kept for the dashboard, never in Reservations.
export function resFields(r, rooms, peopleByNum, now, places = []) {
  const dt = String(r.dateTime || '')
  const day = isoDate(r.date || dt)
  const time = hhmm(r.time && /\d:\d/.test(r.time) ? r.time : dt)
  if (!day || !time) return null
  const mp = String(r.mealPeriodName || '').toLowerCase()
  const meal = /dinner|supper|evening/.test(mp) ? 'dinner' : /lunch|breakfast|brunch/.test(mp) ? 'lunch' : mins(time) >= DINNER_START ? 'dinner' : 'lunch'
  const loc = String(r.locationName || '').trim()
  const place = places.find(p => [p.name, ...(p.aliases || [])].some(n => norm(n) === norm(loc)))
  const room = rooms.find(x => norm(x.name) === norm(loc))?.key || (place ? 'private' : null)
  const overnight = /guest\s*room/i.test(loc)
  const live = (r.details || []).filter(d => !d.cancelled)
  const lead = live.find(d => d.memberId) || live[0] || (r.details || [])[0] || {}
  const num = String(lead.member?.memNum || '').trim()
  const notes = [r.specialRequests, r.memberSpecialRequests, r.notes].map(x => String(x || '').trim()).filter(Boolean)
  const waitlist = !!r.waitlist
  return {
    ft_id: Number(r.id),
    ft_event_id: r.eventId ? Number(r.eventId) : null,
    service_date: day, time, meal,
    party_size: Math.max(1, Number(r.covers) || live.length || 1),
    name: firstLast(lead.nameProper || lead.name || ''),
    booking_type: lead.memberId ? 'member' : 'guest',
    account_id: (num && peopleByNum[num]) || null,
    notes: [...new Set(notes)].join(' · '),
    event_name: String(r.eventName || '').trim(),
    ft_location: loc, room: overnight ? null : room,
    tables: place && !overnight ? [place.name] : [],
    kind: overnight ? 'overnight' : waitlist ? 'waitlist' : 'reservation',
    cancelled: !!r.cancelled,
    waitlist,
    source: 'foretees', synced_at: now,
    diners: live.map((d, i) => ({ name: firstLast(d.nameProper || d.name || ''), num: String(d.member?.memNum || '').trim(), position: i })).filter(d => d.name),
  }
}

// What changes on a reservation already in the hub. Staff work (room, tables, seating) is never undone by a sync.
export function resUpdate(cur, f) {
  const up = {
    service_date: f.service_date, time: f.time, meal: f.meal, party_size: f.party_size, name: f.name, booking_type: f.booking_type,
    account_id: f.account_id ?? cur.account_id, notes: f.notes, event_name: f.event_name, ft_event_id: f.ft_event_id, ft_location: f.ft_location, synced_at: f.synced_at,
  }
  if (!cur.room && f.room) { up.room = f.room; if (!(cur.tables || []).length && f.tables.length) up.tables = f.tables }
  if (f.kind === 'overnight') { up.kind = 'overnight'; up.room = null; up.tables = [] }
  const touched = ['seated', 'partial', 'finished', 'no_show'].includes(cur.status)
  if (f.cancelled && !touched) { if (cur.status !== 'cancelled') { up.status = 'cancelled'; up.cancelled_by = 'foretees' } }
  // Only bring back what ForeTees itself cancelled. A cancel made in the hub stays cancelled.
  else if (!f.cancelled && cur.status === 'cancelled') { if (cur.cancelled_by === 'foretees') { up.status = f.waitlist ? 'waitlist' : 'reserved'; up.cancelled_by = null } }
  else if (!touched && f.kind !== 'overnight' && f.waitlist !== (cur.kind === 'waitlist')) { up.kind = f.kind; up.status = f.waitlist ? 'waitlist' : 'reserved' }
  return up
}

export function resInsert(f) {
  const { diners, cancelled, waitlist, ...row } = f
  return { ...row, status: cancelled ? 'cancelled' : waitlist ? 'waitlist' : 'reserved', cancelled_by: cancelled ? 'foretees' : null, created_by: 'ForeTees' }
}

// Free-text allergy field -> names. "Shellfish, peanuts and tree nuts" -> ["Shellfish", "Peanuts", "Tree nuts"]
export function allergyNames(s) {
  const t = String(s || '').trim()
  if (!t || /^(none|n\/?a|no|nka|nkda)\.?$/i.test(t)) return []
  return [...new Set(t.split(/[,;\/\n]|\band\b|&/i).map(x => x.trim().replace(/\.$/, '')).filter(x => x && !/^(none|n\/?a)$/i.test(x))
    .map(x => x[0].toUpperCase() + x.slice(1)))]
}

// Merge ForeTees member details into a person: allergies are only ever added; ForeTees notes are replaced.
// list: the club's dietary pick list, so "shellfish" lands on "Shellfish" when it exists there.
export function personPatch(p, m, list = []) {
  const diet = Array.isArray(p.dietary) ? p.dietary.slice() : []
  const have = new Set(diet.map(d => norm(d.name)))
  let addedAllergy = false
  for (const raw of allergyNames(m.allergyInformation)) {
    const name = list.find(x => norm(x) === norm(raw)) || raw
    if (have.has(norm(name))) continue
    diet.push({ name, level: 'allergy' }); have.add(norm(name)); addedAllergy = true
  }
  const ft = [
    m.drinkPreference && `Drinks: ${String(m.drinkPreference).trim()}`,
    m.foodPreference && `Food: ${String(m.foodPreference).trim()}`,
    m.diningSpecialRequests && `Requests: ${String(m.diningSpecialRequests).trim()}`,
  ].filter(Boolean).join('\n')
  const patch = {}
  if (addedAllergy) {
    patch.dietary = diet
    patch.allergens = [...new Set([...(p.allergens || []), ...diet.filter(d => d.level === 'allergy').map(d => d.name)])]
  }
  if (ft !== (p.ft_notes || '')) patch.ft_notes = ft
  return patch
}

// ForeTees dining event -> Club Calendar fields.
export function eventFields(e) {
  const day = isoDate(e.date || e.startDate || e.dateTime)
  if (!day) return null
  const st = hhmm(e.startTime || e.start_time || e.time || (String(e.dateTime || '').includes(':') ? e.dateTime : ''))
  const et = hhmm(e.endTime || e.end_time || '')
  return {
    ft_event_id: Number(e.id), title: String(e.name || e.eventName || 'ForeTees event').trim(), start_date: day, end_date: isoDate(e.endDate) || day,
    // The calendar takes both times or neither (all day).
    start_time: st && et && et > st ? st : null, end_time: st && et && et > st ? et : null,
  }
}
// A hub event that is the same thing (Thanksgiving made by hand and in ForeTees): same day, matching title.
export function sameEvent(hub, f) {
  if (hub.start_date !== f.start_date) return false
  const a = norm(hub.title), b = norm(f.title)
  return !!a && !!b && (a === b || a.includes(b) || b.includes(a))
}
