import { Fragment, useState } from 'react'
import { Sheet, Field, Stepper, Opts, Switch } from './ui.jsx'
import { fmtTime, fmtDate, dayFlag, fromMin } from './lib/time.js'
import { STATUS_LABEL, FLAGS, can, tableStatus } from './lib/service.js'
import { fullName, expectedEnd } from './lib/rules.js'
import { partyPeople, partyTags } from './Host.jsx'
import { res, must } from './lib/supabase.js'

const seen = new Set()

export function ReservationSheet({ r, ctx, act, onClose, onEdit }) {
  const { date, rooms, diners, people, settings, role, serverOf } = ctx
  const ppl = partyPeople(r, diners, people)
  const todays = ppl.flatMap(p => [dayFlag(p.birthday, date) === 'today' && `${p.first_name}'s birthday`, dayFlag(p.anniversary, date) === 'today' && `${fullName(p)}'s anniversary`]).filter(Boolean)
  const [celebrate, setCelebrate] = useState(() => todays.length > 0 && !seen.has(r.id))
  const [mode, setMode] = useState(null)
  const [arrived, setArrived] = useState(Math.max(1, r.arrived || Math.ceil(r.party_size / 2)))
  const [seatRoom, setSeatRoom] = useState(r.room || '')
  const [seatTables, setSeatTables] = useState(r.tables)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const names = diners.filter(d => d.reservation_id === r.id)
  const room = rooms.find(x => x.key === r.room)
  const srv = serverOf(r)
  const tags = partyTags(r, ppl, date)
  const end = expectedEnd(r, settings)

  const go = async fn => { setBusy(true); setErr(''); try { await fn(); onClose() } catch (e) { setErr(e.message); setBusy(false) } }
  const seat = (partial) => go(async () => {
    const room = seatRoom, tables = seatTables
    if (!room || !tables.length) throw new Error('Pick a room and table.')
    await act.saveReservation({ id: r.id, room, tables, status: partial ? 'partial' : 'seated', arrived: partial ? arrived : r.party_size, seated_at: r.seated_at || new Date().toISOString() })
    for (const t of tables) await act.setTable(r.service_date, r.meal, room, t, { status: null, flags: { bread: true } })
  })
  const finish = () => go(async () => {
    await act.setStatus(r.id, 'finished', { finished_at: new Date().toISOString() })
    if (r.room) for (const t of r.tables) await act.setTable(r.service_date, r.meal, r.room, t, { status: 'dirty', flags: { bread: false, wine: false, touch: false } })
  })

  if (celebrate) return (
    <Sheet title="Celebration today" onClose={() => { seen.add(r.id); setCelebrate(false) }}
      footer={<button className="btn primary" onClick={() => { seen.add(r.id); setCelebrate(false) }}>Got it</button>}>
      <div className="big-modal">
        {todays.map(t => <h1 key={t}>{t}</h1>)}
        <p className="note">{r.name} · {r.party_size} guests · {fmtTime(r.time)}</p>
      </div>
    </Sheet>
  )

  const seatable = ['reserved', 'waitlist', 'partial'].includes(r.status)
  const seatRoomObj = rooms.find(x => x.key === seatRoom)
  return (
    <Sheet title={r.name || 'Guest'} sub={`${fmtDate(r.service_date)} · ${fmtTime(r.time)} · ${r.party_size} guests`} onClose={onClose}
      footer={<>
        {err && <span className="err" style={{ marginRight: 'auto' }}>{err}</span>}
        {can(role, 'book') && ['reserved', 'waitlist'].includes(r.status) && <button className="btn" onClick={() => onEdit(r)}>Edit</button>}
        {r.status === 'reserved' && can(role, 'book') && <button className="btn danger" disabled={busy} onClick={() => go(() => act.setStatus(r.id, 'cancelled'))}>Cancel booking</button>}
        {r.status === 'reserved' && <button className="btn" disabled={busy} onClick={() => go(() => act.setStatus(r.id, 'no_show'))}>No show</button>}
        {['cancelled', 'no_show', 'finished'].includes(r.status) && can(role, 'book') && <button className="btn" disabled={busy} onClick={() => go(() => act.setStatus(r.id, r.kind === 'waitlist' ? 'waitlist' : 'reserved', { finished_at: null }))}>Restore</button>}
        {(r.status === 'seated' || r.status === 'partial') && <button className="btn primary" disabled={busy} onClick={finish}>Finished</button>}
        {seatable && mode !== 'seat' && <button className="btn primary" onClick={() => setMode('seat')}>{r.status === 'partial' ? 'Seat the rest' : 'Seat'}</button>}
      </>}>
      <div className="stack">
        <div className="row"><span className={`chip st-${r.status}`}>{STATUS_LABEL[r.status]}</span>{r.kind !== 'reservation' && <span className="chip">{r.kind === 'walkin' ? 'Walk-in' : 'Waitlist'}</span>}{tags.map((t, i) => <span key={i} className={`chip ${t.cls}`}>{t.text}</span>)}</div>
        <dl className="kv">
          <dt>Diners</dt><dd>{(names.length ? names.map(d => d.name) : [r.name]).map((n, i) => <div key={i} style={{ fontFamily: 'var(--serif)', fontWeight: 600 }}>{n}</div>)}</dd>
          <dt>Table</dt><dd>{r.tables.length ? `${r.tables.join(' + ')} · ${room?.name}` : room ? room.name : 'Not assigned'}</dd>
          {r.status === 'partial' && <><dt>Arrived</dt><dd>{r.arrived} of {r.party_size}</dd></>}
          {srv && <><dt>Server</dt><dd>{srv.name}</dd></>}
          {end && <><dt>Expected out</dt><dd>{fmtTime(fromMin(end))}</dd></>}
          {r.phone && <><dt>Phone</dt><dd><a href={`tel:${r.phone}`}>{r.phone}</a></dd></>}
          {r.email && <><dt>Email</dt><dd>{r.email}</dd></>}
          {r.notes && <><dt>Notes</dt><dd>{r.notes}</dd></>}
          {r.approved_by && <><dt>Approved</dt><dd>{r.approved_by}</dd></>}
        </dl>
        {ppl.map(p => <PersonCard key={p.id} p={p} />)}
        {mode === 'seat' && (
          <div className="panel" style={{ margin: 0 }}>
            <div className="stack">
              <Field label="Room"><Opts value={seatRoom} onChange={v => { setSeatRoom(v); setSeatTables([]) }} options={rooms.filter(x => x.tables.length && ctx.roomStates[x.key]?.open).map(x => ({ value: x.key, label: x.name }))} /></Field>
              {seatRoomObj && <Field label="Table"><Opts multi value={seatTables} onChange={setSeatTables} options={seatRoomObj.tables.map(t => {
                const s = tableStatus(seatRoom, t.id, { ...ctx, reservations: ctx.reservations.filter(x => x.id !== r.id), roomOpen: true, meal: r.meal })
                return { value: t.id, label: `${t.label} · ${t.seats}${s.status !== 'open' ? ` (${s.status})` : ''}`, disabled: s.status === 'sat' || s.status === 'blocked' }
              })} /></Field>}
              <div className="row">
                <button className="btn primary" disabled={busy} onClick={() => seat(false)}>Seat all {r.party_size}</button>
                {r.status !== 'partial' && r.party_size > 1 && <><span className="note" style={{ marginLeft: 8 }}>or seat</span><Stepper value={arrived} min={1} max={r.party_size - 1} onChange={setArrived} /><button className="btn" disabled={busy} onClick={() => seat(true)}>Partially seat</button></>}
              </div>
            </div>
          </div>
        )}
      </div>
    </Sheet>
  )
}

