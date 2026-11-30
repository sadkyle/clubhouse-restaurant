import { fmtTime, dayFlag } from './lib/time.js'
import { partyPeople } from './Host.jsx'
import { fullName, occasionLabel } from './lib/rules.js'
import { can } from './lib/service.js'

// Flagged tables for one flag, with a button that clears it.
function FlagCards({ flag, done, ctx, act }) {
  const { tableState, reservations, rooms, date, meal } = ctx
  const list = tableState.filter(s => s.meal === meal && s.flags?.[flag])
  return list.map(s => {
    const r = reservations.find(x => x.meal === meal && x.room === s.room && x.tables.includes(s.table_id) && (x.status === 'seated' || x.status === 'partial'))
    const room = rooms.find(x => x.key === s.room)
    return (
      <div className="card st-sat" key={`${flag}${s.room}${s.table_id}`}>
        <div className="top"><span className="tno">{s.table_id}</span><span className="meta">{room?.name}</span></div>
        {r && <div className="who">{r.name} · {r.party_size}</div>}
        <button className="cue hot" onClick={() => act.setTable(date, meal, s.room, s.table_id, { flags: { [flag]: false } })}>{done} <span>✓</span></button>
      </div>
    )
  })
}

function PartyCard({ r, ctx, children, onOpen }) {
  const room = ctx.rooms.find(x => x.key === r.room)
  return (
    <button className={`card st-${r.status}`} style={{ textAlign: 'left' }} onClick={() => onOpen(r)}>
      <div className="top">
        <span className="tno">{r.tables.join(' + ') || '—'}</span>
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
  const allergic = live.map(r => ({ r, ppl: partyPeople(r, diners, people).filter(p => p.allergens?.length) })).filter(x => x.ppl.length)
  const dirty = tableState.filter(s => s.meal === meal && s.status === 'dirty')
  const bread = tableState.filter(s => s.meal === meal && s.flags?.bread)
  return (
    <div className="board">
      <div className="boardsec">Bread and amuse</div>
      {bread.length ? <FlagCards flag="bread" done="Served" ctx={ctx} act={act} /> : <Empty>No tables waiting.</Empty>}
      <div className="boardsec">Dirty tables</div>
      {dirty.length ? dirty.map(s => (
        <div className="card st-dirty" key={s.room + s.table_id}>
          <div className="top"><span className="tno">{s.table_id}</span><span className="meta">{rooms.find(x => x.key === s.room)?.name}</span></div>
          <button className="cue hot" onClick={() => act.setTable(date, meal, s.room, s.table_id, { status: null })}>Flipped <span>✓</span></button>
        </div>
      )) : <Empty>All tables set.</Empty>}
      <div className="boardsec">Allergens this service</div>
      {allergic.length ? allergic.map(({ r, ppl }) => (
        <PartyCard key={r.id} r={r} ctx={ctx} onOpen={onOpen}>
          {ppl.map(p => <div key={p.id} className="cue red">{p.first_name}: {p.allergens.join(', ')}</div>)}
        </PartyCard>
      )) : <Empty>No allergens on the books.</Empty>}
    </div>
  )
}

export function SommView({ ctx, act, onOpen }) {
  const { reservations, tableState, diners, people, date, meal } = ctx
  const live = reservations.filter(r => r.meal === meal && ['reserved', 'partial', 'seated', 'waitlist'].includes(r.status))
  const wine = tableState.filter(s => s.meal === meal && s.flags?.wine)
  const touch = tableState.filter(s => s.meal === meal && s.flags?.touch)
  const alerts = live.map(r => ({ r, ppl: partyPeople(r, diners, people).filter(p => p.alert) })).filter(x => x.ppl.length)
  const parties = live.map(r => ({ r, marks: partyPeople(r, diners, people).flatMap(p => {
    const b = dayFlag(p.birthday, date), a = dayFlag(p.anniversary, date)
    return [b && `${p.first_name}'s birthday ${b === 'today' ? 'today' : b}`, a && `${fullName(p)} anniversary ${a === 'today' ? 'today' : a}`].filter(Boolean)
  }).concat(occasionLabel(r) ? [occasionLabel(r)] : []) })).filter(x => x.marks.length)
  const personal = can(ctx.role, 'personal')
  return (
    <div className="board">
      <div className="boardsec">Wine service requested</div>
      {wine.length ? <FlagCards flag="wine" done="Done" ctx={ctx} act={act} /> : <Empty>No requests.</Empty>}
      <div className="boardsec">Table touch requested</div>
      {touch.length ? <FlagCards flag="touch" done="Done" ctx={ctx} act={act} /> : <Empty>No requests.</Empty>}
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
