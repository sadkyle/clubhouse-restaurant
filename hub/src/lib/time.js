// Dates are local 'YYYY-MM-DD' strings; times are 'HH:MM' (24h).

export const pad = n => String(n).padStart(2, '0')
export const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
export const today = () => ymd(new Date())
export const parseYmd = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d) }
export const addDays = (s, n) => { const d = parseYmd(s); d.setDate(d.getDate() + n); return ymd(d) }

export const toMin = t => { if (!t) return 0; const [h, m] = t.slice(0, 5).split(':').map(Number); return h * 60 + m }
export const fromMin = m => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`
export const nowMin = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes() }

// 24-hour display, set from Settings by the app shell.
let clock24 = false
export const setClock24 = v => { clock24 = !!v }
export const isClock24 = () => clock24

export function fmtTime(t) {
  const m = toMin(t), h = Math.floor(m / 60), mm = m % 60
  if (clock24) return `${pad(h)}:${pad(mm)}`
  return `${((h + 11) % 12) + 1}:${pad(mm)} ${h < 12 ? 'AM' : 'PM'}`
}
// Compact form for labels: 6:00pm
export const fmtShort = t => clock24 ? fmtTime(t) : fmtTime(t).replace(' ', '').toLowerCase()

export function fmtDate(s, opts = { weekday: 'short', month: 'short', day: 'numeric' }) {
  return parseYmd(s).toLocaleDateString(undefined, opts)
}

// Which service a time belongs to.
export const mealFor = (t, st) => (toMin(t) >= toMin(st.dinnerStart || '17:30') ? 'dinner' : 'lunch')
export const currentMeal = st => mealFor(fromMin(nowMin()), st)

export function firstSlot(date, meal, st) {
  if (meal === 'dinner') return st.dinnerStart || '17:30'
  return parseYmd(date).getDay() === 0 ? (st.lunchStartSunday || '11:00') : (st.lunchStart || '11:30')
}

export function slots(date, meal, st) {
  const step = st.slotMinutes || 15
  const start = toMin(firstSlot(date, meal, st))
  const end = meal === 'dinner' ? toMin(st.lastSeating || '21:00') : toMin(st.dinnerStart || '17:30') - step
  const out = []
  for (let m = start; m <= end; m += step) out.push(fromMin(m))
  return out
}

// Closed days from settings: whole months, weekdays, and weekdays closed only in some months.
export function closedReason(date, st) {
  const d = parseYmd(date), month = d.getMonth() + 1, wd = d.getDay()
  if ((st.closedMonths || []).includes(month)) return 'Club closed this month'
  if ((st.closedWeekdays || []).includes(wd)) return 'Club closed today'
  const seasonal = (st.seasonalClosedWeekdays || {})[month] || []
  if (seasonal.includes(wd)) return 'Club closed today'
  return ''
}

// Birthday or anniversary within the service week (Sun to Sat holding the date).
export function dayFlag(dateOfYear, service) {
  if (!dateOfYear) return null
  const s = parseYmd(service), [, m, d] = dateOfYear.split('-').map(Number)
  const thisYear = new Date(s.getFullYear(), m - 1, d)
  if (ymd(thisYear) === service) return 'today'
  const start = new Date(s); start.setDate(s.getDate() - s.getDay())
  const end = new Date(start); end.setDate(start.getDate() + 6)
  if (thisYear >= start && thisYear <= end) return thisYear.toLocaleDateString(undefined, { weekday: 'short' })
  return null
}
