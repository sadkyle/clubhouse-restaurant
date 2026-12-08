// Staff from 7shifts: a one-line card on the dashboard, and the full day one tap away.
// Every row is a shift, so someone working two roles shows twice. Sections: Halfway House (its own golf hours),
// then Lunch (starts before 1pm) and Dinner (1pm on). A lunch shift running past 6pm also shows under Dinner as a double.
import { useEffect, useMemo, useState } from 'react'
import { sb } from '../lib/supabase.js'
import { Sheet } from '../ui.jsx'

const LUNCH_BEFORE = '13:00'
const DOUBLE_PAST = '18:00'
const SERVICE = /^(server|busser|bartender)s?$/i
const isHH = s => /halfway/i.test(s.role)

// "10:30" -> "10:30am", "17:00" -> "5pm"
export const ampm = t => {
  const [h, m] = t.split(':').map(Number)
  return `${h % 12 || 12}${m ? ':' + String(m).padStart(2, '0') : ''}${h < 12 ? 'am' : 'pm'}`
}
const endTxt = s => (s.close ? 'close' : s.bd ? 'BD' : ampm(s.end))
// Ends after 6pm, at close, or past midnight.
const runsLate = s => s.close || s.end >= DOUBLE_PAST || s.end < s.start

export function sections(shifts) {
  const hh = [], lunch = [], dinner = []
  for (const s of shifts) {
    if (isHH(s)) hh.push(s)
    else if (s.start < LUNCH_BEFORE) { lunch.push(s); if (runsLate(s)) dinner.push({ ...s, double: true }) }
    else dinner.push(s)
  }
  const byStart = (a, b) => a.start.localeCompare(b.start) || a.name.localeCompare(b.name)
  return { hh: hh.sort(byStart), lunch: lunch.sort(byStart), dinner: dinner.sort(byStart) }
}

export function useStaff(day, on) {
  const [st, setSt] = useState(null)
  useEffect(() => {
    if (!on) return
    let live = true
    setSt(null)
    sb.functions.invoke(`sevenshifts-day?date=${day}`, { method: 'GET' })
      .then(({ data, error }) => live && setSt(error || data?.error ? { error: data?.error || error.message, shifts: [] } : { shifts: data.shifts || [] }))
      .catch(e => live && setSt({ error: e.message, shifts: [] }))
    return () => { live = false }
  }, [day, on])
  return st
}

// Dashboard card: counts per section, plus who's next in today.
export function StaffCard({ day, isToday }) {
  const st = useStaff(day, true)
  const [open, setOpen] = useState(false)
  const sec = useMemo(() => sections((st?.shifts || []).filter(s => !s.open)), [st])
  const staffed = (st?.shifts || []).filter(s => !s.open).sort((a, b) => a.start.localeCompare(b.start))
  if (st && !staffed.length) return <div className="dcard blank"><span>{st.error ? 'Staff unavailable' : 'Nobody scheduled'}</span></div>
  const now = new Date()
  const hm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
  const next = isToday ? staffed.find(s => s.start > hm) : null
  const nextN = next ? staffed.filter(s => s.start === next.start).length : 0
  const parts = [sec.hh.length && ['HH', sec.hh.length], sec.lunch.length && ['lunch', sec.lunch.length], sec.dinner.length && ['dinner', sec.dinner.length]].filter(Boolean)
  return (
    <>
      <div className="dcard">
        <button type="button" className="dcardhd" onClick={() => setOpen(true)} disabled={!st}>
          <h2>Staff</h2>
          {!st ? <span className="dload" /> : (
            <span className="dstat">{parts.map(([k, n], i) => <span key={k}>{i > 0 && ' · '}<b>{n}</b> {k}</span>)}</span>
          )}
          {st && <i className="dchev">›</i>}
        </button>
        {next && <div className="dnext">Next in {ampm(next.start)} · {nextN === 1 ? next.name : `${nextN} people`}</div>}
      </div>
      {open && <StaffSheet day={day} shifts={st.shifts} onClose={() => setOpen(false)} />}
    </>
  )
}

const ALL = 'all', SVC = 'service'

// The full day: filter, then Halfway House, Lunch and Dinner.
export function StaffSheet({ day, shifts, onClose }) {
  const [pick, setPick] = useState(ALL)
  const roles = useMemo(() => {
    const n = {}
    for (const s of shifts) if (s.role) n[s.role] = (n[s.role] || 0) + 1
    return Object.entries(n).sort((a, b) => b[1] - a[1]).map(([r]) => r)
  }, [shifts])
  const hasSvc = roles.some(r => SERVICE.test(r))
  const opts = [{ v: ALL, label: 'All' }, ...(hasSvc ? [{ v: SVC, label: 'All Service' }] : []), ...roles.map(r => ({ v: r, label: r }))]
  const shown = shifts.filter(s => pick === ALL || (pick === SVC ? SERVICE.test(s.role) : s.role === pick))
  const sec = sections(shown)
  const oneRole = pick !== ALL && pick !== SVC
  const date = new Date(`${day}T12:00:00`).toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' })
  return (
    <Sheet title="Staff" sub={date} onClose={onClose}>
      <div className="stack">
        {opts.length <= 6 ? (
          <div className="sfilter" role="group" aria-label="Show">
            {opts.map(o => <button key={o.v} type="button" className={'schip' + (pick === o.v ? ' on' : '')} aria-pressed={pick === o.v} onClick={() => setPick(o.v)}>{o.label}</button>)}
          </div>
        ) : (
          <select className="in" value={pick} onChange={e => setPick(e.target.value)} aria-label="Show">
            {opts.map(o => <option key={o.v} value={o.v}>{o.label}</option>)}
          </select>
        )}
        {[['hh', 'Halfway House'], ['lunch', 'Lunch'], ['dinner', 'Dinner']].map(([k, title]) => sec[k].length > 0 && (
          <section key={k} className="ssec">
            <h3>{title}<i>{sec[k].filter(s => !s.open).length}</i></h3>
            {sec[k].map(s => (
              <div key={s.id + (s.double ? 'd' : '')} className={'srow' + (s.open ? ' open' : '')}>
                <span className="stime">{ampm(s.start)} to {endTxt(s)}</span>
                <span className="sname">{s.name}</span>
                {s.double && <span className="sdbl">Double</span>}
                {!oneRole && k !== 'hh' && <span className="srole">{s.role}</span>}
              </div>
            ))}
          </section>
        ))}
        {!shown.length && <div className="empty">Nobody scheduled</div>}
      </div>
    </Sheet>
  )
}
