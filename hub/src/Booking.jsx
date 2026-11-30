// Booking flows, following the v10 Clubhouse Restaurant app:
// - NewReservationWizard: four steps (Party, Time, Table, Notes) under a pinned member search.
// - ResForm: the compact form for edits and for booking a tapped table.
// - WaitlistSheet: name, party size, preferred room.
// - WalkinSheet: party size, name, table, seat now.
import { useEffect, useMemo, useRef, useState } from 'react'
import { Sheet, Field, Stepper, Opts, PinSheet } from './ui.jsx'
import { PersonPicker, STATUS_NOTE } from './People.jsx'
import { FloorMap } from './Floor.jsx'
import { sb, res, must } from './lib/supabase.js'
import { loadSnapshot } from './lib/store.js'
import { roomState } from './lib/floor.js'
import { slots, fmtTime, fmtShort, fmtDate, mealFor, closedReason, nowMin, fromMin, toMin, today, addDays } from './lib/time.js'
import { capCheck, tableWarnings, fullName, OCCASIONS, occasionLabel } from './lib/rules.js'
import { can, tableStatus, STATUS_LABEL } from './lib/service.js'

const TYPES = [
  { value: 'member', label: 'Member' },
  { value: 'guest', label: 'Guest of member' },
  { value: 'reciprocal', label: 'Reciprocal' },
  { value: 'unaffiliated', label: 'No account' },
]
import { lastFirst } from './lib/names.js'
export { lastFirst }
const uniq = list => [...new Map(list.filter(Boolean).map(p => [p.id, p])).values()]

// Reservations, table states and room closures for whichever date is being booked.
function useDayData(date, ctx) {
  const [snap, setSnap] = useState(null)
  useEffect(() => {
    if (date === ctx.date) { setSnap(null); return }
    let live = true
    loadSnapshot(date).then(s => live && setSnap(s)).catch(() => live && setSnap({ reservations: [], tableState: [], roomDays: [], events: [] }))
    return () => { live = false }
  }, [date, ctx.date])
  return useMemo(() => {
    if (date === ctx.date) return { reservations: ctx.reservations, tableState: ctx.tableState, roomStates: ctx.roomStates, ready: true }
    if (!snap) return { reservations: [], tableState: [], roomStates: {}, ready: false }
    const roomStates = Object.fromEntries(ctx.rooms.map(r => [r.key, roomState(r, { events: snap.events, roomDays: snap.roomDays, settings: ctx.settings })]))
    return { ...snap, roomStates, ready: true }
  }, [date, ctx, snap])
}