function PersonCard({ p }) {
  const bits = [
    p.allergens?.length && ['Allergens', p.allergens.join(', '), true],
    p.alert && ['Alert', p.alert, true],
    p.preferences && ['Preferences', p.preferences],
    p.notes && ['Notes', p.notes],
    p.prefer_tables?.length && ['Likes', p.prefer_tables.map(t => t.split(':')[1]).join(', ')],
    p.avoid_tables?.length && ['Avoids', p.avoid_tables.map(t => t.split(':')[1]).join(', ')],
  ].filter(Boolean)
  if (!bits.length) return null
  return (
    <div className="panel" style={{ margin: 0 }}>
      <div style={{ fontFamily: 'var(--serif)', fontWeight: 600, marginBottom: 6 }}>{fullName(p)}</div>
      <dl className="kv">{bits.map(([k, v, red]) => <Fragment key={k}><dt>{k}</dt><dd style={red ? { color: 'var(--red)', fontWeight: 600 } : undefined}>{v}</dd></Fragment>)}</dl>
    </div>
  )
}

export function TableSheet({ room, table, s, ctx, act, onClose, onOpenRes, onWalkin }) {
  const { date, meal, role } = ctx
  const [busy, setBusy] = useState(false)
  const flags = s.ts?.flags || {}
  const go = async fn => { setBusy(true); try { await fn() } finally { setBusy(false) } }
  const setFlag = (k, v) => go(() => act.setTable(date, meal, room.key, table.id, { flags: { [k]: v } }))
  return (
    <Sheet title={`Table ${table.label}`} sub={`${room.name} · ${table.seats} seats · ${s.status[0].toUpperCase() + s.status.slice(1)}`} onClose={onClose}
      footer={<>
        {s.status === 'open' && <button className="btn primary" onClick={() => onWalkin(room, table)}>Seat walk-in</button>}
        {s.status === 'sat' && <button className="btn primary" disabled={busy} onClick={() => go(async () => {
          await act.setStatus(s.res.id, 'finished', { finished_at: new Date().toISOString() })
          for (const t of s.res.tables) await act.setTable(date, meal, room.key, t, { status: 'dirty', flags: { bread: false, wine: false, touch: false } })
          onClose()
        })}>Finished</button>}
        {s.status === 'dirty' && <button className="btn primary" disabled={busy} onClick={() => go(async () => { await act.setTable(date, meal, room.key, table.id, { status: null }); onClose() })}>Flipped, open it</button>}
        {(s.status === 'open' || s.status === 'reserved') && <button className="btn" disabled={busy} onClick={() => go(() => act.setTable(date, meal, room.key, table.id, { status: 'dirty' }))}>Mark dirty</button>}
        {can(role, 'override') && s.status !== 'sat' && <button className="btn" disabled={busy} onClick={() => go(() => act.setTable(date, meal, room.key, table.id, { status: s.ts?.status === 'blocked' ? null : 'blocked' }))}>{s.ts?.status === 'blocked' ? 'Unblock' : 'Block'}</button>}
      </>}>
      <div className="stack">
        {s.res && (
          <button className={`pill st-${s.res.status}`} onClick={() => onOpenRes(s.res)} style={{ margin: 0 }}>
            <div className="l">
              <div className="tm">{fmtTime(s.res.time)} · {s.res.party_size} guests</div>
              <div className="nm">{s.res.name}</div>
            </div>
          </button>
        )}
        {s.upcoming?.length > 1 && <div className="note">Later: {s.upcoming.filter(x => x !== s.res).map(x => `${fmtTime(x.time)} ${x.name}`).join(', ')}</div>}
        {s.status === 'sat' && (
          <div>
            {Object.entries(FLAGS).map(([k, f]) => (
              <div className="toggle" key={k}><span>{f.label}</span><Switch on={!!flags[k]} label={f.label} onChange={v => setFlag(k, v)} /></div>
            ))}
          </div>
        )}
      </div>
    </Sheet>
  )
}

