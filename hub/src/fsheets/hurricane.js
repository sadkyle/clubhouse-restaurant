// Hurricane Sheet: the week's front page ("SCHEDULE OF EVENTS"), Monday to Sunday.
// Lines fill in one way from function sheets. T's own text, times, highlights and hidden lines
// live on the week (fsheets.weeks.data) and never change a function sheet.
// week data: { edits: { key: { time, text, hidden, hl } }, extra: [{ id, day, time, text, hl, at }] }
import { addDays, parseYmd, today, nowMin } from '../lib/time.js'
import { daysOf } from '../lib/club.js'

export const mondayOf = d => addDays(d, -((parseYmd(d).getDay() + 6) % 7))

const ord = n => (n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th')
const dt = d => parseYmd(d)
export const dayName = d => dt(d).toLocaleDateString('en-US', { weekday: 'long' })
export const monthDay = d => { const x = dt(d); return `${x.toLocaleDateString('en-US', { month: 'long' })} ${x.getDate()}${ord(x.getDate())}, ${x.getFullYear()}` }
export const longDay = d => `${dayName(d)}, ${monthDay(d)}`
export const weekTitle = mon => `SCHEDULE OF EVENTS: ${longDay(mon)} - ${longDay(addDays(mon, 6))}`
export function weekRange(mon) {
  const a = dt(mon), b = dt(addDays(mon, 6))
  const m = x => x.toLocaleDateString('en-US', { month: 'long' })
  if (a.getMonth() === b.getMonth()) return `${m(a)} ${a.getDate()} to ${b.getDate()}, ${b.getFullYear()}`
  if (a.getFullYear() === b.getFullYear()) return `${m(a)} ${a.getDate()} to ${m(b)} ${b.getDate()}, ${b.getFullYear()}`
  return `${m(a)} ${a.getDate()}, ${a.getFullYear()} to ${m(b)} ${b.getDate()}, ${b.getFullYear()}`
}

// "18:00" or "18:00:00" -> "6:00pm"
export const clock = t => {
  if (!t) return ''
  const [h, m] = String(t).split(':').map(Number)
  return `${((h + 11) % 12) + 1}:${String(m || 0).padStart(2, '0')}${h < 12 ? 'am' : 'pm'}`
}
// First time in free text ("6:00pm", "6pm - 10pm", "11:30 AM", "Noon") -> minutes, or null.
export function minutesIn(text) {
  const s = String(text || '').toLowerCase()
  if (/\bnoon\b/.test(s)) return 12 * 60
  const m = s.match(/(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?/)
  if (!m) return null
  let h = Number(m[1]); const mm = Number(m[2] || 0)
  if (h > 23 || mm > 59) return null
  const ap = m[3]?.[0]
  if (ap === 'p' && h < 12) h += 12
  if (ap === 'a' && h === 12) h = 0
  // No am/pm: 1 to 6 reads as afternoon, the way the sheets are written.
  if (!ap && h >= 1 && h <= 6) h += 12
  return h * 60 + mm
}
// Both ends of a range in free text -> ['HH:MM', 'HH:MM' or ''], or null.
export function timesIn(text) {
  const parts = String(text || '').split(/\s*(?:-|–|to|until)\s*/i)
  const a = minutesIn(parts[0])
  if (a == null) return null
  let b = parts[1] ? minutesIn(parts[1]) : null
  if (b != null && b <= a && b + 12 * 60 > a && b < 12 * 60) b += 12 * 60
  const hhmm = m => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
  return [hhmm(a), b != null && b > a && b < 24 * 60 ? hhmm(b) : '']
}

const count = g => { const s = String(g || '').trim(); return !s ? '' : /^\d+$/.test(s) ? `${s} ppl` : s }

// The line a function sheet day puts on the front page.
export function autoLine(ev, day, sheet, roomNames) {
  const time = ev.start_time && day === ev.start_date ? clock(ev.start_time) : String(sheet.blocks?.[0]?.time || sheet.timing || '').split('\n')[0].trim()
  const text = [ev.title, sheet.location || roomNames, count(sheet.guests || ev.guest_count)].map(x => String(x || '').trim()).filter(Boolean).join(', ')
  return { time, text }
}

// Every line for the week, day by day.
// events: events touching the week. sheets: { eventId: { day: sheetData } }. roomsOf(ev) -> "Tavern, Hunt Room".
export function buildWeek(mon, events, sheets, roomsOf, data = {}, { now = new Date() } = {}) {
  const edits = data.edits || {}, extra = data.extra || []
  const t = today(), nm = nowMin()
  void now
  const days = []
  for (let i = 0; i < 7; i++) {
    const day = addDays(mon, i)
    const lines = []
    for (const ev of events) {
      if (!daysOf(ev).includes(day)) continue
      const s = sheets[ev.id]?.[day]
      if (!s || !String(ev.title || '').trim()) continue
      const key = `${ev.id}:${day}`
      const auto = autoLine(ev, day, s, roomsOf(ev))
      const e = edits[key] || {}
      lines.push({ key, day, linked: true, ev, auto, time: e.time ?? auto.time, text: e.text ?? auto.text, hidden: !!e.hidden, hl: !!e.hl })
    }
    for (const x of extra.filter(x => x.day === day)) lines.push({ key: x.id, day, extra: true, time: x.time || '', text: x.text || '', hl: !!x.hl, at: x.at })
    const sortOf = l => { const m = minutesIn(l.time); return m != null ? m : l.at != null ? l.at : 24 * 60 }
    lines.forEach(l => { l.sort = sortOf(l) })
    lines.sort((a, b) => a.sort - b.sort || (a.linked === b.linked ? 0 : a.linked ? 1 : -1))
    for (const l of lines) {
      const m = minutesIn(l.time)
      l.past = day < t || (day === t && m != null && m < nm)
    }
    days.push({ day, past: day < t, lines })
  }
  return days
}