// Everything that needs a decision before a booking saves.
export function bookingIssues(b, day, ctx) {
  const { settings, rooms } = ctx
  const out = []
  const closed = closedReason(b.date, settings)
  if (closed && b.kind === 'reservation') out.push({ key: 'closed', step: 2, pin: true, text: `${closed} (${fmtDate(b.date)}).` })
  const rs = b.room && day.roomStates[b.room]
  if (rs && !rs.open) out.push({ key: 'room', step: 3, pin: true, text: `${rooms.find(r => r.key === b.room)?.name} is closed: ${rs.reason}.` })
  if (b.kind !== 'walkin' && b.party > (settings.maxParty || 12)) out.push({ key: 'big', step: 1, pin: true, text: `Parties over ${settings.maxParty || 12} need manager approval or go to Teresa as an event.` })
  if (b.kind === 'reservation' && b.time) {
    const cap = capCheck({ time: b.time, party: b.party, room: b.room, excludeId: b.excludeId }, day.reservations, settings)
    if (cap) for (const c of cap.checks) out.push({ key: 'cap', step: 2, pin: cap.mode === 'hard', text: `${c.label === 'Clubhouse' ? 'The clubhouse' : rooms.find(r => r.key === c.label)?.name} has ${c.used} ${c.unit} booked within ${cap.window} minutes of ${fmtTime(b.time)} (limit ${c.limit}).` })
  }
  for (const w of tableWarnings(b.room, b.tables, b.people)) out.push({ key: 'pref', step: 3, text: w })
  if (b.room) {
    const meal = mealFor(b.time || '18:00', settings)
    for (const t of b.tables) {
      const s = tableStatus(b.room, t, { reservations: day.reservations.filter(r => r.id !== b.excludeId), tableState: day.tableState, roomOpen: true, meal, date: b.date })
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
async function saveBooking(act, row, diners) {
  return act.saveReservation(row, diners)
}

// Confirm step: handles manager approval and the event hand-off.
function useApproval(ctx, issues) {
  const [pin, setPin] = useState(null)
  const needsPin = issues.some(i => i.pin) && !can(ctx.role, 'override')
  const approve = fn => (needsPin ? setPin(() => fn) : fn(issues.some(i => i.pin) ? ctx.user : null))
  const sheet = pin && <PinSheet settings={ctx.settings} reason={issues.filter(i => i.pin).map(i => i.text).join(' ')} onClose={() => setPin(null)} onOk={() => { const fn = pin; setPin(null); fn('Manager PIN') }} />
  return { needsPin, approve, sheet }
}

async function sendEventRequest(b) {
  const { error } = await sb.functions.invoke('event-request', { body: b })
  if (error) throw new Error('The email did not send. ' + (error.message || ''))
}

const Issues = ({ list }) => list.length ? <div className="alertbox">{list.map((i, n) => <div key={n}>{i.text}</div>)}</div> : null

/* ─────────────────────────── New reservation ─────────────────────────── */

const SECTIONS = ['Party', 'Time', 'Table', 'Occasion', 'Review']
const SEARCH_TABS = [
  { key: 'member', label: 'Member', placeholder: 'Search member directory', search: { status: 'member' }, type: 'member' },
  { key: 'reciprocal', label: 'Reciprocal', placeholder: 'Search reciprocal guests', search: { status: 'reciprocal' }, type: 'reciprocal', add: 'reciprocal' },
  { key: 'guestbook', label: 'Guest Book', placeholder: 'Search the guest book', search: { notStatus: 'member' }, type: 'unaffiliated', add: 'guest' },
]

// Where the time wheel starts: the first seating of the service in view.
const startTime = (date, meal, settings) => slots(date, meal, settings)[0] || '18:00'

export function NewReservationWizard({ ctx, act, onClose, onSaved, preset = {} }) {
  const { settings, rooms, role, user } = ctx
  const [sec, setSec] = useState(1)
  const [tab, setTab] = useState('member')
  const [lead, setLead] = useState(null)
  const [extra, setExtra] = useState([])
  const [party, setParty] = useState(preset.party_size || 2)
  const [date, setDate] = useState(preset.date || ctx.date)
  const [time, setTime] = useState('')
  const [room, setRoom] = useState(preset.room || '')
  const [tables, setTables] = useState(preset.tables || [])
  const [occasion, setOccasion] = useState('')
  const [occNote, setOccNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [sent, setSent] = useState(false)
  const day = useDayData(date, ctx)
  const dateInput = useRef(null)
  const T = SEARCH_TABS.find(t => t.key === tab)

  const diners = [lead && { name: fullName(lead), person_id: lead.id, person: lead }, ...extra].filter(Boolean)
  const name = diners[0]?.name || ''
  const people = uniq([lead, ...extra.map(d => d.person)])
  const allergens = [...new Set(people.flatMap(p => p.allergens || []))]
  const issues = bookingIssues({ kind: 'reservation', date, time, party, room, tables, people }, day, ctx)
  if (time && !slots(date, mealFor(time, settings), settings).includes(time)) issues.unshift({ key: 'hours', step: 2, text: `${fmtTime(time)} is outside service hours.` })
  const { needsPin, approve, sheet } = useApproval(ctx, issues)
  const roomObj = rooms.find(r => r.key === room)
  const occ = OCCASIONS.find(o => o.value === occasion)

  const go = n => {
    if (n === 2 && !time) setTime(startTime(date, ctx.meal, settings))
    setSec(n); setErr('')
  }
  const labels = [
    `Table of ${party}`,
    time ? fmtShort(time) : 'Time',
    tables.length ? `Table ${tables.join('+')}` : roomObj ? roomObj.name : 'Table',
    occasion ? occ.label : 'Occasion',
    'Review',
  ]

  function missing() {
    if (!name) return [0, 'Search for who the reservation is for.']
    if (!time) return [2, 'Pick a time.']
    if (!room) return [3, 'Pick a room.']
    return null
  }
  async function confirm(approvedBy) {
    setBusy(true); setErr('')
    try {
      const saved = await saveBooking(act, {
        kind: 'reservation', service_date: date, time, meal: mealFor(time, settings), party_size: party, room: room || null, tables,
        booking_type: T.type, account_id: lead?.id || null, name, occasion, occasion_note: occasion ? occNote.trim() : '',
        status: 'reserved', created_by: user, ...(approvedBy ? { approved_by: approvedBy } : {}),
      }, diners)
      onSaved(saved)
    } catch (e) { setErr(e.message); setBusy(false) }
  }
  function tryConfirm() {
    const m = missing()
    if (m) { if (m[0]) go(m[0]); setErr(m[1]); return }
    approve(confirm)
  }
  async function toTeresa() {
    if (!name) { setErr('Search for who the reservation is for first.'); return }
    setBusy(true); setErr('')
    try {
      await sendEventRequest({ name, party, date, time: time ? fmtTime(time) : '', room: roomObj?.name || '', phone: lead?.phone || '', email: lead?.email || '',
        notes: occasion ? occasionLabel({ occasion, occasion_note: occNote.trim() }) : '', from: user })
      setSent(true)
    } catch (e) { setErr(e.message) }
    setBusy(false)
  }

  if (sent) return (
    <Sheet title="Sent to Teresa" onClose={onClose} footer={<button className="btn big primary" style={{ flex: 1 }} onClick={onClose}>Done</button>}>
      <p>The request for {name} ({party} guests, {fmtDate(date)}{time ? ` at ${fmtTime(time)}` : ''}) is in Teresa's inbox.</p>
    </Sheet>
  )

  const secIssues = issues.filter(i => i.step === sec)
  const mapCtx = { reservations: day.reservations, tableState: day.tableState, meal: mealFor(time || '18:00', settings), date, settings }

  return (
    <div className="scrim" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="sheet wizard" role="dialog" aria-label="New Reservation">
        <div className="wizhd">
          <div className="row"><h2>New Reservation</h2><button className="x" onClick={onClose} aria-label="Close">×</button></div>
        </div>

        <div className="wizsearch">
          <div className="searchtabs" role="tablist" aria-label="Search in">
            {SEARCH_TABS.map(t => (
              <button key={t.key} role="tab" aria-selected={tab === t.key} className={tab === t.key ? 'on' : ''}
                onClick={() => { if (tab !== t.key) { setTab(t.key); setLead(null) } }}>{t.label}</button>
            ))}
          </div>
          {lead ? <Chosen big p={lead} onClear={() => setLead(null)} />
            : <GuestSearch key={tab} big search={T.search} placeholder={T.placeholder} newStatus={T.add || null} onPick={p => { setLead(p); setErr('') }} autoFocus />}
        </div>

        <div className="secbar" role="tablist" aria-label="Sections" style={{ '--i': sec - 1, '--n': SECTIONS.length }}>
          {SECTIONS.map((s, i) => (
            <button key={s} role="tab" aria-label={s} aria-selected={sec === i + 1} className={(sec === i + 1 ? 'on' : '') + (labels[i] !== s ? ' set' : '')} onClick={() => go(i + 1)}>{labels[i]}</button>
          ))}
          <i className="slider" />
        </div>

        <div className="sheetbody wizbody">
          {sec === 1 && (
            <div className="wizcenter">
              <h3>How many guests?</h3>
              <div className="bigstep">
                <button onClick={() => setParty(Math.max(1, party - 1))} aria-label="Fewer">−</button>
                <span>{party}</span>
                <button onClick={() => setParty(Math.min(60, party + 1))} aria-label="More">+</button>
              </div>
              {secIssues.length > 0 && <div className="brassbox" style={{ textAlign: 'center' }}>{secIssues.map(i => <div key={i.text}>{i.text}</div>)}
                <div className="row" style={{ justifyContent: 'center', marginTop: 8 }}><button className="btn" disabled={busy} onClick={toTeresa}>Send to Teresa as event</button></div></div>}
            </div>
          )}

          {sec === 2 && (
            <div className="stack">
              <div className="datenav">
                <button onClick={() => setDate(addDays(date, -1))} aria-label="Previous day" disabled={date <= today()}>‹</button>
                <button className="mid" onClick={() => dateInput.current?.showPicker?.() ?? dateInput.current?.click()}>
                  <b>{fmtDate(date, { weekday: 'long', month: 'long', day: 'numeric' })}</b>{date === today() && <small>TODAY</small>}
                </button>
                <input ref={dateInput} type="date" min={today()} value={date} onChange={e => { if (e.target.value) setDate(e.target.value) }} className="hiddeninput" tabIndex={-1} aria-hidden="true" />
                <button onClick={() => setDate(addDays(date, 1))} aria-label="Next day">›</button>
              </div>
              <TimeWheel value={time || startTime(date, ctx.meal, settings)} onChange={setTime} />
              <Issues list={secIssues} />
            </div>
          )}

          {sec === 3 && (
            <div className="stack">
              <div className="roomchips">
                {rooms.map(r => {
                  const st = day.roomStates[r.key]
                  const off = !r.tables.length || (st && !st.open && !can(role, 'override'))
                  return <button key={r.key} className={'opt' + (room === r.key ? ' on' : '')} disabled={off} onClick={() => { setRoom(r.key); setTables([]) }}>{r.name}{st && !st.open ? ' · closed' : ''}</button>
                })}
              </div>
              {roomObj && day.ready && (
                <div className="wizmap">
                  <FloorMap room={roomObj} state={{ ...(day.roomStates[room] || { open: true }), open: true, event: null }} ctx={mapCtx} types={ctx.types}
                    highlight={tables} onTable={t => setTables(tables.includes(t.id) ? tables.filter(x => x !== t.id) : [...tables, t.id])} />
                </div>
              )}
              {roomObj && <div className={tables.length ? 'okbox' : 'note'} style={{ textAlign: 'center' }}>
                {tables.length ? `Table ${tables.join(' + ')} · ${roomObj.name} · ${tables.reduce((a, t) => a + (roomObj.tables.find(x => x.id === t)?.seats || 0), 0)} seats` : `${roomObj.name}, table assigned at seating`}
              </div>}
              <Issues list={secIssues} />
            </div>
          )}

          {sec === 4 && (
            <div className="stack">
              <h3 className="wiztitle">Are we celebrating today?</h3>
              <div className="occgrid">
                {OCCASIONS.map(o => <button key={o.value || 'none'} className={'opt' + (occasion === o.value ? ' on' : '')} onClick={() => setOccasion(o.value)}>{o.label}</button>)}
              </div>
              {occasion && <Field label="Details"><input className="in" value={occNote} onChange={e => setOccNote(e.target.value)} aria-label="Occasion details" /></Field>}
              {diners.length > 0 && <DinerList diners={diners} party={party} lockFirst onRemove={i => setExtra(extra.filter((_, j) => j !== i - 1))} onAdd={d => setExtra([...extra, d])} />}
            </div>
          )}

          {sec === 5 && (
            <div className="stack tight">
              <div className="revhead">
                <b>{name ? lastFirst(name) : 'No guest chosen'}</b>
                {lead?.member_number && <span className="numtag">#{lead.member_number}</span>}
              </div>
              {allergens.length > 0 && <div className="allergy"><small>ALLERGY ALERT</small><b>{allergens.join(', ')}</b></div>}
              <div className="revgrid">
                {[
                  [2, 'Date', fmtDate(date, { weekday: 'short', month: 'short', day: 'numeric' })],
                  [2, 'Time', time ? `${fmtShort(time)} · ${mealFor(time, settings) === 'lunch' ? 'Lunch' : 'Dinner'}` : '—'],
                  [1, 'Party', `${party} guest${party === 1 ? '' : 's'}`],
                  [3, 'Table', tables.length ? `${tables.join(' + ')} · ${roomObj?.name}` : roomObj ? roomObj.name : '—'],
                  [4, 'Occasion', occasion ? occasionLabel({ occasion, occasion_note: occNote.trim() }) : 'None'],
                  [4, 'Diners', diners.length ? `${diners.length} of ${party}` : '—'],
                ].map(([to, k, v]) => <button key={k} className="revcell" onClick={() => go(to)}><span>{k}</span><b>{v}</b></button>)}
              </div>
              {extra.length > 0 && <div className="revdiners">{diners.map((d, i) => <span key={i}>{d.person_id ? lastFirst(d.name) : d.name}</span>)}</div>}
              <Issues list={issues} />
            </div>
          )}
        </div>

        <div className="sheetft wizft">
          {err && <span className="err" style={{ flexBasis: '100%' }}>{err}</span>}
          <button className="btn big" style={{ flex: 1 }} onClick={onClose}>Cancel</button>
          {sec < SECTIONS.length
            ? <button className="btn big primary" style={{ flex: 2 }} onClick={() => go(sec + 1)}>Next ›</button>
            : <>
              {issues.some(i => i.key === 'big') && <button className="btn big" disabled={busy} onClick={toTeresa}>Send to Teresa</button>}
              <button className="btn big primary" style={{ flex: 2 }} disabled={busy} onClick={tryConfirm}>{needsPin ? 'Manager approval' : 'Confirm reservation'}</button>
            </>}
        </div>
      </div>
      {sheet}
    </div>
  )
}

/* Three-part time wheel: hour, minute in 15s, AM/PM. */
const ITEM = 44
const HOURS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]
const MINS = ['00', '15', '30', '45']
const HALVES = ['AM', 'PM']

export function TimeWheel({ value, onChange }) {
  const m = toMin(value)
  const h24 = Math.floor(m / 60)
  const hi = ((h24 + 11) % 12)
  const mi = Math.min(3, Math.round((m % 60) / 15))
  const ai = h24 < 12 ? 0 : 1
  const set = (h, mm, a) => onChange(fromMin(((HOURS[h] % 12) + (a ? 12 : 0)) * 60 + Number(MINS[mm])))
  return (
    <div className="wheel" role="group" aria-label="Time">
      <WheelCol label="Hour" items={HOURS} index={hi} onIndex={i => set(i, mi, ai)} />
      <span className="wheelsep">:</span>
      <WheelCol label="Minute" items={MINS} index={mi} onIndex={i => set(hi, i, ai)} />
      <WheelCol label="AM or PM" items={HALVES} index={ai} onIndex={i => set(hi, mi, i)} />
      <i className="wheelband" />
    </div>
  )
}

function WheelCol({ items, index, onIndex, label }) {
  const ref = useRef(null)
  const timer = useRef(null)
  const first = useRef(true)
  useEffect(() => {
    const el = ref.current
    if (!el || Math.round(el.scrollTop / ITEM) === index) { first.current = false; return }
    el.scrollTo({ top: index * ITEM, behavior: first.current ? 'auto' : 'smooth' })
    first.current = false
  }, [index])
  useEffect(() => () => clearTimeout(timer.current), [])
  const onScroll = () => {
    clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      const el = ref.current
      if (!el) return
      const i = Math.max(0, Math.min(items.length - 1, Math.round(el.scrollTop / ITEM)))
      if (i !== index) onIndex(i)
    }, 110)
  }
  const onKey = e => {
    if (e.key === 'ArrowUp' && index > 0) { e.preventDefault(); onIndex(index - 1) }
    if (e.key === 'ArrowDown' && index < items.length - 1) { e.preventDefault(); onIndex(index + 1) }
  }
  return (
    <div className="wheelcol" ref={ref} onScroll={onScroll} onKeyDown={onKey} tabIndex={0} role="listbox" aria-label={label} aria-activedescendant={undefined}>
      {items.map((it, i) => (
        <div key={it} role="option" aria-selected={i === index} className={'wheelitem' + (i === index ? ' on' : '')} onClick={() => onIndex(i)}>{it}</div>
      ))}
    </div>
  )
}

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
    <Sheet title={isNew ? 'New reservation' : 'Edit reservation'} sub={`${fmtDate(date)} · ${meal === 'lunch' ? 'Lunch' : 'Dinner'}`} onClose={onClose}
      footer={<>
        {err && <span className="err" style={{ flexBasis: '100%' }}>{err}</span>}
        <button className="btn big" style={{ flex: 1 }} onClick={onClose}>Cancel</button>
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
                  return <option key={t.id} value={`${r.key}|${t.id}`}>Table {t.label} · {t.seats} seats{s.status !== 'open' ? ` · ${STATUS_LABEL[s.status].toLowerCase()}` : ''}</option>
                })}
              </optgroup>
            ))}
            {tables.length > 1 && <option value={spot}>Tables {tables.join(' + ')}</option>}
          </select>
        </Field>
        <Field label="Notes and special requests"><textarea className="in" rows={3} value={notes} onChange={e => setNotes(e.target.value)} /></Field>
        {!isNew && <Field label="Status"><Opts value={status} onChange={setStatus} options={STATUS_FLOW.map(s => ({ value: s, label: STATUS_LABEL[s] }))} /></Field>}
        <Issues list={issues} />
        {isNew && (onWalkin || onBlockTable) && <div className="row" style={{ justifyContent: 'center', gap: 18 }}>
          {onWalkin && <button className="linkbtn" onClick={onWalkin}>Seat a walk-in here instead</button>}
          {onBlockTable && <button className="linkbtn" onClick={onBlockTable}>Mark this table unavailable instead</button>}
        </div>}
      </div>
      {sheet}
    </Sheet>
  )
}

