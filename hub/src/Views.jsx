import { fmtTime, dayFlag } from './lib/time.js'
import { partyPeople } from './Host.jsx'
import { fullName, firstName, dietOf, occasionLabel } from './lib/rules.js'
import { DietChips } from './Diet.jsx'
import { can, tableText } from './lib/service.js'

// Flagged tables for one flag, with a button that clears it.

function PartyCard({ r, ctx, children, onOpen }) {
  const room = ctx.rooms.find(x => x.key === r.room)
  return (
    <button className={`card st-${r.status}`} style={{ textAlign: 'left' }} onClick={() => onOpen(r)}>
      <div className="top">
        <span className="tno">{tableText(r) || '—'}</span>
        <span className="meta">{room?.name || 'No room'} · {fmtTime(r.time)} · {r.party_size} guests</span>
      </div>
      <div className="who">{r.name}</div>
      {children}
    </button>
  )
}

const Empty = ({ children }) => <div className="empty" style={{ gridColumn: '1 / -1' }}>{children}</div>

export function KitchenView({ ctx, act, onOpen }) {
  const { reservations, tableState, diners, people, rooms, date, meal } = ctx
  const live = reservations.filter(r => r.meal === meal && ['reserved', 'partial', 'seated', 'waitlist'].includes(r.status))
  const allergic = live.map(r => ({ r, ppl: partyPeople(r, diners, people).filter(p => dietOf(p).length) })).filter(x => x.ppl.length)
  const dirty = tableState.filter(s => s.meal === meal && s.status === 'dirty')
  return (
    <div className="board">
      <div className="boardsec">Dirty tables</div>
      {dirty.length ? dirty.map(s => (
        <div className="card st-dirty" key={s.room + s.table_id}>
          <div className="top"><span className="tno">{s.table_id}</span><span className="meta">{rooms.find(x => x.key === s.room)?.name}</span></div>
          <button className="cue hot" onClick={() => act.setTable(date, meal, s.room, s.table_id, { status: null })}>Flipped <span>✓</span></button>
        </div>
      )) : <Empty>All tables set.</Empty>}
      <div className="boardsec">Dietary this service</div>
      {allergic.length ? allergic.map(({ r, ppl }) => (
        <PartyCard key={r.id} r={r} ctx={ctx} onOpen={onOpen}>
          {ppl.map(p => <div key={p.id} className="cue diet"><b>{firstName(p)}</b> <DietChips p={p} small /></div>)}
        </PartyCard>
      )) : <Empty>No dietary notes on the books.</Empty>}
    </div>
  )
}

export function SommView({ ctx, act, onOpen }) {
  const { reservations, tableState, diners, people, date, meal } = ctx
  const live = reservations.filter(r => r.meal === meal && ['reserved', 'partial', 'seated', 'waitlist'].includes(r.status))
  const alerts = live.map(r => ({ r, ppl: partyPeople(r, diners, people).filter(p => p.alert) })).filter(x => x.ppl.length)
  const parties = live.map(r => ({ r, marks: partyPeople(r, diners, people).flatMap(p => {
    const b = dayFlag(p.birthday, date), a = dayFlag(p.anniversary, date)
    return [b && `${p.first_name}'s birthday ${b === 'today' ? 'today' : b}`, a && `${fullName(p)} anniversary ${a === 'today' ? 'today' : a}`].filter(Boolean)
  }).concat(occasionLabel(r) ? [occasionLabel(r)] : []) })).filter(x => x.marks.length)
  const personal = can(ctx.role, 'personal')
  return (
    <div className="board">
      {personal && <div className="boardsec">Guest alerts</div>}
      {!personal ? null : alerts.length ? alerts.map(({ r, ppl }) => (
        <PartyCard key={r.id} r={r} ctx={ctx} onOpen={onOpen}>{ppl.map(p => <div key={p.id} className="cue red">{p.first_name}: {p.alert}</div>)}</PartyCard>
      )) : <Empty>No alerts this service.</Empty>}
      <div className="boardsec">Celebrations</div>
      {parties.length ? parties.map(({ r, marks }) => (
        <PartyCard key={r.id} r={r} ctx={ctx} onOpen={onOpen}>{marks.map(m => <div key={m} className="cue hot">{m}</div>)}</PartyCard>
      )) : <Empty>None this service.</Empty>}
    </div>
  )
}
