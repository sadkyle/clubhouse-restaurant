// Booking pieces shared by the booking modal (BookingModal.jsx), plus:
// - AddChooser: Reservation, Walk-in or Wait list.
// - ResForm: the compact form for edits and for booking a tapped table.
import { useEffect, useMemo, useRef, useState } from 'react'
import { Sheet, Field, Stepper, Opts, PinSheet } from './ui.jsx'
import { PersonPicker, STATUS_NOTE } from './People.jsx'
import { FloorMap } from './Floor.jsx'
import { sb, res, must, members } from './lib/supabase.js'
import { loadSnapshot } from './lib/store.js'
import { statesFor, bookingWin } from './lib/floor.js'
import { slots, fmtTime, fmtShort, fmtDate, mealFor, closedReason, nowMin, fromMin, toMin, today, addDays } from './lib/time.js'
import { DietChips, DietPicker, partyDiet } from './Diet.jsx'
import { capCheck, fullName, firstName, dietRow, OCCASIONS, occasionLabel } from './lib/rules.js'
import { can, tableStatus, tableRefs, STATUS_LABEL } from './lib/service.js'

const TYPES = [
  { value: 'member', label: 'Member' },
  { value: 'guest', label: 'Guest of member' },
  { value: 'reciprocal', label: 'Reciprocal' },
  { value: 'unaffiliated', label: 'No account' },
]
import { lastFirst } from './lib/names.js'
import { useUnsaved } from './lib/unsaved.js'
export { lastFirst }
const uniq = list => [...new Map(list.filter(Boolean).map(p => [p.id, p])).values()]

// Reservations, table states and room closures for whichever date is being booked.
export function useDayData(date, ctx) {
  const [snap, setSnap] = useState(null)
  useEffect(() => {
    if (date === ctx.date) { setSnap(null); return }
    let live = true
    loadSnapshot(date).then(s => live && setSnap(s)).catch(() => live && setSnap({ reservations: [], tableState: [], roomDays: [], events: [] }))
    return () => { live = false }
  }, [date, ctx.date])
  return useMemo(() => {
    // roomStates is the whole day; statesAt(time) is what a booking at that time sees.
    const src = date === ctx.date ? ctx : snap
    if (!src) return { reservations: [], tableState: [], roomStates: {}, statesAt: () => ({}), events: [], ready: false }
    const statesAt = t => statesFor(ctx.rooms, src, ctx.settings, t ? bookingWin(t) : null)
    if (date === ctx.date) return { reservations: ctx.reservations, tableState: ctx.tableState, roomStates: statesAt(null), statesAt, events: ctx.events || [], ready: true }
    return { ...snap, roomStates: statesAt(null), statesAt, ready: true }
  }, [date, ctx, snap])
}

// Everything that needs a decision before a booking saves.
export function bookingIssues(b, day, ctx) {
  const { settings, rooms } = ctx
  const out = []
  const closed = closedReason(b.date, settings)
  if (closed && b.kind === 'reservation') out.push({ key: 'closed', step: 2, pin: true, text: `${closed} (${fmtDate(b.date)}).` })
  const rs = b.room && (b.time && day.statesAt ? day.statesAt(b.time) : day.roomStates)[b.room]
  if (rs && !rs.open) out.push({ key: 'room', step: 3, pin: true, text: `${rooms.find(r => r.key === b.room)?.name} is closed: ${rs.reason}.` })
  if (b.kind !== 'walkin' && b.party > (settings.maxParty || 12)) out.push({ key: 'big', step: 1, pin: true, text: `Parties over ${settings.maxParty || 12} need manager approval or go to Teresa as an event.` })
  if (b.kind === 'reservation' && b.time) {
    const cap = capCheck({ time: b.time, party: b.party, room: b.room, excludeId: b.excludeId }, day.reservations, settings)
    if (cap) for (const c of cap.checks) out.push({ key: 'cap', step: 2, pin: cap.mode === 'hard', text: `${c.label === 'Clubhouse' ? 'The clubhouse' : rooms.find(r => r.key === c.label)?.name} has ${c.used} ${c.unit} booked within ${cap.window} minutes of ${fmtTime(b.time)} (limit ${c.limit}).` })
  }
  if (b.room) {
    const meal = mealFor(b.time || '18:00', settings)
    for (const ref of tableRefs({ room: b.room, tables: b.tables })) {
      const t = ref.id
      const s = tableStatus(ref.room, t, { reservations: day.reservations.filter(r => r.id !== b.excludeId), tableState: day.tableState, roomOpen: true, meal, date: b.date })
      if (b.kind === 'walkin' && s.status !== 'open') out.push({ key: 'tbl', step: 3, text: `Table ${t} is ${STATUS_LABEL[s.status].toLowerCase()}.` })
      if (b.kind !== 'walkin' && s.upcoming && b.time) {
        const clash = s.upcoming.find(r => Math.abs(toMin(r.time) - toMin(b.time)) < 120)
        if (clash) out.push({ key: 'tbl', step: 3, text: `Table ${t} is reserved for ${clash.name} at ${fmtTime(clash.time)}.` })
      }
      if (b.kind !== 'walkin' && s.status === 'sat' && b.date === today()) out.push({ key: 'tbl', step: 3, text: `Table ${t} is sat right now.` })
    }
  }
  return out
}

