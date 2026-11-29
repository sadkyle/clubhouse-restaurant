import { useState } from 'react'
import { fmtTime, dayFlag } from './lib/time.js'
import { STATUS_LABEL } from './lib/service.js'
import { fullName } from './lib/rules.js'

const GROUPS = [
  { key: 'waitlist', label: 'Waitlist', st: ['waitlist'], open: true },
  { key: 'reserved', label: 'Reservations', st: ['reserved', 'partial'], open: true },
  { key: 'seated', label: 'Seated', st: ['seated'], open: true },
  { key: 'finished', label: 'Finished', st: ['finished'], open: false },
  { key: 'gone', label: 'Cancelled and no shows', st: ['cancelled', 'no_show'], open: false },
]

// People attached to a reservation (diners plus the account holder).
export function partyPeople(r, diners, people) {
  const ids = new Set(diners.filter(d => d.reservation_id === r.id).map(d => d.person_id).filter(Boolean))
  if (r.account_id) ids.add(r.account_id)
  return [...ids].map(id => people[id]).filter(Boolean)
}

export function partyTags(r, ppl, date) {
  const tags = []
  const allergens = [...new Set(ppl.flatMap(p => p.allergens || []))]
  if (allergens.length) tags.push({ cls: 'warn', text: allergens.join(', ') })
  for (const p of ppl) {
    if (p.alert) tags.push({ cls: 'warn', text: `Alert: ${p.first_name}` })
    const b = dayFlag(p.birthday, date), a = dayFlag(p.anniversary, date)
    if (b) tags.push({ cls: 'brass', text: `${p.first_name} birthday ${b === 'today' ? 'today' : b}` })
    if (a) tags.push({ cls: 'brass', text: `Anniversary ${a === 'today' ? 'today' : a}` })
  }
  return tags
}

export function ResPill({ r, diners, people, rooms, serverOf, date, onOpen }) {
  const names = diners.filter(d => d.reservation_id === r.id).map(d => d.name)
  if (!names.length) names.push(r.name || 'Guest')
  const ppl = partyPeople(r, diners, people)
  const tags = partyTags(r, ppl, date)
  const room = rooms.find(x => x.key === r.room)
  const srv = serverOf(r)
  const typeNote = r.booking_type === 'guest' && people[r.account_id] ? `Guest of ${fullName(people[r.account_id])}`
    : r.booking_type === 'reciprocal' ? 'Reciprocal' : r.booking_type === 'unaffiliated' ? 'No account' : ''
  const sub = [typeNote, r.kind === 'walkin' ? 'Walk-in' : '', r.notes].filter(Boolean).join(' · ')
  return (
    <button className={`pill st-${r.status}`} onClick={() => onOpen(r)}>
      <div className="l">
        <div className="tm">
          <span>{fmtTime(r.time)}</span>
          <span>{r.status === 'partial' ? `${r.arrived} of ${r.party_size}` : r.party_size} {r.party_size === 1 ? 'guest' : 'guests'}</span>
          {r.status !== 'reserved' && <span className={`chip st-${r.status}`}>{STATUS_LABEL[r.status]}</span>}
        </div>
        {names.map((n, i) => <div className="nm" key={i}>{n}</div>)}
        {sub && <div className="sub">{sub}</div>}
        {tags.length > 0 && <div className="tags">{tags.map((t, i) => <span key={i} className={`chip ${t.cls}`}>{t.text}</span>)}</div>}
      </div>
      <div className="r">
        <div className={'tbox' + (r.tables.length ? '' : ' none')}>{r.tables.length ? r.tables.join(' + ') : 'No table'}</div>
        <div className="area">{room?.name || 'Any room'}{srv ? <><br />{srv.initials || srv.name}</> : null}</div>
      </div>
    </button>
  )
}

export function ResList({ reservations, ...p }) {
  const [open, setOpen] = useState(() => Object.fromEntries(GROUPS.map(g => [g.key, g.open])))
  return (
    <div className="listscroll">
      {GROUPS.map(g => {
        const list = reservations.filter(r => g.st.includes(r.status))
        if (!list.length && g.key !== 'reserved') return null
        const covers = list.reduce((a, r) => a + r.party_size, 0)
        return (
          <div className="group" key={g.key}>
            <button className="grouphd" onClick={() => setOpen({ ...open, [g.key]: !open[g.key] })} aria-expanded={open[g.key]}>
              {g.label} <span className="n">{list.length} · {covers} covers</span><span className="caret">{open[g.key] ? '▾' : '▸'}</span>
            </button>
            {open[g.key] && (list.length ? list.map(r => <ResPill key={r.id} r={r} {...p} />) : <div className="empty">Nothing booked yet.</div>)}
          </div>
        )
      })}
    </div>
  )
}