export function NotesSheet({ date, notes, act, role, onClose }) {
  const [draft, setDraft] = useState({ title: '', body: '' })
  const [err, setErr] = useState('')
  const add = async () => {
    if (!draft.title.trim() && !draft.body.trim()) return
    try { await act.saveNote({ service_date: date, ...draft }); setDraft({ title: '', body: '' }) } catch (e) { setErr(e.message) }
  }
  return (
    <Sheet title="Day notes" sub={fmtDate(date)} onClose={onClose}>
      <div className="stack">
        {notes.map(n => (
          <div className="panel" key={n.id} style={{ margin: 0 }}>
            <div className="row"><b>{n.title}</b>{can(role, 'book') && <button className="btn sm danger" style={{ marginLeft: 'auto' }} onClick={() => act.deleteNote(n.id)}>Remove</button>}</div>
            {n.body && <div style={{ whiteSpace: 'pre-wrap', marginTop: 4 }}>{n.body}</div>}
          </div>
        ))}
        {can(role, 'book') && (
          <div className="stack" style={{ gap: 8 }}>
            <input className="in" placeholder="Title" aria-label="Title" value={draft.title} onChange={e => setDraft({ ...draft, title: e.target.value })} />
            <textarea className="in" placeholder="Details" aria-label="Details" value={draft.body} onChange={e => setDraft({ ...draft, body: e.target.value })} />
            <div className="row end">{err && <span className="err">{err}</span>}<button className="btn primary" onClick={add}>Add note</button></div>
          </div>
        )}
      </div>
    </Sheet>
  )
}