// Saves a booking and its diners. Returns the saved row.
export async function saveBooking(act, row, diners) {
  return act.saveReservation(row, diners)
}

// Confirm step: handles manager approval and the event hand-off.
export function useApproval(ctx, issues) {
  const [pin, setPin] = useState(null)
  const needsPin = issues.some(i => i.pin) && !can(ctx.role, 'override')
  const approve = fn => (needsPin ? setPin(() => fn) : fn(issues.some(i => i.pin) ? ctx.user : null))
  const sheet = pin && <PinSheet settings={ctx.settings} reason={issues.filter(i => i.pin).map(i => i.text).join(' ')} onClose={() => setPin(null)} onOk={who => { const fn = pin; setPin(null); fn(who) }} />
  return { needsPin, approve, sheet }
}

export async function sendEventRequest(b) {
  const { error } = await sb.functions.invoke('event-request', { body: b })
  if (error) throw new Error('The email did not send. ' + (error.message || ''))
}

export const Issues = ({ list }) => list.length ? <div className="alertbox">{list.map((i, n) => <div key={n}>{i.text}</div>)}</div> : null

// "+ Add": a quick choice before the full form.
export function AddChooser({ ctx, onPick, onClose }) {
  const isToday = ctx.date === today()
  const opts = [
    can(ctx.role, 'book') && { key: 'wizard', label: 'Reservation' },
    isToday && { key: 'walkin', label: 'Walk-in' },
    isToday && { key: 'waitlist', label: 'Wait list' },
  ].filter(Boolean)
  return (
    <Sheet title="Add" onClose={onClose}>
      <div className="choices">
        {opts.map(o => <button key={o.key} className="choice" onClick={() => onPick(o.key)}>{o.label}</button>)}
      </div>
    </Sheet>
  )
}

/* ─────────────────────────── Edit / book a tapped table ─────────────────────────── */

const STATUS_FLOW = ['reserved', 'partial', 'seated', 'finished', 'cancelled', 'no_show']

