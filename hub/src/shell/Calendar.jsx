import { useEffect, useMemo, useState } from 'react'
import { listEvents, floorEvents, diningRooms, sheetDaysIn } from '../lib/club.js'
import { canUse, canEdit } from '../lib/access.js'
import { today, parseYmd, ymd, addDays, fmtDate } from '../lib/time.js'
import { EventSheet } from './EventSheet.jsx'

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

// Club Calendar: every hub event plus T's floor plan events. Tap a day for its events and links.
export function CalendarPage({ acc, go }) {
  const [month, setMonth] = useState(() => today().slice(0, 7))
  const [day, setDay] = useState(today())
  const [events, setEvents] = useState([])
  const [floors, setFloors] = useState([])
  const [rooms, setRooms] = useState([])
  const [sheetDays, setSheetDays] = useState([])
  const [edit, setEdit] = useState(null)   // { event } | { date }
  const [err, setErr] = useState('')
  const editor = canEdit(acc.me, acc.tools, 'calendar') || canEdit(acc.me, acc.tools, 'function-sheets')
  const can = k => canUse(acc.me, acc.tools, k)

  const first = `${month}-01`
  const gridStart = addDays(first, -parseYmd(first).getDay())
  const cells = useMemo(() => Array.from({ length: 42 }, (_, i) => addDays(gridStart, i)), [gridStart])
  const load = async () => {
    try {
      const [ev, fl] = await Promise.all([listEvents(cells[0], cells[41]), floorEvents()])
      setEvents(ev); setFloors(fl)
      setSheetDays(await sheetDaysIn(ev.map(e => e.id)).catch(() => []))
      setErr('')
    } catch (e) { setErr(e.message) }
  }
  useEffect(() => { load() }, [month]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { diningRooms().then(setRooms).catch(() => {}) }, [])

  const roomName = k => rooms.find(r => r.key === k)?.name || k
  const on = d => ({
    hub: events.filter(e => d >= e.start_date && d <= e.end_date),
    fp: floors.filter(e => d >= e.start && d <= e.end),
  })
  const shift = n => { const d = parseYmd(first); d.setMonth(d.getMonth() + n); setMonth(ymd(d).slice(0, 7)) }
  const [y, m] = month.split('-').map(Number)
  const sel = on(day)
  const hasSheet = (id, d) => sheetDays.some(s => s.event_id === id && s.day === d)

  return (
    <div className="shell">
      <header className="shellbar calbar">
        <button className="hbtn" onClick={() => go('/')}>‹ Home</button>
        <span className="barttl hide-sm">Club Calendar</span>
        <span className="grow" />
        <div className="calnav">
          <button className="hbtn icon" onClick={() => shift(-1)} aria-label="Previous month">‹</button>
          <b>{MONTHS[m - 1]} {y}</b>
          <button className="hbtn icon" onClick={() => shift(1)} aria-label="Next month">›</button>
        </div>
        <button className="hbtn today" onClick={() => { setMonth(today().slice(0, 7)); setDay(today()) }}>Today</button>
        <span className="grow" />
        {editor && <button className="hbtn" onClick={() => setEdit({ date: day })}>+ Event</button>}
      </header>
      <main className="calpage">
        {err && <div className="formerr">{err}</div>}
        <section className="cmonth">
          <div className="cmdow">{DOW.map(d => <span key={d}>{d}</span>)}</div>
          <div className="cmgrid">
            {cells.map(d => {
              const { hub, fp } = on(d)
              const out = d.slice(0, 7) !== month
              return (
                <button key={d} className={'cmday' + (out ? ' out' : '') + (d === today() ? ' today' : '') + (d === day ? ' sel' : '')} onClick={() => setDay(d)}>
                  <span className="cmn">{Number(d.slice(8))}</span>
                  <span className="cmev">
                    {hub.slice(0, 3).map(e => <i key={e.id} className="cmchip hub">{e.title}</i>)}
                    {fp.slice(0, Math.max(0, 3 - hub.length)).map(e => <i key={e.id} className="cmchip fp">{e.name}</i>)}
                    {hub.length + fp.length > 3 && <i className="cmmore">+{hub.length + fp.length - 3}</i>}
                  </span>
                </button>
              )
            })}
          </div>
        </section>
        <aside className="cday">
          <h2>{fmtDate(day, { weekday: 'long', month: 'long', day: 'numeric' })}</h2>
          {!sel.hub.length && !sel.fp.length && <p className="cdempty">No events</p>}
          {sel.hub.map(e => (
            <div key={e.id} className="cevent">
              <div className="cehead">
                <b>{e.title}</b>
                {editor && <button className="linkbtn" onClick={() => setEdit({ event: e })}>Edit</button>}
              </div>
              <div className="cemeta">
                {e.start_date !== e.end_date && <span>{fmtDate(e.start_date)} to {fmtDate(e.end_date)}</span>}
                {!!e.rooms.length && <span>{e.rooms.map(roomName).join(', ')}</span>}
                {e.guest_count && <span>{e.guest_count} guests</span>}
              </div>
              <div className="celinks">
                {can('function-sheets') && (hasSheet(e.id, day) || editor) && <button className="btn sm" onClick={() => go(`/function-sheets/${e.id}?day=${day}`)}>{hasSheet(e.id, day) ? 'Function sheet' : 'Start function sheet'}</button>}
                {can('reservations') && <a className="btn sm" href={`/reservations/?date=${day}`}>Reservations</a>}
                {can('floorplans') && sel.fp.length > 0 && <a className="btn sm" href="/floorplans/">Floor plans</a>}
              </div>
            </div>
          ))}
          {sel.fp.map(e => (
            <div key={e.id} className="cevent fpev">
              <div className="cehead"><b>{e.name}</b><span className="chip brass">Floor plan</span></div>
              <div className="cemeta">{!!e.rooms.length && <span>{e.rooms.map(roomName).join(', ')}</span>}</div>
              <div className="celinks">
                {can('floorplans') && <a className="btn sm" href="/floorplans/">Open in Floor Plans</a>}
                {can('reservations') && <a className="btn sm" href={`/reservations/?date=${day}`}>Reservations</a>}
              </div>
            </div>
          ))}
          {!sel.hub.length && !sel.fp.length && can('reservations') && <a className="btn sm" href={`/reservations/?date=${day}`}>Reservations</a>}
        </aside>
      </main>
      {edit && <EventSheet event={edit.event} date={edit.date || day} rooms={rooms} onClose={() => setEdit(null)}
        onSaved={() => { setEdit(null); load() }} onDeleted={() => { setEdit(null); load() }} />}
    </div>
  )
}