/* ─────────────────────────── Waitlist and walk-ins ─────────────────────────── */

export function WaitlistSheet({ ctx, act, onClose, onSaved }) {
  const [pick, setPick] = useState(null)
  const [name, setName] = useState('')
  const [party, setParty] = useState(2)
  const [room, setRoom] = useState('')
  const [err, setErr] = useState('')
  const nm = pick ? fullName(pick) : name.trim()
  const save = async () => {
    if (!nm) { setErr('Add a name.'); return }
    try {
      const time = fromMin(Math.floor(nowMin() / 5) * 5)
      const saved = await saveBooking(act, { kind: 'waitlist', status: 'waitlist', service_date: ctx.date, time, meal: ctx.meal, party_size: party, room: room || null, tables: [], account_id: pick?.id || null, name: nm, booking_type: pick?.status === 'member' ? 'member' : 'unaffiliated', created_by: ctx.user }, [{ name: nm, person_id: pick?.id }])
      onSaved(saved)
    } catch (e) { setErr(e.message) }
  }
  return (
    <Sheet title="Add to wait list" sub="Walk-in guest waiting for a table" onClose={onClose}
      footer={<>{err && <span className="err" style={{ flexBasis: '100%' }}>{err}</span>}<button className="btn big" style={{ flex: 1 }} onClick={onClose}>Cancel</button><button className="btn big primary waitbtn" style={{ flex: 2 }} onClick={save}>Add to wait list</button></>}>
      <div className="stack">
        <Field label="Guest name">{pick ? <Chosen p={pick} onClear={() => setPick(null)} /> : <GuestSearch allowTyped autoFocus placeholder="Search member directory or type a name" value={name} onType={setName} onPick={p => (p.id ? setPick(p) : setName(p.name))} />}</Field>
        <Field label="Party size"><Stepper value={party} onChange={setParty} /></Field>
        <Field label="Preferred dining area"><Opts value={room} onChange={setRoom} options={[{ value: '', label: 'No preference' }, ...ctx.rooms.filter(r => ctx.roomStates[r.key]?.open).map(r => ({ value: r.key, label: r.name }))]} /></Field>
      </div>
    </Sheet>
  )
}