export function ResForm({ ctx, act, initial, onClose, onSaved, onBlockTable, onWalkin }) {
  const { settings, rooms, people, user } = ctx
  const isNew = !initial.id
  const [lead, setLead] = useState(initial.account_id ? people[initial.account_id] : null)
  const [name, setName] = useState(initial.name || '')
  const [party, setParty] = useState(initial.party_size || 2)
  const [date, setDate] = useState(initial.service_date || ctx.date)
  const [time, setTime] = useState(initial.time?.slice(0, 5) || '')
  const [spot, setSpot] = useState(`${initial.room || ''}|${(initial.tables || []).join('+')}`)
  const [notes, setNotes] = useState(initial.notes || '')
  const [status, setStatus] = useState(initial.status || 'reserved')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const day = useDayData(date, ctx)
  const [room, tablesStr] = spot.split('|')
  const tables = tablesStr ? tablesStr.split('+') : []
  const ppl = uniq([lead, ...ctx.diners.filter(d => d.reservation_id === initial.id).map(d => people[d.person_id])])
  const allergens = [...new Set(ppl.flatMap(p => p.allergens || []))]
  const meal = mealFor(time || '18:00', settings)
  const issues = bookingIssues({ kind: initial.kind || 'reservation', date, time, party, room, tables, people: ppl, excludeId: initial.id }, day, ctx)
  const { needsPin, approve, sheet } = useApproval(ctx, issues)
  const slotList = [...new Set([...slots(date, meal, settings), ...(time ? [time] : [])])].sort()
  const [start] = useState(() => JSON.stringify([initial.account_id || null, initial.name || '', initial.party_size || 2, initial.service_date || ctx.date, initial.time?.slice(0, 5) || '', `${initial.room || ''}|${(initial.tables || []).join('+')}`, initial.notes || '', initial.status || 'reserved']))
  const dirty = JSON.stringify([lead?.id || null, name, party, date, time, spot, notes, status]) !== start
  const editId = 'res-edit-' + (initial.id || 'new')
  useUnsaved(editId, {
    dirty: () => dirty,
    save: () => {},
    stash: () => ({
      id: editId, kind: 'res-edit', label: `${isNew ? 'New reservation' : 'Edit'}: ${lead ? lastFirst(fullName(lead)) : name.trim() || 'no name yet'} · ${party}${time ? ` at ${fmtTime(time)}` : ''}`,
      data: { ...initial, account_id: lead?.id || null, name: lead ? fullName(lead) : name, party_size: party, service_date: date, time, room: room || null, tables, notes, status },
    }),
  })

  async function save(approvedBy) {
    const nm = lead ? fullName(lead) : name.trim()
    if (!nm || !time) { setErr('Add a name and a time.'); return }
    setBusy(true); setErr('')
    try {
      const row = {
        ...(isNew ? { kind: 'reservation', status: 'reserved', created_by: user, booking_type: lead ? lead.status === 'member' ? 'member' : 'unaffiliated' : 'unaffiliated' } : { id: initial.id, status }),
        account_id: lead?.id || null, name: nm, party_size: party, service_date: date, time, meal: mealFor(time, settings),
        room: room || null, tables, notes, ...(approvedBy ? { approved_by: approvedBy } : {}),
        ...(!isNew && status === 'finished' && initial.status !== 'finished' ? { finished_at: new Date().toISOString() } : {}),
        ...(!isNew && ['seated', 'partial'].includes(status) && !initial.seated_at ? { seated_at: new Date().toISOString() } : {}),
      }
      const keepDiners = !isNew && (lead?.id || null) === (initial.account_id || null)
      const saved = await saveBooking(act, row, keepDiners ? undefined : [{ name: nm, person_id: lead?.id }])
      onSaved(saved)
    } catch (e) { setErr(e.message); setBusy(false) }
  }

  return (
    <Sheet title={isNew ? 'New reservation' : 'Edit reservation'} sub={`${fmtDate(date)} · ${meal === 'lunch' ? 'Lunch' : 'Dinner'}`} onClose={onClose} dirty={dirty} onSave={() => approve(save)}
      footer={<>
        {err && <span className="err" style={{ flexBasis: '100%' }}>{err}</span>}
        {isNew && <button className="btn big" style={{ flex: 1 }} onClick={onClose}>Cancel</button>}
        <button className="btn big primary" style={{ flex: 2.5 }} disabled={busy} onClick={() => approve(save)}>{needsPin ? 'Manager approval' : isNew ? 'Confirm reservation' : 'Save changes'}</button>
      </>}>
      <div className="stack">
        {allergens.length > 0 && <div className="allergy"><small>ALLERGY ALERT</small><b>{allergens.join(', ')}</b></div>}
        <Field label="Member name">
          {lead ? <Chosen p={lead} onClear={() => { setLead(null); setName('') }} />
            : <GuestSearch allowTyped placeholder="Search directory or type a name" value={name} onType={setName} onPick={p => (p.id ? setLead(p) : setName(p.name))} />}
        </Field>
        <div className="grid2">
          <Field label="Party size"><Stepper value={party} onChange={setParty} /></Field>
          <Field label="Time">
            <select className="in" value={time} onChange={e => setTime(e.target.value)}>
              <option value="">Select time…</option>
              {slotList.map(s => <option key={s} value={s}>{fmtTime(s)}</option>)}
            </select>
          </Field>
        </div>
        {!isNew && <Field label="Date"><input className="in" type="date" value={date} onChange={e => e.target.value && setDate(e.target.value)} /></Field>}
        <Field label="Table assignment">
          <select className="in" value={spot} onChange={e => setSpot(e.target.value)}>
            <option value="|">Assign later</option>
            {rooms.filter(r => r.tables.length).map(r => (
              <optgroup key={r.key} label={r.name}>
                <option value={`${r.key}|`}>{r.name}, any table</option>
                {r.tables.map(t => {
                  const s = tableStatus(r.key, t.id, { reservations: day.reservations.filter(x => x.id !== initial.id), tableState: day.tableState, roomOpen: true, meal, date })
                  return <option key={t.id} value={`${r.key}|${t.id}`}>{t.space ? t.label : `Table ${t.label}`}{t.seats != null ? ` · ${t.seats} seats` : ''}{s.status !== 'open' ? ` · ${STATUS_LABEL[s.status].toLowerCase()}` : ''}</option>
                })}
              </optgroup>
            ))}
            {tables.length > 1 && <option value={spot}>Tables {tables.join(' + ')}</option>}
          </select>
        </Field>
        <Field label="Notes and special requests"><textarea className="in" rows={3} value={notes} onChange={e => setNotes(e.target.value)} /></Field>
        {!isNew && <Field label="Status"><Opts value={status} onChange={setStatus} options={STATUS_FLOW.map(s => ({ value: s, label: STATUS_LABEL[s] }))} /></Field>}
        <Issues list={issues} />
        {!isNew && <ResStatusActions r={initial} act={act} onDone={onClose} />}
        {isNew && (onWalkin || onBlockTable) && <div className="row" style={{ justifyContent: 'center', gap: 18 }}>
          {onWalkin && <button className="linkbtn" onClick={onWalkin}>Seat a walk-in here instead</button>}
          {onBlockTable && <button className="linkbtn" onClick={onBlockTable}>Mark this table unavailable instead</button>}
        </div>}
      </div>
      {sheet}
    </Sheet>
  )
}

