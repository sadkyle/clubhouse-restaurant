import { Fragment, useEffect, useState } from 'react'
import { Sheet, Field, Stepper, Opts, Switch, PinSheet } from './ui.jsx'
import { fmtTime, fmtDate, dayFlag, fromMin } from './lib/time.js'
import { STATUS_LABEL, can, tableStatus, tableRefs, tableText } from './lib/service.js'
import { fullName, expectedEnd, occasionLabel, dietOf, dietRow } from './lib/rules.js'
import { DietPicker, DietChips, partyDiet } from './Diet.jsx'
import { partyPeople } from './Host.jsx'
import { DinerList } from './Booking.jsx'
import { ProfileSheet, loadFamily } from './Profile.jsx'
import { lastFirst } from './lib/names.js'
import { res, must } from './lib/supabase.js'

const seen = new Set()

// v10 reservation view: who, allergy alert, notes, diners, server and table, then actions.
export const WAITING_AREAS = ['Bar', 'Lobby', 'Fire pit', 'Pavilion']
const half = n => Math.max(1, Math.floor(n / 2))

export function ReservationSheet({ r, ctx, act, onClose, onEdit, startSeat, inline }) {
  const { date, rooms, diners, people, settings, role, serverOf } = ctx
  const ppl = partyPeople(r, diners, people)
  const lead = people[r.account_id]
  const todays = ppl.flatMap(p => [dayFlag(p.birthday, date) === 'today' && `${p.first_name}'s birthday`, dayFlag(p.anniversary, date) === 'today' && `${fullName(p)}'s anniversary`]).filter(Boolean)
  const [celebrate, setCelebrate] = useState(() => todays.length > 0 && !seen.has(r.id))
  const [confirm, setConfirm] = useState(startSeat === 'partial' ? 'partial' : startSeat ? 'seated' : null)     // 'seated' | 'partial'
  const [askCancel, setAskCancel] = useState(false)
  const [pickSrv, setPickSrv] = useState(false)
  const [profile, setProfile] = useState(null)
  const [family, setFamily] = useState([])
  useEffect(() => {
    let live = true
    if (lead?.id) loadFamily(lead).then(f => { if (live) setFamily(f) }).catch(() => {})
    return () => { live = false }
  }, [lead?.id])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const list = diners.filter(d => d.reservation_id === r.id).map(d => ({ ...d, person: people[d.person_id] }))
  const shown = list.length ? list : [{ name: r.name, person: lead }]
  const room = rooms.find(x => x.key === r.room)
  const srv = serverOf(r)
  const pdiet = partyDiet(ppl)
  const allergens = pdiet.allergies
  const personal = can(role, 'personal')
  const alerts = personal ? ppl.filter(p => p.alert) : []
  const prefs = lead?.preferences, mnotes = personal && lead?.notes
  const occ = occasionLabel(r)
  const marks = ppl.flatMap(p => [dayFlag(p.birthday, date) && `${p.first_name}'s birthday ${dayFlag(p.birthday, date) === 'today' ? 'today' : dayFlag(p.birthday, date)}`, dayFlag(p.anniversary, date) && `Anniversary ${dayFlag(p.anniversary, date) === 'today' ? 'today' : dayFlag(p.anniversary, date)}`]).filter(Boolean)
  const end = expectedEnd(r, settings)
  const st = r.status
  const seatable = ['reserved', 'partial', 'waitlist'].includes(st)
  const seated = st === 'seated'
  const done = ['finished', 'cancelled', 'no_show'].includes(st)
  const go = async fn => { setBusy(true); setErr(''); try { await fn(); onClose() } catch (e) { setErr(e.message); setBusy(false) } }
  const saveDiners = next => act.saveReservation({ id: r.id }, next.map(d => ({ name: d.name, person_id: d.person_id || d.person?.id })))
  const finish = () => go(async () => {
    await act.setStatus(r.id, 'finished', { finished_at: new Date().toISOString() })
    for (const t of tableRefs(r)) if (t.room) await act.setTable(r.service_date, r.meal, t.room, t.id, { status: 'dirty' })
  })

  if (celebrate) return (
    <Sheet inline={inline} title="Celebration today" onClose={() => { seen.add(r.id); setCelebrate(false) }}
      footer={<button className="btn big primary" style={{ flex: 1 }} onClick={() => { seen.add(r.id); setCelebrate(false) }}>Got it</button>}>
      <div className="big-modal">
        {todays.map(t => <h1 key={t}>{t}</h1>)}
        <p className="note">{lastFirst(r.name)} · {r.party_size} guests · {fmtTime(r.time)}</p>
      </div>
    </Sheet>
  )
  if (confirm) return <SeatConfirm inline={inline} r={r} mode={confirm} ctx={ctx} act={act} srv={srv} onBack={() => (startSeat ? onClose() : setConfirm(null))} onEdit={() => onEdit(r)} onDone={onClose} />

  const unseat = () => go(async () => {
    await act.saveReservation({ id: r.id, status: r.kind === 'waitlist' ? 'waitlist' : 'reserved', arrived: 0, seated_at: null })
    for (const t of tableRefs(r)) if (t.room) await act.setTable(r.service_date, r.meal, t.room, t.id, { status: null })
  })
  const arrive = patch => act.saveReservation({ id: r.id, ...patch }).catch(e => setErr(e.message))
  const areas = settings.waitingAreas?.length ? settings.waitingAreas : WAITING_AREAS
  const waiting = ['reserved', 'waitlist'].includes(st)
  const servers = ctx.serversOn || []

  if (pickSrv) return (
    <Sheet inline={inline} title="Assign server" sub={`${lastFirst(r.name)}${room ? ` · ${room.name}` : ''}`} onClose={() => setPickSrv(false)}>
      <div className="srvlist">
        {servers.map(x => (
          <button key={x.id} className={'srvpick' + (r.server_id === x.id ? ' on' : '')} disabled={busy}
            onClick={async () => { setBusy(true); try { await act.saveReservation({ id: r.id, server_id: x.id }); setPickSrv(false) } catch (e) { setErr(e.message) } setBusy(false) }}>
            <span className="srvdot">{x.initials}</span>{x.name}
          </button>
        ))}
        {r.server_id && <button className="srvpick" disabled={busy} onClick={async () => { setBusy(true); await act.saveReservation({ id: r.id, server_id: null }); setBusy(false); setPickSrv(false) }}>Use the room's server</button>}
        {!servers.length && <div className="empty">No servers on for this day.</div>}
      </div>
      {err && <div className="err">{err}</div>}
    </Sheet>
  )

  return (
    <Sheet inline={inline} onClose={onClose}>
      <div className="stack rv">
        <div className="rvhead">
          <div className="rvname">{lastFirst(r.name)}</div>
          <div className="row" style={{ gap: 8 }}>
            {r.booking_type === 'reciprocal' && <span className="chip">Reciprocal</span>}
            {r.booking_type === 'guest' && <span className="chip">Guest</span>}
            <span className="rvmeta">{r.kind === 'waitlist' && st === 'waitlist' ? 'Wait list' : fmtTime(r.time)}</span>
            <span className="rvmeta">{st === 'partial' ? `${r.arrived} of ${r.party_size}` : r.party_size} guests</span>
            {st !== 'reserved' && <span className={`chip st-${st}`}>{STATUS_LABEL[st]}</span>}
            {marks.map(m => <span key={m} className="chip brass">{m}</span>)}
          </div>
          {occ && <div className="rvocc">{occ}</div>}
        </div>
        {allergens.length > 0 && <div className="allergy"><small>ALLERGY ALERT</small><b>{allergens.join(', ')}</b></div>}
        {pdiet.others.length > 0 && <div className="dchips"><DietChips items={pdiet.others} /></div>}
        {alerts.map(p => <div key={p.id} className="allergy"><small>ALERT · {fullName(p).toUpperCase()}</small><b>{p.alert}</b></div>)}
        {(r.notes || prefs || mnotes) && (
          <div className="notesbox">
            {r.notes && <div><small>Reservation notes</small><div>{r.notes}</div></div>}
            {prefs && <div><small>Member preferences</small><div>{lead.preferences}</div></div>}
            {mnotes && <div><small>Member notes</small><div>{lead.notes}</div></div>}
          </div>
        )}
        <DinerList diners={shown} party={r.party_size} family={family} onOpen={d => setProfile(d.person || { id: d.person_id, first_name: d.name })}
          onAdd={d => saveDiners([...shown, d]).then(() => shown.length + 1 > r.party_size && act.saveReservation({ id: r.id, party_size: shown.length + 1 })).catch(e => setErr(e.message))}
          onRemove={i => saveDiners(shown.filter((_, j) => j !== i)).catch(e => setErr(e.message))} />
        <div className="rvwhere">
          <button onClick={() => can(role, 'book') && onEdit(r)}>{room?.name || 'No room'}</button>
          <i className="sdot" />
          <button className="tb" onClick={() => can(role, 'book') && onEdit(r)}>{r.tables.length ? `Table ${tableText(r)}` : 'No table'}</button>
          <i className="sdot" />
          <button onClick={() => setPickSrv(true)}>{srv ? srv.name : 'No server assigned'}</button>
        </div>
        {end && <div className="note" style={{ textAlign: 'center' }}>Out {fmtTime(fromMin(end))}</div>}
        {((personal && (r.phone || r.email)) || r.approved_by) && <div className="note">{[personal && r.phone && <a key="p" href={`tel:${r.phone}`}>{r.phone}</a>, personal && r.email, r.approved_by && `Approved: ${r.approved_by}`].filter(Boolean).map((x, i) => <Fragment key={i}>{i ? ' · ' : ''}{x}</Fragment>)}</div>}

        {waiting && (
          <div className="arrival">
            {!r.arrival ? <>
              <button className="btn sm" onClick={() => arrive({ arrival: 'arrived', arrived: r.party_size })}>Arrived</button>
              <button className="btn sm" disabled={r.party_size < 2} onClick={() => arrive({ arrival: 'partial', arrived: half(r.party_size) })}>Partially arrived</button>
            </> : <>
              <span className="arrtag big">{r.arrival === 'partial' ? 'Partially arrived' : 'Arrived'}</span>
              {r.arrival === 'partial' && <Stepper value={r.arrived || half(r.party_size)} min={1} max={r.party_size - 1} onChange={v => arrive({ arrived: v })} />}
              <select className="in waitsel" value={r.waiting_at || ''} onChange={e => arrive({ waiting_at: e.target.value })} aria-label="Waiting at">
                <option value="">Waiting at</option>
                {areas.map(a => <option key={a} value={a}>{a}</option>)}
              </select>
              <button className="linkbtn" onClick={() => arrive({ arrival: '', arrived: 0, waiting_at: '' })}>Clear</button>
            </>}
          </div>
        )}
        {seatable && <div className="rvacts">
          <button className="btn big partial" onClick={() => setConfirm('partial')} disabled={r.party_size < 2}>Partially seat</button>
          <button className="btn big primary" onClick={() => setConfirm('seated')}>{st === 'partial' ? 'Seat the rest' : 'Seat'}</button>
        </div>}
        {(seated || st === 'partial') && <div className="rvacts">
          <button className="btn big finish" disabled={busy} onClick={finish}>Finished</button>
        </div>}
        {done && <div className="rvacts"><button className="btn big" disabled={busy} onClick={() => go(() => act.setStatus(r.id, r.kind === 'waitlist' ? 'waitlist' : 'reserved', { finished_at: null }))}>Restore reservation</button></div>}
        <div className="rvsmall">
          {can(role, 'book') && <button className="btn sm" onClick={() => onEdit(r)}>Edit</button>}
          {(seated || st === 'partial') && <button className="btn sm" disabled={busy} onClick={unseat}>Unseat</button>}
          {!done && !seated && st !== 'partial' && can(role, 'book') && <button className="btn sm danger" onClick={() => setAskCancel(true)}>Cancel</button>}
          {!done && !seated && st !== 'partial' && <button className="btn sm" disabled={busy} onClick={() => go(() => act.setStatus(r.id, 'no_show'))}>No show</button>}
        </div>
        {err && <div className="err">{err}</div>}
      </div>
      {profile && <ProfileSheet person={profile} ctx={ctx} onClose={() => setProfile(null)} onChanged={() => { ctx.reload?.(); if (lead?.id) loadFamily(lead).then(setFamily).catch(() => {}) }} />}
      {askCancel && (
        <Sheet title="Cancel this reservation?" sub={`${lastFirst(r.name)} · ${fmtTime(r.time)}`} onClose={() => setAskCancel(false)}
          footer={<><button className="btn big" style={{ flex: 1 }} onClick={() => setAskCancel(false)}>Keep it</button><button className="btn big danger" style={{ flex: 1 }} disabled={busy} onClick={() => go(() => act.setStatus(r.id, 'cancelled'))}>Cancel reservation</button></>} />
      )}
    </Sheet>
  )
}

// v10 seat confirmation: In / At / With / Party of, then OK.
function SeatConfirm({ r, mode, ctx, act, srv, onBack, onEdit, onDone, inline }) {
  const { rooms, roomStates } = ctx
  const partial = mode === 'partial'
  const [room, setRoom] = useState(r.room || '')
  const [tables, setTables] = useState(r.tables)
  const [picking, setPicking] = useState(!r.tables.length)
  const [arrived, setArrived] = useState(Math.max(1, Math.min(r.party_size - 1, (r.arrival === 'partial' && r.arrived) || half(r.party_size))))
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const roomObj = rooms.find(x => x.key === room)
  const ok = async () => {
    setBusy(true); setErr('')
    try {
      await act.saveReservation({ id: r.id, room: room || null, tables, arrival: '', waiting_at: '', status: partial ? 'partial' : 'seated', arrived: partial ? arrived : r.party_size, seated_at: r.seated_at || new Date().toISOString() })
      for (const t of tables) await act.setTable(r.service_date, r.meal, room, t, { status: null })
      onDone()
    } catch (e) { setErr(e.message); setBusy(false) }
  }
  return (
    <Sheet inline={inline} title={partial ? 'Partially seating' : 'Seating'} onClose={onBack}
      footer={<>
        {err && <span className="err" style={{ flexBasis: '100%' }}>{err}</span>}
        <button className="btn big" style={{ flex: 1 }} onClick={onBack}>Back</button>
        {can(ctx.role, 'book') && <button className="btn big outline" style={{ flex: 1 }} onClick={onEdit}>Edit</button>}
        <button className="btn big primary" style={{ flex: 2 }} disabled={busy} onClick={ok}>OK</button>
      </>}>
      <div className="stack">
        <div className="rvname" style={{ textAlign: 'center' }}>{lastFirst(r.name)}</div>
        <div className="seatwhere">
          <div className="sw-room">{roomObj?.name || 'No room assigned'}</div>
          <div className="sw-table">{tables.length ? `Table ${tables.join(' + ')}` : 'No table assigned'}</div>
          <div className="sw-srv">{srv?.name || 'No server'}</div>
          {!picking && <button className="linkbtn" onClick={() => setPicking(true)}>Change table</button>}
          {partial && <div className="row" style={{ justifyContent: 'center', marginTop: 8 }}><span className="lbl" style={{ margin: 0 }}>Arrived</span><Stepper value={arrived} min={1} max={r.party_size - 1} onChange={setArrived} /></div>}
        </div>
        {picking && (
          <div className="stack" style={{ gap: 8 }}>
            <Opts value={room} onChange={v => { setRoom(v); setTables([]) }} options={rooms.filter(x => x.tables.length && roomStates[x.key]?.open).map(x => ({ value: x.key, label: x.name }))} />
            {roomObj && <Opts multi value={tables} onChange={setTables} options={roomObj.tables.map(t => {
              const s = tableStatusFor(ctx, room, t.id, r.id, r.meal)
              return { value: t.id, label: `${t.label} · ${t.seats}${s !== 'open' ? ` (${STATUS_LABEL[s].toLowerCase()})` : ''}`, disabled: s === 'sat' || s === 'blocked' }
            })} />}
          </div>
        )}
      </div>
    </Sheet>
  )
}

const tableStatusFor = (ctx, room, table, excludeId, meal) => tableStatus(room, table, { ...ctx, reservations: ctx.reservations.filter(x => x.id !== excludeId), roomOpen: true, meal }).status

// Closed table (v10) and dirty table.
export function TableStateSheet({ room, table, s, roomOpen, roomReason, ctx, act, onClose }) {
  const { date, meal } = ctx
  const [busy, setBusy] = useState(false)
  const go = async patch => { setBusy(true); await act.setTable(date, meal, room.key, table.id, patch); onClose() }
  if (s.status === 'dirty') return (
    <Sheet title={`Table ${table.label}`} sub={room.name} onClose={onClose}
      footer={<><button className="btn big" style={{ flex: 1 }} onClick={onClose}>Dismiss</button><button className="btn big primary" style={{ flex: 2 }} disabled={busy} onClick={() => go({ status: null })}>Flipped, open it</button></>}>
      <div className="big-modal"><h1 style={{ color: 'var(--ink)', fontSize: 22 }}>Needs flipping</h1></div>
    </Sheet>
  )
  return (
    <Sheet title="Table unavailable" sub={`Table ${table.label} · ${room.name}`} onClose={onClose}
      footer={<><button className="btn big" style={{ flex: 1 }} onClick={onClose}>Dismiss</button>{roomOpen && <button className="btn big primary" style={{ flex: 2 }} disabled={busy} onClick={() => go({ status: null })}>Reopen table</button>}</>}>
      <div className="big-modal"><h1 style={{ color: 'var(--ink)', fontSize: 22 }}>This table is currently closed</h1>{!roomOpen && <p className="note">{roomReason}</p>}</div>
    </Sheet>
  )
}

export const NOTE_TYPES = {
  info: { label: 'Info' },
  closure: { label: 'Closure' },
  event: { label: 'Private event' },
  warning: { label: 'Notice' },
}

export function DayNotesBanner({ notes, onManage }) {
  if (!notes.length) return null
  return (
    <div className="daynotes">
      {notes.map(n => (
        <button key={n.id} className={`dnote nt-${n.type || 'info'}`} onClick={onManage}>
          <div style={{ flex: 1, minWidth: 0 }}><b>{n.title}</b>{n.body && <div className="dbody">{n.body}</div>}</div>
          <span className="dtag">{NOTE_TYPES[n.type || 'info'].label}</span>
        </button>
      ))}
    </div>
  )
}

// v10 day notes panel: PIN first (managers skip it), then notes with types.
export function NotesSheet({ date, notes, act, role, settings, onClose }) {
  const [unlocked, setUnlocked] = useState(can(role, 'override'))
  const [adding, setAdding] = useState(false)
  const [nf, setNf] = useState({ title: '', body: '', type: 'info' })
  const [err, setErr] = useState('')
  if (!unlocked) return <PinSheet settings={settings} title="Day notes" reason="Enter PIN to manage day notes" onClose={onClose} onOk={() => setUnlocked(true)} />
  const save = async () => {
    if (!nf.title.trim()) return
    try { await act.saveNote({ service_date: date, title: nf.title.trim(), body: nf.body.trim(), type: nf.type }); setNf({ title: '', body: '', type: 'info' }); setAdding(false) } catch (e) { setErr(e.message) }
  }
  return (
    <Sheet title="Day notes" sub={fmtDate(date, { weekday: 'long', month: 'long', day: 'numeric' })} onClose={onClose}>
      <div className="stack">
        {!notes.length && !adding && <div className="empty" style={{ textAlign: 'center' }}>No notes for this day</div>}
        {notes.map(n => (
          <div key={n.id} className={`dnote nt-${n.type || 'info'}`}>
            <div style={{ flex: 1 }}><b>{n.title}</b>{n.body && <div className="dbody">{n.body}</div>}</div>
            <button className="x" aria-label={`Remove ${n.title}`} onClick={() => act.deleteNote(n.id)}>×</button>
          </div>
        ))}
        {adding ? (
          <div className="panel stack" style={{ margin: 0 }}>
            <Field label="Type"><Opts value={nf.type} onChange={v => setNf({ ...nf, type: v })} options={Object.entries(NOTE_TYPES).map(([k, v]) => ({ value: k, label: v.label }))} /></Field>
            <Field label="Title"><input className="in" autoFocus value={nf.title} onChange={e => setNf({ ...nf, title: e.target.value })} /></Field>
            <Field label="Details"><textarea className="in" rows={2} value={nf.body} onChange={e => setNf({ ...nf, body: e.target.value })} /></Field>
            {err && <div className="err">{err}</div>}
            <div className="row nowrap"><button className="btn big" style={{ flex: 1 }} onClick={() => setAdding(false)}>Cancel</button><button className="btn big primary" style={{ flex: 2 }} disabled={!nf.title.trim()} onClick={save}>Save note</button></div>
          </div>
        ) : <button className="addnote" onClick={() => setAdding(true)}>+ Add note</button>}
      </div>
    </Sheet>
  )
}

// Guest book entry. Managers edit; persistent details live here and show on every visit.
// Edit a profile. Anything imported from Clubessential is shown, not edited.
export function PersonSheet({ person, ctx, onClose, onSaved }) {
  const imported = !!person.member_number && ['member', 'former'].includes(person.status)
  const [p, setP] = useState({ status: 'guest', preferred_name: '', alt_phone: '', prefer_alt_phone: false, ...person })
  const [diet, setDiet] = useState(dietOf(person))
  const [more, setMore] = useState(false)
  const [err, setErr] = useState('')
  const set = patch => setP(x => ({ ...x, ...patch }))
  const save = async () => {
    const own = {
      preferred_name: (p.preferred_name || '').trim(), alt_phone: (p.alt_phone || '').trim(), prefer_alt_phone: !!p.prefer_alt_phone && !!(p.alt_phone || '').trim(),
      anniversary: p.anniversary || null, preferences: p.preferences || '', notes: p.notes || '', alert: p.alert || '', ...dietRow(diet),
    }
    const row = imported ? own : { ...own, first_name: (p.first_name || '').trim(), last_name: (p.last_name || '').trim(), phone: p.phone || null, email: p.email || null, birthday: p.birthday || null }
    try {
      const saved = person.id ? await must(res.from('people').update(row).eq('id', person.id).select()) : await must(res.from('people').insert({ ...row, status: p.status }).select())
      onSaved?.(saved[0]); onClose()
    } catch (e) { setErr(e.message) }
  }
  const locked = imported ? [
    ['Name', `${person.first_name} ${person.last_name}`], ['Member #', person.member_number], ['Type', person.membership_type],
    ['Birthday', person.birthday && fmtDate(person.birthday, { month: 'short', day: 'numeric', year: 'numeric' })], ['Phone', person.phone], ['Email', person.email],
  ].filter(r => r[1]) : []
  return (
    <Sheet title={person.id ? fullName(person) : 'New guest'} onClose={onClose} footer={<>{err && <span className="err" style={{ marginRight: 'auto' }}>{err}</span>}<button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={save}>Save</button></>}>
      <div className="stack">
        {imported
          ? <dl className="kv locked">{locked.map(([k, v]) => <Fragment key={k}><dt>{k}</dt><dd>{v}</dd></Fragment>)}</dl>
          : <div className="grid2">
              <Field label="First name"><input className="in" value={p.first_name || ''} onChange={e => set({ first_name: e.target.value })} /></Field>
              <Field label="Last name"><input className="in" value={p.last_name || ''} onChange={e => set({ last_name: e.target.value })} /></Field>
            </div>}
        <Field label="Preferred name"><input className="in" value={p.preferred_name || ''} onChange={e => set({ preferred_name: e.target.value })} /></Field>
        <Field label="Dietary"><DietPicker value={diet} onChange={setDiet} list={ctx?.settings?.dietaryList} /></Field>
        <Field label="Preferences"><textarea className="in" rows={2} value={p.preferences || ''} onChange={e => set({ preferences: e.target.value })} /></Field>
        {!more && <button className="linkbtn" style={{ alignSelf: 'flex-start' }} onClick={() => setMore(true)}>More details</button>}
        {more && <>
          <div className="grid2">
            <Field label={imported ? 'Cell phone' : 'Phone'}><input className="in" value={(imported ? p.alt_phone : p.phone) || ''} onChange={e => set(imported ? { alt_phone: e.target.value } : { phone: e.target.value })} /></Field>
            {imported
              ? <div className="toggle" style={{ alignSelf: 'end' }}><span>Preferred contact</span><Switch on={!!p.prefer_alt_phone} label="Cell is the preferred contact" onChange={v => set({ prefer_alt_phone: v })} /></div>
              : <Field label="Email"><input className="in" value={p.email || ''} onChange={e => set({ email: e.target.value })} /></Field>}
          </div>
          <div className="grid2">
            {!imported && <Field label="Birthday"><input className="in" type="date" value={p.birthday || ''} onChange={e => set({ birthday: e.target.value })} /></Field>}
            <Field label="Anniversary"><input className="in" type="date" value={p.anniversary || ''} onChange={e => set({ anniversary: e.target.value })} /></Field>
          </div>
          <Field label="Notes"><textarea className="in" rows={2} value={p.notes || ''} onChange={e => set({ notes: e.target.value })} /></Field>
          <Field label="Alert"><input className="in" value={p.alert || ''} onChange={e => set({ alert: e.target.value })} /></Field>
        </>}
      </div>
    </Sheet>
  )
}


// List quick actions: small choosers in place of the full sheet.
export function ArriveChooser({ r, ctx, act, onClose }) {
  const areas = ctx.settings.waitingAreas?.length ? ctx.settings.waitingAreas : WAITING_AREAS
  const [step, setStep] = useState('pick')
  const [count, setCount] = useState(half(r.party_size))
  const [got, setGot] = useState(null)
  const [err, setErr] = useState('')
  const save = where => act.saveReservation({ id: r.id, ...got, waiting_at: where }).then(onClose).catch(e => setErr(e.message))
  const sub = `${lastFirst(r.name)} · ${r.party_size} guests`
  return (
    <Sheet title={step === 'where' ? 'Waiting at' : 'Arrived'} sub={sub} onClose={onClose}
      footer={<>
        {err && <span className="err" style={{ flexBasis: '100%' }}>{err}</span>}
        <button className="btn big" style={{ flex: 1 }} onClick={() => (step === 'pick' ? onClose() : setStep(step === 'where' && got.arrival === 'partial' ? 'count' : 'pick'))}>{step === 'pick' ? 'Cancel' : 'Back'}</button>
        {step === 'count' && <button className="btn big primary" style={{ flex: 2 }} onClick={() => { setGot({ arrival: 'partial', arrived: count }); setStep('where') }}>Done</button>}
        {step === 'where' && <button className="btn big" style={{ flex: 1 }} onClick={() => save('')}>Skip</button>}
      </>}>
      {step === 'pick' && <div className="choose2">
        <button className="btn big primary" onClick={() => { setGot({ arrival: 'arrived', arrived: r.party_size }); setStep('where') }}>Whole party</button>
        <button className="btn big" disabled={r.party_size < 2} onClick={() => setStep('count')}>Part of party</button>
      </div>}
      {step === 'count' && <div className="choosecount"><Stepper value={count} min={1} max={r.party_size - 1} onChange={setCount} /><span>of {r.party_size}</span></div>}
      {step === 'where' && <div className="choosegrid">{areas.map(a => <button key={a} className="btn big" onClick={() => save(a)}>{a}</button>)}</div>}
    </Sheet>
  )
}

export function SeatChooser({ r, ctx, act, onClose, onFull }) {
  const [some, setSome] = useState(false)
  const [count, setCount] = useState(Math.max(1, Math.min(r.party_size - 1, (r.arrival === 'partial' && r.arrived) || half(r.party_size))))
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const room = ctx.rooms.find(x => x.key === r.room)
  const srv = ctx.serverOf(r)
  const seat = async partial => {
    setBusy(true); setErr('')
    try {
      await act.saveReservation({ id: r.id, arrival: '', waiting_at: '', status: partial ? 'partial' : 'seated', arrived: partial ? count : r.party_size, seated_at: r.seated_at || new Date().toISOString() })
      for (const t of tableRefs(r)) if (t.room) await act.setTable(r.service_date, r.meal, t.room, t.id, { status: null })
      onClose()
    } catch (e) { setErr(e.message); setBusy(false) }
  }
  return (
    <Sheet title={lastFirst(r.name)} sub={`${r.party_size} guests · ${fmtTime(r.time)}`} onClose={onClose}
      footer={<>
        {err && <span className="err" style={{ flexBasis: '100%' }}>{err}</span>}
        <button className="btn big" style={{ flex: 1 }} onClick={() => (some ? setSome(false) : onClose())}>{some ? 'Back' : 'Cancel'}</button>
        {some && <button className="btn big primary" style={{ flex: 2 }} disabled={busy} onClick={() => seat(true)}>Done</button>}
      </>}>
      <div className="seatwhere">
        <div className="sw-table">{r.tables.length ? `Table ${tableText(r)}` : 'No table assigned'}</div>
        <div className="sw-room">{room?.name || 'No room assigned'}{srv ? ` · ${srv.name}` : ''}</div>
        <button className="linkbtn" onClick={onFull}>{r.tables.length ? 'Change table' : 'Pick a table'}</button>
      </div>
      {!some
        ? <div className="choose2 seatpair">
            <button className="btn big primary" disabled={busy} onClick={() => seat(false)}>Seat</button>
            <button className="btn partialbtn" disabled={r.party_size < 2} onClick={() => setSome(true)}>Partial seat</button>
          </div>
        : <div className="choosecount"><Stepper value={count} min={1} max={r.party_size - 1} onChange={setCount} /><span>of {r.party_size}</span></div>}
    </Sheet>
  )
}
