import { useMemo, useState } from 'react'
import { Sheet, Field, MultiPick } from '../ui.jsx'
import { saveEvent, deleteEvent, sheetsFor } from '../lib/club.js'
import { DeleteLinked } from './CalMenus.jsx'
import { TimeField } from '../Wheel.jsx'
import { useUnsaved, registerResolver, dropLeft } from '../lib/unsaved.js'
import { fromMin, toMin } from '../lib/time.js'

const check = f => {
  if (!f.title.trim()) return 'Add an event name.'
  if (!!f.start_time !== !!f.end_time) return 'Add both times, or neither for all day.'
  if (f.start_time && f.end_time <= f.start_time) return 'The end time comes after the start.'
  return ''
}
registerResolver('event-form', {
  save: async e => { const m = check(e.data); if (m) throw new Error(`${e.data.title || 'Event'}: ${m}`); await saveEvent({ ...e.data, title: e.data.title.trim() }) },
  discard: () => {},
})

// Create or edit a club calendar event. Basics up front, contact details one tap away.
export function EventSheet({ event, rooms, date, floorName, onClose, onSaved, onDeleted }) {
  const editing = !!event?.id
  const [f, setF] = useState(() => ({
    title: '', start_date: date, end_date: date, start_time: '', end_time: '', rooms: [], host: '', contact: '', phone: '', email: '', sponsor: '', guest_count: '', notes: '',
    ...(event || {}),
    start_time: (event?.start_time || '').slice(0, 5), end_time: (event?.end_time || '').slice(0, 5),
  }))
  const [start] = useState(() => JSON.stringify(f))
  const dirty = useMemo(() => JSON.stringify(f) !== start, [f, start])
  const formId = 'event-' + (event?.id || 'new')
  useUnsaved(formId, {
    dirty: () => dirty,
    save: () => save(true),
    stash: () => ({ id: formId, kind: 'event-form', label: `Event: ${f.title.trim() || 'new event'}`, data: f }),
  })
  const [more, setMore] = useState(editing && !!(event.contact || event.phone || event.email || event.sponsor || event.host))
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [ask, setAsk] = useState(null) // { sheets } once Delete is tapped
  const set = (k, v) => setF(x => {
    const n = { ...x, [k]: v }
    if (k === 'start_date' && n.end_date < v) n.end_date = v
    return n
  })
  const save = async strict => {
    const m = check(f)
    if (m) { setErr(m); if (strict) throw new Error(m); return }
    setBusy(true); setErr('')
    try { const saved = await saveEvent({ ...f, title: f.title.trim() }); dropLeft([formId]); onSaved(saved) } catch (e) { setErr(e.message); setBusy(false); if (strict) throw e }
  }
  const del = async () => {
    setBusy(true)
    try { await deleteEvent(event.id); onDeleted?.() } catch (e) { setErr(e.message); setBusy(false) }
  }
  const askDelete = async () => {
    const sheets = await sheetsFor(event.id).catch(() => [])
    setAsk({ sheets: sheets.length })
  }
  const fpName = event?.floor_id ? floorName || 'its floor plan' : ''
  if (ask && (ask.sheets || fpName)) return (
    <DeleteLinked ev={event} floorName={fpName} hasSheet={!!ask.sheets} onClose={() => setAsk(null)}
      onDelete={async () => { await deleteEvent(event.id); onDeleted?.() }} />
  )
  if (ask) return (
    <Sheet title={`Delete ${f.title || 'this event'}?`} onClose={() => setAsk(null)}
      footer={<><button className="btn" onClick={() => setAsk(null)}>Cancel</button><button className="btn danger" disabled={busy} onClick={del}>Delete</button></>} />
  )
  return (
    <Sheet title={editing ? 'Edit event' : 'New event'} onClose={onClose} dirty={dirty} onSave={() => save()}
      footer={<>
        {editing && onDeleted && <button className="btn danger" style={{ marginRight: 'auto' }} onClick={askDelete}>Delete</button>}
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn primary" disabled={busy} onClick={() => save()}>{editing ? 'Save' : 'Create'}</button>
      </>}>
      <div className="stack">
        <Field label="Event"><input className="in" value={f.title} onChange={e => set('title', e.target.value)} autoFocus={!editing} /></Field>
        <div className="two">
          <Field label="Starts"><input className="in" type="date" value={f.start_date} onChange={e => e.target.value && set('start_date', e.target.value)} /></Field>
          <Field label="Ends"><input className="in" type="date" value={f.end_date} min={f.start_date} onChange={e => e.target.value && set('end_date', e.target.value)} /></Field>
        </div>
        <div className="timepair">
          <Field label="Start time"><TimeField label="Start time" value={f.start_time} onChange={v => set('start_time', v)} fallback="11:00" /></Field>
          <Field label="End time"><TimeField label="End time" value={f.end_time} onChange={v => set('end_time', v)} fallback={f.start_time ? fromMin(Math.min(toMin(f.start_time) + 180, 1425)) : '14:00'} /></Field>
        </div>
        <Field label="Rooms"><MultiPick label="Rooms" value={f.rooms} options={rooms.map(r => ({ value: r.key, label: r.name }))} onChange={v => set('rooms', v)} none="No rooms" /></Field>
        <Field label="Guest count"><input className="in" value={f.guest_count} onChange={e => set('guest_count', e.target.value)} /></Field>
        {more ? <>
          <div className="two">
            <Field label="Host"><input className="in" value={f.host} onChange={e => set('host', e.target.value)} /></Field>
            <Field label="Contact"><input className="in" value={f.contact} onChange={e => set('contact', e.target.value)} /></Field>
          </div>
          <div className="two">
            <Field label="Phone"><input className="in" value={f.phone} onChange={e => set('phone', e.target.value)} /></Field>
            <Field label="Email"><input className="in" value={f.email} onChange={e => set('email', e.target.value)} /></Field>
          </div>
          <Field label="Member sponsor"><input className="in" value={f.sponsor} onChange={e => set('sponsor', e.target.value)} /></Field>
        </> : <button type="button" className="linkbtn" style={{ alignSelf: 'flex-start' }} onClick={() => setMore(true)}>Host and contact</button>}
        {err && <div className="formerr">{err}</div>}
      </div>
    </Sheet>
  )
}
