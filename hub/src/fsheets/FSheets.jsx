import { useEffect, useState } from 'react'
import { listEvents, sheetDaysIn, diningRooms, eventTags, isEvent } from '../lib/club.js'
import { canEdit } from '../lib/access.js'
import { today, addDays, fmtDate } from '../lib/time.js'
import { ExitApp } from '../ui.jsx'
import { SheetEditor } from './SheetEditor.jsx'
import { Library } from './Library.jsx'
import { FsSettings } from './FsSettings.jsx'
import { Designer } from './Designer.jsx'
import { InvoiceList, InvoiceEditor } from './Invoices.jsx'
import { Packet } from './Packet.jsx'
import { Hurricane } from './Hurricane.jsx'
import { NewSheet } from './NewSheet.jsx'
import './fsheets.css'

export function FunctionSheets({ acc, go, sub }) {
  // Function Sheets is sized for a desktop: body.fspc tightens its modals, buttons and lists (Sheet modals sit on body).
  useEffect(() => { document.body.classList.add('fspc'); return () => document.body.classList.remove('fspc') }, [])
  const editor = canEdit(acc.me, acc.tools, 'function-sheets')
  const [a, b] = (sub || '').split('/')
  if (a === 'packages' && editor) return <Library acc={acc} go={go} />
  if (a === 'settings' && b === 'layout' && editor) return <Designer go={go} />
  if (a === 'settings' && editor) return <FsSettings go={go} />
  if (a === 'packet') return <Packet acc={acc} go={go} />
  if (a === 'invoices' && editor) return b ? <InvoiceEditor key={b} go={go} id={b} /> : <InvoiceList go={go} />
  if (/^[0-9a-f-]{36}$/.test(a)) return <SheetEditor key={a} acc={acc} go={go} eventId={a} />
  if (a === 'events' && editor) return <SheetList acc={acc} go={go} />
  return <Hurricane acc={acc} go={go} />
}

const RANGES = { upcoming: 'Upcoming', past: 'Past' }

function SheetList({ acc, go }) {
  const editor = canEdit(acc.me, acc.tools, 'function-sheets')
  const [range, setRange] = useState('upcoming')
  const [events, setEvents] = useState(null)
  const [sheetDays, setSheetDays] = useState([])
  const [rooms, setRooms] = useState([])
  const [pick, setPick] = useState(false)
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
        <button className="hbtn" onClick={() => go('/function-sheets')}>‹ Function Sheets</button>
        <span className="barttl hide-sm">All events</span>
        <span className="grow" />
        <select className="hsel" value={range} onChange={e => setRange(e.target.value)} aria-label="Show">
          {Object.entries(RANGES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        {editor && <button className="hbtn" onClick={() => setPick(true)}>+ New event</button>}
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
      {pick && <NewSheet go={go} onClose={() => setPick(false)} />}
    </div>
  )
}
