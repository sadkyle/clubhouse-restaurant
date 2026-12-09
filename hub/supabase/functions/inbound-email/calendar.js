// Outlook club calendar snapshot -> club.events plan. Pure functions, no database, so they test in Node.
//
// Power Automate sends the whole window each time (on any change, and once a day):
//   { "kind": "hub-calendar", "from": "<ISO>", "to": "<ISO>", "events": [
//       { "id", "series", "subject", "start", "end", "allDay", "location", "sensitivity", "showAs" } ] }
// usually as an attachment hub-calendar.json, or pasted in the email body.

const TZ = 'America/New_York'
const STOP = new Set(['the', 'and', 'for', 'with', 'event', 'party', 'dinner', 'lunch', 'night', 'club', 'applebrook'])

// Find the snapshot in the attachments or the body.
export function findSnapshot(files, html) {
  const tries = []
  for (const f of files || []) {
    if (!/\.json$|\.txt$/i.test(f.name || '') && /\./.test(f.name || '')) continue
    const t = new TextDecoder().decode(f.bytes).trim()
    tries.push(t)
    // Outlook can hand the attachment over still base64-encoded.
    if (!t.startsWith('{') && /^[A-Za-z0-9+/=\s]+$/.test(t)) { try { tries.push(new TextDecoder().decode(Uint8Array.from(atob(t.replace(/\s+/g, '')), c => c.charCodeAt(0)))) } catch { /* not base64 */ } }
  }
  if (html) tries.push(decode(html.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '')))
  for (const t of tries) {
    const a = t.indexOf('{'), b = t.lastIndexOf('}')
    if (a < 0 || b <= a) continue
    try {
      const o = JSON.parse(t.slice(a, b + 1))
      if (o && Array.isArray(o.events)) return o
    } catch { /* next */ }
  }
  return null
}

function decode(s) {
  return s.replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n))).replace(/&amp;/g, '&')
}

