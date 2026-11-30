import { toMin } from './time.js'

export const ACTIVE = ['reserved', 'partial', 'seated', 'waitlist']
export const BOOKED = ['reserved', 'partial', 'seated', 'finished']

// Pacing caps: covers (or tables) whose times fall in any window holding the new time.
export function capCheck({ time, party, room, excludeId }, reservations, settings) {
  const caps = settings.caps || {}
  const win = caps.windowMinutes || 30
  const t = toMin(time)
  const rel = reservations.filter(r => r.id !== excludeId && BOOKED.includes(r.status) && r.kind !== 'waitlist')
  const checks = []
  const add = (label, limit, list, size, unit) => {
    if (!limit) return
    for (let start = t - win + 1; start <= t; start++) {
      const inWin = list.filter(r => { const m = toMin(r.time); return m >= start && m < start + win })
      const used = inWin.reduce((a, r) => a + (unit === 'covers' ? r.party_size : 1), 0)
      if (used + size > limit) { checks.push({ label, used, limit, unit }); return }
    }
  }
  add('Clubhouse', caps.covers, rel, party, 'covers')
  add('Clubhouse', caps.tables, rel, 1, 'tables')
  const pr = (caps.perRoom || {})[room]
  if (room && pr) {
    const inRoom = rel.filter(r => r.room === room)
    add(room, pr.covers, inRoom, party, 'covers')
    add(room, pr.tables, inRoom, 1, 'tables')
  }
  return checks.length ? { mode: caps.mode || 'soft', checks, window: win } : null
}

// Table preference warnings for the diners on a booking.
export function tableWarnings(room, tables, people) {
  const out = []
  for (const p of people) {
    if (!p) continue
    for (const t of tables) {
      if ((p.avoid_tables || []).includes(`${room}:${t}`)) out.push(`${p.first_name} ${p.last_name} prefers not to sit at ${t}.`)
    }
  }
  return out
}

export function expectedEnd(r, settings) {
  const tt = settings.turnTimes
  if (!tt?.enabled) return null
  const keys = Object.keys(tt.minutes || {}).map(Number).sort((a, b) => a - b)
  let mins = 90
  for (const k of keys) if (r.party_size >= k) mins = tt.minutes[k]
  return toMin(r.time) + mins
}

export const fullName = p => p ? `${p.first_name} ${p.last_name}`.trim() : ''

export const OCCASIONS = [
  { value: '', label: 'None' },
  { value: 'birthday', label: 'Birthday' },
  { value: 'anniversary', label: 'Anniversary' },
  { value: 'business', label: 'Business' },
  { value: 'date_night', label: 'Date night' },
  { value: 'celebration', label: 'Celebration' },
  { value: 'other', label: 'Other' },
]
export const occasionList = r => (r.occasion || '').split(',').map(x => x.trim()).filter(Boolean)
export const occasionLabel = r => {
  const names = occasionList(r).map(v => OCCASIONS.find(o => o.value === v)?.label || v)
  const head = names.join(' + ')
  if (!head) return r.occasion_note || ''
  return r.occasion_note ? `${head}: ${r.occasion_note}` : head
}