export function WalkinSheet({ ctx, act, preset = {}, onClose, onSaved }) {
  const [pick, setPick] = useState(null)
  const [name, setName] = useState('')
  const [party, setParty] = useState(preset.party_size || 2)
  const [room, setRoom] = useState(preset.room || ctx.rooms.find(r => ctx.roomStates[r.key]?.open)?.key || '')
  const [tables, setTables] = useState(preset.tables || [])
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const roomObj = ctx.rooms.find(r => r.key === room)
  const ppl = uniq([pick])
  const issues = bookingIssues({ kind: 'walkin', date: ctx.date, time: fromMin(nowMin()), party, room, tables, people: ppl }, { reservations: ctx.reservations, tableState: ctx.tableState, roomStates: ctx.roomStates }, ctx)
  const seat = async () => {
    if (!tables.length) { setErr('Pick a table.'); return }
    setBusy(true)
    try {
      const nm = pick ? fullName(pick) : name.trim() || 'Walk-in'
      const saved = await saveBooking(act, { kind: 'walkin', status: 'seated', service_date: ctx.date, time: fromMin(Math.floor(nowMin() / 5) * 5), meal: ctx.meal, party_size: party, arrived: party, room, tables, account_id: pick?.id || null, name: nm, booking_type: pick?.status === 'member' ? 'member' : 'unaffiliated', seated_at: new Date().toISOString(), created_by: ctx.user }, [{ name: nm, person_id: pick?.id }])
      for (const t of tables) await act.setTable(ctx.date, ctx.meal, room, t, { status: null, flags: { bread: true } })
      onSaved(saved)
    } catch (e) { setErr(e.message); setBusy(false) }
  }
  return (
    <Sheet title="Walk-in" onClose={onClose}
      footer={<>{err && <span className="err" style={{ flexBasis: '100%' }}>{err}</span>}<button className="btn big" style={{ flex: 1 }} onClick={onClose}>Cancel</button><button className="btn big primary" style={{ flex: 2 }} disabled={busy} onClick={seat}>Seat now</button></>}>
      <div className="stack">
        <Field label="Party size"><Stepper value={party} onChange={setParty} /></Field>
        <Field label="Name">{pick ? <Chosen p={pick} onClear={() => setPick(null)} /> : <GuestSearch allowTyped placeholder="Search member directory or type a name" value={name} onType={setName} onPick={p => (p.id ? setPick(p) : setName(p.name))} />}</Field>
        <Field label="Room"><Opts value={room} onChange={v => { setRoom(v); setTables([]) }} options={ctx.rooms.filter(r => r.tables.length && ctx.roomStates[r.key]?.open).map(r => ({ value: r.key, label: r.name }))} /></Field>
        {roomObj && <Field label="Table"><Opts multi value={tables} onChange={setTables} options={roomObj.tables.map(t => {
          const s = tableStatus(room, t.id, { ...ctx, roomOpen: true })
          return { value: t.id, label: `${t.label} · ${t.seats}${s.status !== 'open' ? ` (${STATUS_LABEL[s.status].toLowerCase()})` : ''}`, disabled: s.status === 'sat' || s.status === 'blocked' }
        })} /></Field>}
        <Issues list={issues} />
      </div>
    </Sheet>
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
      {p.allergens?.length > 0 && <span className="chip warn">{p.allergens.join(', ')}</span>}
      <button className="x" type="button" onClick={onClear} aria-label="Change">×</button>
    </div>
  )
}

