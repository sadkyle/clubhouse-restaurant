import { useEffect, useState } from 'react'
import { listEvents, sheetDaysIn, diningRooms, eventTags, isEvent } from '../lib/club.js'
import { canEdit } from '../lib/access.js'
import { today, addDays, fmtDate } from '../lib/time.js'
import { Sheet, ExitApp } from '../ui.jsx'
import { EventSheet } from '../shell/EventSheet.jsx'
import { SheetEditor } from './SheetEditor.jsx'
import { Library } from './Library.jsx'
import { FsSettings } from './FsSettings.jsx'
import { InvoiceList, InvoiceEditor } from './Invoices.jsx'
import { Packet } from './Packet.jsx'
import './fsheets.css'

export function FunctionSheets({ acc, go, sub }) {
  const editor = canEdit(acc.me, acc.tools, 'function-sheets')
  const [a, b] = (sub || '').split('/')
  if (a === 'packages' && editor) return <Library acc={acc} go={go} />
  if (a === 'settings' && editor) return <FsSettings go={go} />
  if (a === 'packet') return <Packet acc={acc} go={go} />
  if (a === 'invoices' && editor) return b ? <InvoiceEditor key={b} go={go} id={b} /> : <InvoiceList go={go} />
  if (/^[0-9a-f-]{36}$/.test(a)) return <SheetEditor key={a} acc={acc} go={go} eventId={a} />
  return <SheetList acc={acc} go={go} />
}

const RANGES = { upcoming: 'Upcoming', past: 'Past' }

function SheetList({ acc, go }) {
  const editor = canEdit(acc.me, acc.tools, 'function-sheets')
  const [range, setRange] = useState('upcoming')
  const [events, setEvents] = useState(null)
  const [sheetDays, setSheetDays] = useState([])
  const [rooms, setRooms] = useState([])
  const [pick, setPick] = useState(false)
  const [create, setCreate] = useState(false)
  const [start, setStart] = useState(null) // event picked for a new sheet
  const [more, setMore] = useState(false)
  const [err, setErr] = useState('')

  useEffect(() => {
    let live = true
    const t = today()
    const [from, to] = range === 'upcoming' ? [t, addDays(t, 400)] : [addDays(t, -400), addDays(t, -1)]
    setEvents(null)
    listEvents(from, to, { outlook: true }).then(async all => {
      const [sd, tags] = await Promise.all([sheetDaysIn(all.map(e => e.id)).catch(() => []), eventTags().catch(() => ({}))])
      // Outlook items show once tagged Club or Private event, or once they have a sheet.
      let ev = all.filter(e => e.source !== 'outlook' || isEvent(e, tags) || sd.some(s => s.event_id === e.id))
      if (!live) return
      if (range === 'past') ev = ev.filter(e => e.end_date < t).reverse()
      setEvents(ev); setSheetDays(sd); setErr('')
    }).catch(e => live && setErr(e.message))
    return () => { live = false }
  }, [range])
  useEffect(() => { diningRooms().then(setRooms).catch(() => {}) }, [])

  const count = id => sheetDays.filter(s => s.event_id === id).length
  const shown = (events || []).filter(e => editor || count(e.id))
  const roomName = k => rooms.find(r => r.key === k)?.name || k
  const open = (e, build) => go(`/function-sheets/${e.id}${build ? '?build=1' : ''}`)

  return (
    <div className="shell fsx">
      <header className="shellbar">
        <ExitApp />
        <span className="barttl hide-sm">Function Sheets</span>
        <span className="grow" />
        <select className="hsel" value={range} onChange={e => setRange(e.target.value)} aria-label="Show">
          {Object.entries(RANGES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        {editor && <button className="hbtn" onClick={() => setPick(true)}>+ New sheet</button>}
        {editor && <button className="hbtn" onClick={() => setMore(true)}>More</button>}
      </header>
      <main className="fslist">
        {err && <div className="formerr">{err}</div>}
        {events && !shown.length && <p className="cdempty">No events</p>}
        {shown.map(e => {
          const n = count(e.id), days = e.start_date === e.end_date ? 1 : null
          return (
            <button key={e.id} className="fsrow" onClick={() => open(e)}>
              <span className="fsdate">
                <b>{fmtDate(e.start_date, { month: 'short', day: 'numeric' })}</b>
                <small>{e.start_date !== e.end_date ? `to ${fmtDate(e.end_date, { month: 'short', day: 'numeric' })}` : fmtDate(e.start_date, { weekday: 'short' })}</small>
              </span>
              <span className="fsmain">
                <b>{e.title}</b>
                <small>{[e.rooms.map(roomName).join(', '), e.guest_count && `${e.guest_count} guests`].filter(Boolean).join(' · ')}</small>
              </span>
              <span className={'chip' + (n ? ' ok' : '')}>{n ? (days ? 'Sheet' : `${n} ${n === 1 ? 'sheet' : 'sheets'}`) : 'No sheet'}</span>
            </button>
          )
        })}
      </main>
      {pick && <PickEvent onClose={() => setPick(false)} onNew={() => { setPick(false); setCreate(true) }} onPick={e => { setPick(false); setStart(e) }} />}
      {create && <EventSheet rooms={rooms} date={today()} onClose={() => setCreate(false)} onSaved={e => { setCreate(false); setStart(e) }} />}
      {start && (
        <Sheet title={start.title} onClose={() => setStart(null)}>
          <div className="bpick two-up">
            <button className="bopt" onClick={() => open(start)}><b>Blank sheet</b></button>
            <button className="bopt" onClick={() => open(start, true)}><b>Package Builder</b></button>
          </div>
        </Sheet>
      )}
      {more && (
        <Sheet title="More" onClose={() => setMore(false)}>
          <div className="stack">
            <button className="btn big" onClick={() => go('/function-sheets/packet')}>Packet</button>
            <button className="btn big" onClick={() => go('/function-sheets/invoices')}>Invoices</button>
            <button className="btn big" onClick={() => go('/function-sheets/packages')}>Package library</button>
            <button className="btn big" onClick={() => go('/function-sheets/settings')}>Settings</button>
          </div>
        </Sheet>
      )}
    </div>
  )
}

// New sheet: start from a calendar event that has no sheet yet, or a new event.
function PickEvent({ onClose, onNew, onPick }) {
  const [list, setList] = useState(null)
  useEffect(() => {
    const t = today()
    listEvents(t, addDays(t, 400), { outlook: 'events' }).then(async ev => {
      const sd = await sheetDaysIn(ev.map(e => e.id)).catch(() => [])
      setList(ev.filter(e => !sd.some(s => s.event_id === e.id)))
    }).catch(() => setList([]))
  }, [])
  return (
    <Sheet title="New sheet" onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={onNew}>New event</button></>}>
      {list && !list.length && <p className="cdempty" style={{ margin: 0 }}>No calendar events without a sheet</p>}
      {!!list?.length && (
        <div className="fspick">
          {list.map(e => (
            <button key={e.id} onClick={() => onPick(e)}>
              <b>{e.title}</b>
              <small>{fmtDate(e.start_date)}{e.end_date !== e.start_date ? ` to ${fmtDate(e.end_date)}` : ''}</small>
            </button>
          ))}
        </div>
      )}
    </Sheet>
  )
}
