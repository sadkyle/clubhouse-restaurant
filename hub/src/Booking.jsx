import { useMemo, useState } from 'react'
import { Sheet, Field, Stepper, Opts, PinSheet } from './ui.jsx'
import { PersonPicker } from './People.jsx'
import { sb } from './lib/supabase.js'
import { slots, fmtTime, fmtDate, mealFor, closedReason, nowMin, fromMin, toMin, today } from './lib/time.js'
import { capCheck, tableWarnings, fullName } from './lib/rules.js'
import { can, tableStatus } from './lib/service.js'

const TYPES = [
  { value: 'member', label: 'Member' },
  { value: 'guest', label: 'Guest of a member' },
  { value: 'reciprocal', label: 'Reciprocal' },
  { value: 'unaffiliated', label: 'No account' },
]
const TITLES = { reservation: 'New reservation', walkin: 'Walk-in', waitlist: 'Add to waitlist' }

export function BookingSheet({ mode, initial, ctx, act, onClose, onSaved }) {
  const { date, settings, rooms, roomStates, reservations, diners: allDiners, people, role, user } = ctx
  const editing = !!initial?.id
  const kind = initial?.kind || mode
  const nowSlot = fromMin(Math.ceil(nowMin() / 5) * 5)
  const [f, setF] = useState(() => ({
    booking_type: initial?.booking_type || 'member',
    service_date: initial?.service_date || date,
    time: initial?.time?.slice(0, 5) || (kind === 'reservation' ? defaultTime(date, ctx.meal, settings) : nowSlot),
    party_size: initial?.party_size || 2,
    room: initial?.room || '',
    tables: initial?.tables || [],
    phone: initial?.phone || '', email: initial?.email || '', notes: initial?.notes || '',
    home_club: '',
  }))
  const [account, setAccount] = useState(initial?.account_id ? people[initial.account_id] : null)
  const [diners, setDiners] = useState(() => editing
    ? allDiners.filter(d => d.reservation_id === initial.id).map(d => ({ name: d.name, person_id: d.person_id, person: people[d.person_id] }))
    : [])
  const [gate, setGate] = useState(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const set = patch => setF(x => ({ ...x, ...patch }))

  const meal = mealFor(f.time, settings)
  const sameDay = f.service_date === date
  const room = rooms.find(r => r.key === f.room)
  const leadName = diners[0]?.name || (account ? fullName(account) : '')

  // Issues that need a decision before saving.
  const issues = useMemo(() => {
    const out = []
    const closed = closedReason(f.service_date, settings)
    if (closed && kind === 'reservation') out.push({ key: 'closed', pin: true, text: `${closed} (${fmtDate(f.service_date)}).` })
    if (sameDay && f.room && roomStates[f.room] && !roomStates[f.room].open) out.push({ key: 'room', pin: true, text: `${room?.name} is closed: ${roomStates[f.room].reason}.` })
    if (kind !== 'walkin' && f.party_size > (settings.maxParty || 12)) out.push({ key: 'big', pin: true, text: `Parties over ${settings.maxParty || 12} need manager approval or go to Teresa as an event.` })
    if (kind === 'reservation' && sameDay) {
      const cap = capCheck({ time: f.time, party: f.party_size, room: f.room, excludeId: initial?.id }, reservations, settings)
      if (cap) for (const c of cap.checks) out.push({ key: 'cap', pin: cap.mode === 'hard', text: `${c.label === 'Clubhouse' ? 'Clubhouse' : rooms.find(r => r.key === c.label)?.name} has ${c.used} ${c.unit} booked within ${cap.window} minutes of ${fmtTime(f.time)} (limit ${c.limit}).` })
    }
    const ppl = [...new Map([account, ...diners.map(d => d.person)].filter(Boolean).map(p => [p.id, p])).values()]
    for (const w of tableWarnings(f.room, f.tables, ppl)) out.push({ key: 'pref', text: w })
    if (sameDay && room) for (const t of f.tables) {
      const s = tableStatus(f.room, t, { reservations: reservations.filter(r => r.id !== initial?.id), tableState: ctx.tableState, roomOpen: true, meal, date })
      if (kind === 'walkin' && s.status !== 'open') out.push({ key: 'tbl', text: `Table ${t} is ${s.status}.` })
      if (kind === 'reservation' && s.upcoming) {
        const clash = s.upcoming.find(r => Math.abs(toMin(r.time) - toMin(f.time)) < 120)
        if (clash) out.push({ key: 'tbl', text: `Table ${t} is reserved for ${clash.name} at ${fmtTime(clash.time)}.` })
      }
    }
    return out
  }, [f, account, diners, kind, reservations, settings, roomStates, room, sameDay, meal, date, ctx.tableState, initial, rooms])

  const needsPin = issues.some(i => i.pin) && !can(role, 'override')
  const hasBig = issues.some(i => i.key === 'big')

  function validate() {
    if (!leadName && kind !== 'walkin') return 'Add a name.'
    if (f.booking_type === 'guest' && !account) return 'Pick the member hosting this guest.'
    if (f.booking_type === 'guest' && !diners.length) return 'Add the guest’s name.'
    if (!f.time) return 'Pick a time.'
    if (kind === 'walkin' && !f.tables.length) return 'Pick a table.'
    return ''
  }

  async function save(approvedBy) {
    const v = validate(); if (v) { setErr(v); return }
    setBusy(true); setErr('')
    try {
      const notes = [f.booking_type === 'reciprocal' && f.home_club && !f.notes.includes(f.home_club) ? `Home club: ${f.home_club}` : '', f.notes].filter(Boolean).join('. ')
      const row = {
        ...(editing ? { id: initial.id } : {}),
        kind, service_date: f.service_date, time: f.time, meal: mealFor(f.time, settings), party_size: f.party_size,
        room: f.room || null, tables: f.tables, booking_type: f.booking_type, account_id: account?.id || null,
        name: leadName || 'Walk-in', phone: f.phone || null, email: f.email || null, notes,
        ...(approvedBy ? { approved_by: approvedBy } : {}),
        ...(!editing ? {
          status: kind === 'waitlist' ? 'waitlist' : kind === 'walkin' ? 'seated' : 'reserved',
          created_by: user,
          ...(kind === 'walkin' ? { seated_at: new Date().toISOString(), arrived: f.party_size } : {}),
        } : {}),
      }
      const list = diners.length ? diners : leadName ? [{ name: leadName, person_id: account?.id }] : []
      const saved = await act.saveReservation(row, list)
      if (kind === 'walkin' && f.room) for (const t of f.tables) await act.setTable(f.service_date, row.meal, f.room, t, { status: null, flags: { bread: true } })
      onSaved(saved)
    } catch (e) { setErr(e.message); setBusy(false) }
  }

  function trySave() {
    const v = validate(); if (v) { setErr(v); return }
    if (needsPin) { setGate('pin'); return }
    save(issues.some(i => i.pin) ? user : null)
  }

  async function sendEvent() {
    setBusy(true); setErr('')
    const { error } = await sb.functions.invoke('event-request', {
      body: { name: leadName, party: f.party_size, date: f.service_date, time: fmtTime(f.time), room: room?.name || '', phone: f.phone, email: f.email, notes: f.notes, from: user },
    })
    setBusy(false)
    if (error) setErr('The email did not send. ' + (error.message || ''))
    else { setGate('sent') }
  }

  const slotList = slots(f.service_date, meal, settings)
  const openRooms = rooms.map(r => {
    const st = sameDay ? roomStates[r.key] : null
    return { value: r.key, label: r.name, disabled: !r.tables.length || (st && !st.open && !can(role, 'override')) }
  })

  if (gate === 'sent') return (
    <Sheet title="Sent to Teresa" onClose={onClose} footer={<button className="btn primary" onClick={onClose}>Done</button>}>
      <p>The request for {leadName || 'this party'} ({f.party_size} guests, {fmtDate(f.service_date)} at {fmtTime(f.time)}) is in Teresa's inbox.</p>
    </Sheet>
  )

  return (
    <>
      <Sheet title={editing ? 'Edit reservation' : TITLES[kind]} sub={sameDay ? fmtDate(f.service_date) : ''} onClose={onClose} wide
        footer={<>
          {issues.length > 0 && <div className="alertbox" style={{ flexBasis: '100%' }}>{issues.map((i, n) => <div key={n}>{i.text}</div>)}</div>}
          {err && <span className="err" style={{ marginRight: 'auto' }}>{err}</span>}
          <button className="btn" onClick={onClose}>Cancel</button>
          {hasBig && <button className="btn" disabled={busy} onClick={sendEvent}>Send to Teresa as event</button>}
          <button className="btn primary" disabled={busy} onClick={trySave}>
            {needsPin ? 'Manager approval' : issues.length ? 'Save anyway' : kind === 'walkin' ? 'Seat now' : 'Save'}
          </button>
        </>}>
        <div className="stack">
          <Field label="Booking for"><Opts value={f.booking_type} options={TYPES} onChange={v => { set({ booking_type: v }); setAccount(null); setDiners([]) }} /></Field>

          {f.booking_type === 'member' && (
            <Field label="Member">
              {account ? <Chosen p={account} onClear={() => { setAccount(null); setDiners(ds => ds.filter(d => d.person_id !== account.id)) }} />
                : <PersonPicker members autoFocus onPick={p => { setAccount(p); setDiners(ds => [{ name: fullName(p), person_id: p.id, person: p }, ...ds]); set({ phone: f.phone || p.phone || '', email: f.email || p.email || '' }) }} />}
            </Field>
          )}
          {f.booking_type === 'guest' && (
            <div className="grid2">
              <Field label="Hosting member">
                {account ? <Chosen p={account} onClear={() => setAccount(null)} /> : <PersonPicker members onPick={setAccount} />}
              </Field>
              <Field label="Guest">
                <PersonPicker allowNew placeholder="Guest name" onPick={p => setDiners(ds => [...ds, p.id ? { name: fullName(p), person_id: p.id, person: p } : { name: p.name }])} />
              </Field>
            </div>
          )}
          {(f.booking_type === 'reciprocal' || f.booking_type === 'unaffiliated') && (
            <div className="grid2">
              <Field label="Name">
                <PersonPicker allowNew placeholder="Guest name" onPick={p => setDiners(ds => [...ds, p.id ? { name: fullName(p), person_id: p.id, person: p } : { name: p.name }])} />
              </Field>
              {f.booking_type === 'reciprocal' && <Field label="Home club"><input className="in" value={f.home_club} onChange={e => set({ home_club: e.target.value })} /></Field>}
            </div>
          )}

          {diners.length > 0 && (
            <Field label="Diners">
              <div className="stack" style={{ gap: 6 }}>
                {diners.map((d, i) => (
                  <div className="diner" key={i}>
                    <span style={{ fontFamily: 'var(--serif)', fontWeight: 600 }}>{d.name}</span>
                    {d.person?.allergens?.length > 0 && <span className="chip warn">{d.person.allergens.join(', ')}</span>}
                    {diners.length > 1 && <button className="x" type="button" aria-label={`Remove ${d.name}`} onClick={() => setDiners(diners.filter((_, j) => j !== i))}>×</button>}
                  </div>
                ))}
                <AddDiner onAdd={d => setDiners([...diners, d])} />
              </div>
            </Field>
          )}

          <div className="row" style={{ gap: 18, alignItems: 'flex-end' }}>
            <Field label="Party size"><Stepper value={f.party_size} onChange={v => set({ party_size: v })} /></Field>
            {kind === 'reservation' && <Field label="Date"><input className="in" type="date" value={f.service_date} min={editing ? undefined : today()} onChange={e => set({ service_date: e.target.value, tables: [] })} /></Field>}
            {kind !== 'walkin' && <Field label="Exact time"><input className="in" type="time" step="60" value={f.time} onChange={e => set({ time: e.target.value })} /></Field>}
          </div>
          {kind === 'reservation' && (
            <Field label={meal === 'dinner' ? 'Dinner' : 'Lunch'}>
              <div className="row" style={{ marginBottom: 6 }}>
                <Opts value={meal} options={[{ value: 'lunch', label: 'Lunch' }, { value: 'dinner', label: 'Dinner' }]}
                  onChange={m => set({ time: slots(f.service_date, m, settings)[0] })} />
              </div>
              <Opts value={f.time} options={slotList.map(s => ({ value: s, label: fmtTime(s) }))} onChange={v => set({ time: v })} />
            </Field>
          )}

          <Field label="Room"><Opts value={f.room} options={openRooms} onChange={v => set({ room: v === f.room ? '' : v, tables: [] })} /></Field>
          {room && (
            <Field label="Table">
              <Opts multi value={f.tables} onChange={v => set({ tables: v })}
                options={room.tables.map(t => {
                  const s = sameDay ? tableStatus(room.key, t.id, { reservations: reservations.filter(r => r.id !== initial?.id), tableState: ctx.tableState, roomOpen: true, meal, date }) : null
                  const pref = [account, ...diners.map(d => d.person)].some(p => p?.prefer_tables?.includes(`${room.key}:${t.id}`))
                  return { value: t.id, label: `${t.label} · ${t.seats}${pref ? ' ★' : ''}${s && s.status !== 'open' ? ` (${s.status})` : ''}` }
                })} />
            </Field>
          )}

          <div className="grid2">
            <Field label="Phone"><input className="in" type="tel" value={f.phone} onChange={e => set({ phone: e.target.value })} /></Field>
            <Field label="Email"><input className="in" type="email" value={f.email} onChange={e => set({ email: e.target.value })} /></Field>
          </div>
          <Field label="Tonight's notes"><textarea className="in" value={f.notes} onChange={e => set({ notes: e.target.value })} /></Field>

        </div>
      </Sheet>
      {gate === 'pin' && <PinSheet settings={settings} reason={issues.filter(i => i.pin).map(i => i.text).join(' ')} onClose={() => setGate(null)} onOk={() => { setGate(null); save('Manager PIN') }} />}
    </>
  )
}

function defaultTime(date, meal, st) {
  const list = slots(date, meal, st)
  if (date !== today()) return list[0]
  return list.find(s => toMin(s) >= nowMin()) || list[list.length - 1]
}

function Chosen({ p, onClear }) {
  return (
    <div className="diner">
      <span style={{ fontFamily: 'var(--serif)', fontWeight: 600 }}>{fullName(p)}</span>
      {p.member_number && <span className="note">#{p.member_number}</span>}
      <button className="x" type="button" onClick={onClear} aria-label="Change">×</button>
    </div>
  )
}

function AddDiner({ onAdd }) {
  const [on, setOn] = useState(false)
  if (!on) return <div><button type="button" className="btn sm" onClick={() => setOn(true)}>Add diner</button></div>
  return <PersonPicker allowNew autoFocus placeholder="Diner name or member number" onPick={p => { onAdd(p.id ? { name: fullName(p), person_id: p.id, person: p } : { name: p.name }); setOn(false) }} />
}