// Status actions that live inside Edit: unseat, no show, cancel (with a confirm).
function ResStatusActions({ r, act, onDone }) {
  const [ask, setAsk] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const st = r.status
  const sat = st === 'seated' || st === 'partial'
  const open = st === 'reserved' || st === 'waitlist'
  const run = async fn => { setBusy(true); setErr(''); try { await fn(); onDone() } catch (e) { setErr(e.message); setBusy(false) } }
  const unseat = () => run(async () => {
    await act.saveReservation({ id: r.id, status: r.kind === 'waitlist' ? 'waitlist' : 'reserved', arrived: 0, seated_at: null })
    for (const t of tableRefs(r)) if (t.room) await act.setTable(r.service_date, r.meal, t.room, t.id, { status: null })
  })
  if (!sat && !open) return null
  return (
    <div className="statusacts">
      {sat && <button className="btn" disabled={busy} onClick={unseat}>Unseat</button>}
      {open && <button className="btn" disabled={busy} onClick={() => run(() => act.setStatus(r.id, 'no_show'))}>No show</button>}
      {open && <button className="btn danger" disabled={busy} onClick={() => setAsk(true)}>Cancel reservation</button>}
      {err && <span className="err" style={{ flexBasis: '100%' }}>{err}</span>}
      {ask && (
        <Sheet title="Cancel this reservation?" sub={`${lastFirst(r.name)} · ${fmtTime(r.time)}`} onClose={() => setAsk(false)}
          footer={<><button className="btn big" style={{ flex: 1 }} onClick={() => setAsk(false)}>Keep it</button><button className="btn big danger" style={{ flex: 1 }} disabled={busy} onClick={() => run(() => act.setStatus(r.id, 'cancelled'))}>Cancel reservation</button></>} />
      )}
    </div>
  )
}

/* ─────────────────────────── Shared pieces ─────────────────────────── */

export function Chosen({ p, onClear, label, big }) {
  return (
    <div className={'chosen' + (big ? ' big' : '')}>
      <div style={{ minWidth: 0 }}>
        <div className="nm">{label ? `${label}: ` : ''}{p.last_name ? lastFirst(fullName(p)) : p.first_name}</div>
        <div className="note">{[p.membership_type || STATUS_NOTE[p.status], p.member_number && `Member #${p.member_number}`].filter(Boolean).join(' · ')}</div>
      </div>
      <button className="x" type="button" onClick={onClear} aria-label="Change">×</button>
    </div>
  )
}

// Directory search with v10's "Add new guest" when nothing matches.
export function GuestSearch({ members, search, big, placeholder, onPick, allowTyped, newStatus, sponsor, autoFocus, value, onType, onDraft, bad }) {
  const [adding, setAdding] = useState(null)
  if (adding) return <NewGuest initialName={adding} status={newStatus || 'guest'} sponsor={sponsor} onCancel={() => setAdding(null)} onDone={p => { setAdding(null); onPick(p) }} />
  return <PersonPicker members={members} search={search} big={big} placeholder={placeholder} autoFocus={autoFocus} value={value} onType={onType}
    allowNew={allowTyped} onPick={onPick} onDraft={onDraft} bad={bad} onAddNew={newStatus !== null ? q => setAdding(q) : undefined} />
}