// UTC timestamp (with or without Z) -> { day, time } in club time.
export function local(s) {
  const iso = /[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : s + 'Z'
  const d = new Date(iso.replace(/(\.\d{3})\d+/, '$1'))
  if (isNaN(d)) return null
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(d).map(x => [x.type, x.value]))
  return { day: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` }
}

const addDay = (day, n) => { const d = new Date(day + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
const truthy = v => v === true || v === 'true' || v === 'True'

// One Outlook item -> the fields the hub keeps. null when it can't be read.
export function normalize(it) {
  if (!it || !it.id || !it.start) return null
  const title = String(it.subject || '').trim() || '(No title)'
  const isPrivate = /private|confidential/i.test(String(it.sensitivity || ''))
  const base = { outlook_id: String(it.id), outlook_series: it.series ? String(it.series) : null, title, outlook_location: String(it.location || '').trim(), private: isPrivate }
  if (truthy(it.allDay)) {
    const midnight = s => /T00:00(:00)?(\.0+)?Z?$/.test(String(s))
    const sd = midnight(it.start) ? String(it.start).slice(0, 10) : local(it.start)?.day
    let ed = it.end ? (midnight(it.end) ? String(it.end).slice(0, 10) : local(it.end)?.day) : sd
    if (!sd) return null
    if (!ed || ed <= sd) ed = addDay(sd, 1)
    return { ...base, start_date: sd, end_date: addDay(ed, -1), start_time: null, end_time: null }
  }
  const a = local(it.start), b = it.end ? local(it.end) : a
  if (!a || !b) return null
  let end_date = b.day, end_time = b.time
  if (b.time === '00:00' && b.day > a.day) { end_date = addDay(b.day, -1); end_time = '23:59' }
  return { ...base, start_date: a.day, end_date, start_time: a.time, end_time }
}

const words = s => String(s || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(w => w.length > 2 && !STOP.has(w))
export function similar(a, b) {
  const na = String(a || '').toLowerCase().replace(/[^a-z0-9]+/g, ''), nb = String(b || '').toLowerCase().replace(/[^a-z0-9]+/g, '')
  if (na.length >= 4 && nb.length >= 4 && (na.includes(nb) || nb.includes(na))) return true
  const A = new Set(words(a)), B = new Set(words(b))
  if (!A.size || !B.size) return false
  let both = 0
  for (const w of A) if (B.has(w)) both++
  return both >= 2 || both / Math.min(A.size, B.size) >= 0.5
}
const hm = t => (t ? String(t).slice(0, 5) : null)
function timesFit(ev, o) {
  const a1 = hm(ev.start_time), a2 = hm(ev.end_time)
  if (!a1 || !a2 || !o.start_time || !o.end_time) return true
  return a1 < o.end_time && o.start_time < a2
}

// Work out what to change. existing: club.events rows that touch the window (any source).
// Returns { insert:[], update:[{id, patch}], drop:[{id, how:'delete'|'detach'|'unlink'}], skipped }.
export function plan(snapshot, existing, win, now = new Date().toISOString()) {
  const items = []
  let skipped = 0, hidden = 0
  for (const raw of snapshot.events || []) {
    const n = normalize(raw)
    if (!n) { skipped++; continue }
    if (n.private) { hidden++; continue }
    items.push(n)
  }
  const byOid = new Map(existing.filter(e => e.outlook_id).map(e => [e.outlook_id, e]))
  const free = existing.filter(e => !e.outlook_id && e.source !== 'outlook')
  const taken = new Set()
  const insert = [], update = [], seen = new Set()

  for (const o of items) {
    if (seen.has(o.outlook_id)) continue
    seen.add(o.outlook_id)
    const { private: _p, ...f } = o
    const cur = byOid.get(o.outlook_id)
    if (cur && cur.source === 'outlook') {
      update.push({ id: cur.id, patch: { title: f.title, start_date: f.start_date, end_date: f.end_date, start_time: f.start_time, end_time: f.end_time, outlook_series: f.outlook_series, outlook_location: f.outlook_location, outlook_seen: now } })
      continue
    }
    if (cur) { update.push({ id: cur.id, patch: { ...fill(cur, f), outlook_series: f.outlook_series, outlook_location: f.outlook_location, outlook_seen: now } }); continue }
    const match = free.find(e => !taken.has(e.id) && e.start_date === f.start_date && timesFit(e, f) && similar(e.title, f.title))
    if (match) {
      taken.add(match.id)
      update.push({ id: match.id, patch: { ...fill(match, f), outlook_id: f.outlook_id, outlook_series: f.outlook_series, outlook_location: f.outlook_location, outlook_seen: now } })
      continue
    }
    insert.push({ ...f, source: 'outlook', rooms: [], outlook_seen: now })
  }

  // Gone from Outlook (or now private) inside the window.
  const drop = []
  for (const e of existing) {
    if (!e.outlook_id || seen.has(e.outlook_id)) continue
    if (e.start_date < win.from || e.start_date > win.to) continue
    if (e.source === 'outlook') drop.push({ id: e.id, how: e.has_sheet ? 'detach' : 'delete' })
    else drop.push({ id: e.id, how: 'unlink' })
  }
  return { insert, update, drop, skipped, hidden, items: items.length }
}

// A merged hub event keeps everything it has. Outlook only fills empty times.
function fill(ev, o) {
  const p = {}
  if (!ev.start_time && !ev.end_time && o.start_time && o.end_time && ev.start_date === o.start_date) { p.start_time = o.start_time; p.end_time = o.end_time }
  return p
}

// The window the snapshot covers, as club dates. Defaults: 30 days back, a year ahead.
export function windowOf(snapshot, today) {
  const from = snapshot.from ? local(snapshot.from)?.day : null
  const to = snapshot.to ? local(snapshot.to)?.day : null
  return { from: from || addDay(today, -30), to: to || addDay(today, 365) }
}