// Guest book entry. Managers edit; persistent details live here and show on every visit.
export function PersonSheet({ person, rooms, onClose, onSaved }) {
  const [p, setP] = useState({ allergens: [], prefer_tables: [], avoid_tables: [], status: 'guest', ...person })
  const [allergenText, setAllergenText] = useState((person.allergens || []).join(', '))
  const [err, setErr] = useState('')
  const set = patch => setP(x => ({ ...x, ...patch }))
  const tableOpts = rooms.flatMap(r => r.tables.map(t => ({ value: `${r.key}:${t.id}`, label: `${r.name} ${t.label}` })))
  const save = async () => {
    const row = { ...p, allergens: allergenText.split(',').map(s => s.trim()).filter(Boolean), birthday: p.birthday || null, anniversary: p.anniversary || null, member_number: p.member_number || null }
    delete row.created_at; delete row.updated_at
    try {
      const saved = row.id ? await must(res.from('people').update(row).eq('id', row.id).select()) : await must(res.from('people').insert(row).select())
      onSaved?.(saved[0]); onClose()
    } catch (e) { setErr(e.message) }
  }
  return (
    <Sheet title={person.id ? fullName(person) : 'New guest'} onClose={onClose} wide footer={<>{err && <span className="err" style={{ marginRight: 'auto' }}>{err}</span>}<button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={save}>Save</button></>}>
      <div className="stack">
        <div className="grid3">
          <Field label="First name"><input className="in" value={p.first_name || ''} onChange={e => set({ first_name: e.target.value })} /></Field>
          <Field label="Last name"><input className="in" value={p.last_name || ''} onChange={e => set({ last_name: e.target.value })} /></Field>
          <Field label="Member #"><input className="in" value={p.member_number || ''} onChange={e => set({ member_number: e.target.value })} /></Field>
        </div>
        <Field label="Status"><Opts value={p.status} onChange={v => set({ status: v })} options={[{ value: 'member', label: 'Member' }, { value: 'former', label: 'Former member' }, { value: 'guest', label: 'Guest' }, { value: 'reciprocal', label: 'Reciprocal' }, { value: 'unaffiliated', label: 'No account' }]} /></Field>
        <div className="grid2">
          <Field label="Phone"><input className="in" value={p.phone || ''} onChange={e => set({ phone: e.target.value })} /></Field>
          <Field label="Email"><input className="in" value={p.email || ''} onChange={e => set({ email: e.target.value })} /></Field>
        </div>
        <Field label="Allergens, comma separated"><input className="in" value={allergenText} onChange={e => setAllergenText(e.target.value)} /></Field>
        <div className="grid2">
          <Field label="Birthday"><input className="in" type="date" value={p.birthday || ''} onChange={e => set({ birthday: e.target.value })} /></Field>
          <Field label="Anniversary"><input className="in" type="date" value={p.anniversary || ''} onChange={e => set({ anniversary: e.target.value })} /></Field>
        </div>
        <Field label="Preferences"><textarea className="in" value={p.preferences || ''} onChange={e => set({ preferences: e.target.value })} /></Field>
        <Field label="Notes"><textarea className="in" value={p.notes || ''} onChange={e => set({ notes: e.target.value })} /></Field>
        <Field label="Alert"><input className="in" value={p.alert || ''} onChange={e => set({ alert: e.target.value })} /></Field>
        <Field label="Likes these tables"><Opts multi value={p.prefer_tables} onChange={v => set({ prefer_tables: v })} options={tableOpts} /></Field>
        <Field label="Avoid these tables"><Opts multi value={p.avoid_tables} onChange={v => set({ avoid_tables: v })} options={tableOpts} /></Field>
      </div>
    </Sheet>
  )
}