function NewGuest({ initialName, status, sponsor, onCancel, onDone }) {
  const parts = initialName.trim().split(/\s+/)
  const [g, setG] = useState({ first_name: parts.length > 1 ? parts.slice(0, -1).join(' ') : parts[0] || '', last_name: parts.length > 1 ? parts[parts.length - 1] : '', phone: '', home_club: '' })
  const [diet, setDiet] = useState([])
  const [err, setErr] = useState('')
  const ok = g.first_name.trim() && g.last_name.trim()
  const save = async () => {
    if (!ok) return
    try {
      const row = { first_name: g.first_name.trim(), last_name: g.last_name.trim(), phone: g.phone || null, status, ...dietRow(diet), home_club: g.home_club || null, sponsor_id: sponsor?.id || null }
      const saved = await must(members().insert(row).select())
      onDone(saved[0])
    } catch (e) { setErr(e.message) }
  }
  return (
    <div className="newguest">
      <div className="lbl">Add new guest</div>
      <div className="grid2">
        <input className="in" autoFocus placeholder="First name" aria-label="First name" value={g.first_name} onChange={e => setG({ ...g, first_name: e.target.value })} />
        <input className="in" placeholder="Last name" aria-label="Last name" value={g.last_name} onChange={e => setG({ ...g, last_name: e.target.value })} />
        <input className="in" placeholder="Phone" aria-label="Phone" value={g.phone} onChange={e => setG({ ...g, phone: e.target.value })} />
        {status === 'reciprocal' && <input className="in" placeholder="Home club" aria-label="Home club" value={g.home_club} onChange={e => setG({ ...g, home_club: e.target.value })} />}
      </div>
      <div style={{ marginTop: 8 }}><span className="lbl">Dietary</span><DietPicker value={diet} onChange={setDiet} /></div>
      <div className="row end" style={{ marginTop: 8 }}>{err && <span className="err">{err}</span>}<button className="btn" onClick={onCancel}>Cancel</button><button className="btn primary" disabled={!ok} onClick={save}>Add guest</button></div>
    </div>
  )
}

// v10's Diners card: count against party size, add by search or typed name, remove with ×.
export function DinerList({ diners, party, onAdd, onRemove, lockFirst, onOpen, family = [] }) {
  const [adding, setAdding] = useState(false)
  const ids = new Set(diners.map(d => d.person_id).filter(Boolean))
  const fam = family.filter(p => !ids.has(p.id))
  return (
    <div className="diners compact">
      <div className="dhd"><span className="lbl" style={{ margin: 0 }}>Diners {diners.length}/{party}</span>
        <button className="linkbtn" aria-label={adding ? 'Cancel adding' : 'Add diner'} onClick={() => setAdding(!adding)}>{adding ? 'Cancel' : '+ Add'}</button></div>
      {diners.map((d, i) => (
        <div className="drow" key={i}>
          {d.person_id && onOpen
            ? <button className="nm namebtn" onClick={() => onOpen(d)}>{lastFirst(d.person ? fullName(d.person) : d.name)}</button>
            : <span className="nm">{d.person_id ? lastFirst(d.person ? fullName(d.person) : d.name) : d.name}</span>}
          {d.person?.member_number && <span className="note">#{d.person.member_number}</span>}
          <DietChips p={d.person} small />
          {!(lockFirst && i === 0) && diners.length > 1 && <button className="x" aria-label={`Remove ${d.name}`} onClick={() => onRemove(i)}>×</button>}
        </div>
      ))}
      {adding && <div style={{ padding: '6px 10px' }}>
        {fam.length > 0 && <FamilyChips family={fam} onPick={p => { onAdd(dinerOf(p)); setAdding(false) }} />}
        <PersonPicker allowNew autoFocus exclude={[...ids]} placeholder="Search member or type guest name" onPick={p => { onAdd(p.id ? dinerOf(p) : { name: p.name }); setAdding(false) }} />
      </div>}
    </div>
  )
}

export const dinerOf = p => ({ name: fullName(p), person_id: p.id, person: p })

export function FamilyChips({ family, onPick }) {
  return (
    <div className="famchips" aria-label="Family">
      {family.map(p => (
        <button key={p.id} className="famchip" onClick={() => onPick(p)}>
          + {firstName(p)}{p.allergens?.length ? <i className="dot-allergy" title={p.allergens.join(', ')} /> : null}
        </button>
      ))}
    </div>
  )
}