// Directory search with v10's "Add new guest" when nothing matches.
export function GuestSearch({ members, search, big, placeholder, onPick, allowTyped, newStatus, sponsor, autoFocus, value, onType }) {
  const [adding, setAdding] = useState(null)
  if (adding) return <NewGuest initialName={adding} status={newStatus || 'guest'} sponsor={sponsor} onCancel={() => setAdding(null)} onDone={p => { setAdding(null); onPick(p) }} />
  return <PersonPicker members={members} search={search} big={big} placeholder={placeholder} autoFocus={autoFocus} value={value} onType={onType}
    allowNew={allowTyped} onPick={onPick} onAddNew={newStatus !== null ? q => setAdding(q) : undefined} />
}

function NewGuest({ initialName, status, sponsor, onCancel, onDone }) {
  const parts = initialName.trim().split(/\s+/)
  const [g, setG] = useState({ first_name: parts.length > 1 ? parts.slice(0, -1).join(' ') : parts[0] || '', last_name: parts.length > 1 ? parts[parts.length - 1] : '', phone: '', allergens: '', home_club: '' })
  const [err, setErr] = useState('')
  const ok = g.first_name.trim() && g.last_name.trim()
  const save = async () => {
    if (!ok) return
    try {
      const row = { first_name: g.first_name.trim(), last_name: g.last_name.trim(), phone: g.phone || null, status, allergens: g.allergens.split(',').map(s => s.trim()).filter(Boolean), home_club: g.home_club || null, sponsor_id: sponsor?.id || null }
      const saved = await must(res.from('people').insert(row).select())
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
        <input className="in" placeholder="Allergies" aria-label="Allergies" value={g.allergens} onChange={e => setG({ ...g, allergens: e.target.value })} />
        {status === 'reciprocal' && <input className="in" placeholder="Home club" aria-label="Home club" value={g.home_club} onChange={e => setG({ ...g, home_club: e.target.value })} />}
      </div>
      <div className="row end" style={{ marginTop: 8 }}>{err && <span className="err">{err}</span>}<button className="btn" onClick={onCancel}>Cancel</button><button className="btn primary" disabled={!ok} onClick={save}>Add guest</button></div>
    </div>
  )
}

// v10's Diners card: count against party size, add by search or typed name, remove with ×.
export function DinerList({ diners, party, onAdd, onRemove, lockFirst }) {
  const [adding, setAdding] = useState(false)
  return (
    <div className="diners">
      <div className="dhd"><span className="lbl" style={{ margin: 0 }}>Diners ({diners.length} of {party})</span>
        <button className="btn sm" onClick={() => setAdding(!adding)}>{adding ? 'Cancel' : 'Add diner'}</button></div>
      {diners.map((d, i) => (
        <div className="drow" key={i}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="nm">{d.name}</div>
            {d.person?.member_number && <div className="note">#{d.person.member_number}</div>}
          </div>
          {d.person?.allergens?.length > 0 && <span className="chip warn">{d.person.allergens.join(', ')}</span>}
          {!(lockFirst && i === 0) && diners.length > 1 && <button className="x" aria-label={`Remove ${d.name}`} onClick={() => onRemove(i)}>×</button>}
        </div>
      ))}
      {adding && <div style={{ padding: '8px 12px' }}><PersonPicker allowNew autoFocus placeholder="Search member or type guest name" onPick={p => { onAdd(p.id ? { name: fullName(p), person_id: p.id, person: p } : { name: p.name }); setAdding(false) }} /></div>}
    </div>
  )
}
