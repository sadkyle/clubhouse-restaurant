// Tee sheet rows for club.tee_sheet. Same rules as foretees-ingest/map.js (keep the two in step).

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
