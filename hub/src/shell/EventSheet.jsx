import { useState } from 'react'
import { Sheet, Field, MultiPick } from '../ui.jsx'
import { saveEvent, deleteEvent } from '../lib/club.js'

// Create or edit a club calendar event. Basics up front, contact details one tap away.
export function EventSheet({ event, rooms, date, onClose, onSaved, onDeleted }) {
  const editing = !!event?.id
  const [f, setF] = useState(() => ({
    title: '', start_date: date, end_date: date, start_time: '', end_time: '', rooms: [], host: '', contact: '', phone: '', email: '', sponsor: '', guest_count: '', notes: '',
    ...(event || {}),
    start_time: (event?.start_time || '').slice(0, 5), end_time: (event?.end_time || '').slice(0, 5),
  }))
  const [more, setMore] = useState(editing && !!(event.contact || event.phone || event.email || event.sponsor || event.host))
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [ask, setAsk] = useState(false)
  const set = (k, v) => setF(x => {
    const n = { ...x, [k]: v }
    if (k === 'start_date' && n.end_date < v) n.end_date = v
    return n
  })
  const save = async () => {
    if (!f.title.trim()) return setErr('Add an event name.')
    if (!!f.start_time !== !!f.end_time) return setErr('Add both times, or neither for all day.')
    if (f.start_time && f.end_time <= f.start_time) return setErr('The end time comes after the start.')
    setBusy(true); setErr('')
    try { onSaved(await saveEvent({ ...f, title: f.title.trim() })) } catch (e) { setErr(e.message); setBusy(false) }
  }
  const del = async () => {
    setBusy(true)
    try { await deleteEvent(event.id); onDeleted?.() } catch (e) { setErr(e.message); setBusy(false) }
  }
  if (ask) return (
    <Sheet title={`Delete ${f.title || 'this event'}?`} onClose={() => setAsk(false)}
      footer={<><button className="btn" onClick={() => setAsk(false)}>Cancel</button><button className="btn danger" disabled={busy} onClick={del}>Delete</button></>}>
      <p style={{ margin: 0 }}>Its function sheets go with it. Floor plans stay in T's Tables.</p>
    </Sheet>
  )
  return (
    <Sheet title={editing ? 'Edit event' : 'New event'} onClose={onClose}
      footer={<>
        {editing && onDeleted && <button className="btn danger" style={{ marginRight: 'auto' }} onClick={() => setAsk(true)}>Delete</button>}
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn primary" disabled={busy} onClick={save}>{editing ? 'Save' : 'Create'}</button>
      </>}>
      <div className="stack">
        <Field label="Event"><input className="in" value={f.title} onChange={e => set('title', e.target.value)} autoFocus={!editing} /></Field>
        <div className="two">
          <Field label="Starts"><input className="in" type="date" value={f.start_date} onChange={e => e.target.value && set('start_date', e.target.value)} /></Field>
          <Field label="Ends"><input className="in" type="date" value={f.end_date} min={f.start_date} onChange={e => e.target.value && set('end_date', e.target.value)} /></Field>
        </div>
        <div className="two">
          <Field label="Start time"><input className="in" type="time" value={f.start_time} onChange={e => set('start_time', e.target.value)} /></Field>
          <Field label="End time"><input className="in" type="time" value={f.end_time} onChange={e => set('end_time', e.target.value)} /></Field>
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
