import { sb } from '../lib/supabase.js'
import { useEffect, useMemo, useState } from 'react'
import { listEvents, floorEvents, diningRooms, sheetDaysIn, floorTimes, saveFloorTime, eventTags, tagOf, floorUrl } from '../lib/club.js'
import { canUse, canEdit } from '../lib/access.js'
import { today, parseYmd, ymd, addDays, fmtDate, fmtTime, fromMin, toMin } from '../lib/time.js'
import { EventSheet } from './EventSheet.jsx'
import { TagSheet, LinkFloorSheet, LinkEventSheet, LinkSettings } from './CalMenus.jsx'
import { ExitApp, Sheet, Field, useLocal, DotMenu } from '../ui.jsx'
import { TimeField } from '../Wheel.jsx'
import { useUnsaved, registerResolver, dropLeft } from '../lib/unsaved.js'

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const SHOWS = [['all', 'Everything'], ['club', 'Club events'], ['private', 'Private events'], ['meeting', 'Meetings']]

// Club Calendar: hub events, the Outlook club calendar, and T's floor plans. A floor plan linked to an event
// folds into that event's card. Every card shows the basics; everything else is in its ⋯ menu.
export function CalendarPage({ acc, go }) {
  const [month, setMonth] = useState(() => today().slice(0, 7))
  const [day, setDay] = useState(today())
  const [events, setEvents] = useState([])
  const [floors, setFloors] = useState([])
  const [rooms, setRooms] = useState([])
  const [sheetDays, setSheetDays] = useState([])
  const [edit, setEdit] = useState(null)   // { event } | { date }
  const [times, setTimes] = useState([])   // floor plan event times
  const [timeFor, setTimeFor] = useState(null) // floor plan event being timed
  const [open, setOpen] = useState(null)   // { kind: 'tag' | 'floor' | 'event' | 'settings', ev | fp }
  const [err, setErr] = useState('')
  const [ftLists, setFtLists] = useState({}) // ForeTees event id -> { parties, covers }
  const [tags, setTags] = useState({})
  const [show, setShow] = useLocal(`hub.cal.show.${acc.me?.id || 'guest'}`, 'all')
  const editor = canEdit(acc.me, acc.tools, 'calendar') || canEdit(acc.me, acc.tools, 'function-sheets')
  const can = k => canUse(acc.me, acc.tools, k)

  const first = `${month}-01`
  const gridStart = addDays(first, -parseYmd(first).getDay())
  const cells = useMemo(() => Array.from({ length: 42 }, (_, i) => addDays(gridStart, i)), [gridStart])
  const load = async () => {
    try {
      const [ev, fl, tg] = await Promise.all([listEvents(cells[0], cells[41], { outlook: true }), floorEvents(), eventTags().catch(() => ({}))])
      setEvents(ev); setFloors(fl); setTags(tg)
      floorTimes().then(setTimes).catch(() => setTimes([]))
      setSheetDays(await sheetDaysIn(ev.map(e => e.id)).catch(() => []))
      const ftIds = ev.map(e => e.ft_event_id).filter(Boolean)
      if (ftIds.length && can('reservations')) {
        const { data } = await sb.schema('reservations').from('reservations').select('ft_event_id, party_size').in('ft_event_id', ftIds).neq('kind', 'overnight').not('status', 'in', '(cancelled,no_show)')
        const m = {}
        for (const r of data || []) { const x = m[r.ft_event_id] ||= { parties: 0, covers: 0 }; x.parties++; x.covers += r.party_size || 0 }
        setFtLists(m)
      }
      setErr('')
    } catch (e) { setErr(e.message) }
  }
  useEffect(() => { load() }, [month]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { diningRooms().then(setRooms).catch(() => {}) }, [])

  const showing = SHOWS.some(s => s[0] === show) ? show : 'all'
  const linked = useMemo(() => new Set(events.map(e => e.floor_id).filter(Boolean)), [events])
  const roomName = k => rooms.find(r => r.key === k)?.name || k
  const floorOf = e => floors.find(f => f.id === e.floor_id)
  const on = d => ({
    hub: events.filter(e => d >= e.start_date && d <= e.end_date && (showing === 'all' || tagOf(e, tags) === showing))
      .sort((a, b) => (a.start_time || '').localeCompare(b.start_time || '')),
    fp: showing === 'all' ? floors.filter(e => d >= e.start && d <= e.end && !linked.has(e.id)) : [],
  })
  const shift = n => { const d = parseYmd(first); d.setMonth(d.getMonth() + n); setMonth(ymd(d).slice(0, 7)) }
  const [y, m] = month.split('-').map(Number)
  const sel = on(day)
  const hasSheet = (id, d) => sheetDays.some(s => s.event_id === id && (!d || s.day === d))
  const hhmm = t => (t ? fmtTime(String(t).slice(0, 5)) : '')
  const span = (a, b) => (a && b ? `${hhmm(a)} to ${hhmm(b)}` : 'All day')
  const fpTime = id => times.find(t => t.layout_id === id)
  const done = () => { setOpen(null); load() }

  const eventMenu = e => {
    const fpl = floorOf(e)
    const outlook = e.source === 'outlook'
    return [
      editor && { label: 'Change tag', onClick: () => setOpen({ kind: 'tag', ev: e }) },
      can('function-sheets') && (hasSheet(e.id, day) || editor) && { label: hasSheet(e.id, day) ? 'Open function sheet' : 'Create function sheet', onClick: () => go(`/function-sheets/${e.id}?day=${day}`) },
      can('floorplans') && (fpl || editor) && { label: fpl ? 'Open floor plan' : 'Create floor plan', href: floorUrl(fpl ? e : { ...e, floor_id: null }, rooms) },
      editor && can('floorplans') && { label: 'Link floor plan', onClick: () => setOpen({ kind: 'floor', ev: e }) },
      can('reservations') && { label: e.ft_event_id ? 'Reservation list' : 'Reservations', href: `/reservations/?date=${day}` },
      editor && !outlook && { label: 'Edit event', onClick: () => setEdit({ event: e }) },
      editor && (fpl || hasSheet(e.id)) && { label: 'Settings', onClick: () => setOpen({ kind: 'settings', ev: e }) },
    ]
  }
  const floorMenu = f => [
    can('floorplans') && { label: 'Open floor plan', href: `/floorplans/?open=${encodeURIComponent(f.id)}` },
    editor && { label: 'Link to event', onClick: () => setOpen({ kind: 'event', fp: f }) },
    editor && { label: 'Times', onClick: () => setTimeFor(f) },
    can('reservations') && { label: 'Reservations', href: `/reservations/?date=${day}` },
  ]

  return (
    <div className="shell">
      <header className="shellbar calbar">
        <ExitApp />
        <span className="barttl hide-sm">Club Calendar</span>
        <span className="grow" />
        <div className="calnav">
          <button className="hbtn icon" onClick={() => shift(-1)} aria-label="Previous month">‹</button>
          <b>{MONTHS[m - 1]} {y}</b>
          <button className="hbtn icon" onClick={() => shift(1)} aria-label="Next month">›</button>
        </div>
        <button className="hbtn today" onClick={() => { setMonth(today().slice(0, 7)); setDay(today()) }}>Today</button>
        <span className="grow" />
        <select className="hbtn calshow" value={showing} onChange={e => setShow(e.target.value)} aria-label="Show">
          {SHOWS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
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
                    {hub.slice(0, 3).map(e => <i key={e.id} className={'cmchip ' + (e.source === 'outlook' ? 'ol' : 'hub')}>{e.title}</i>)}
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
          {sel.hub.map(e => {
            const place = e.rooms?.length ? e.rooms.map(roomName).join(', ') : e.outlook_location
            return (
              <div key={e.id} className={'cevent' + (e.source === 'outlook' ? ' olev' : '')}>
                <div className="cehead">
                  <b>{e.title}</b>
                  <DotMenu label={`${e.title} menu`} items={eventMenu(e)} />
                </div>
                <div className="cemeta">
                  {e.start_date !== e.end_date && <span>{fmtDate(e.start_date)} to {fmtDate(e.end_date)}</span>}
                  <span>{span(e.start_time, e.end_time)}</span>
                  {place && <span>{place}</span>}
                  {e.ft_event_id && ftLists[e.ft_event_id]
                    ? <span>{ftLists[e.ft_event_id].parties} {ftLists[e.ft_event_id].parties === 1 ? 'party' : 'parties'} · {ftLists[e.ft_event_id].covers} covers</span>
                    : e.guest_count && <span>{e.guest_count} guests</span>}
                </div>
              </div>
            )
          })}
          {sel.fp.map(e => (
            <div key={e.id} className="cevent fpev">
              <div className="cehead">
                <b>{e.name}</b>
                <DotMenu label={`${e.name} menu`} items={floorMenu(e)} />
              </div>
              <div className="cemeta">
                <span>{span(fpTime(e.id)?.start_time, fpTime(e.id)?.end_time)}</span>
                {!!e.rooms.length && <span>{e.rooms.map(roomName).join(', ')}</span>}
              </div>
            </div>
          ))}
          {!sel.hub.length && !sel.fp.length && can('reservations') && <a className="btn sm" href={`/reservations/?date=${day}`}>Reservations</a>}
        </aside>
      </main>
      {edit && <EventSheet event={edit.event} date={edit.date || day} rooms={rooms} floorName={edit.event && floorOf(edit.event)?.name} onClose={() => setEdit(null)}
        onSaved={() => { setEdit(null); load() }} onDeleted={() => { setEdit(null); load() }} />}
      {timeFor && <FloorTimes ev={timeFor} cur={fpTime(timeFor.id)} onClose={() => setTimeFor(null)} onSaved={() => { setTimeFor(null); floorTimes().then(setTimes).catch(() => {}) }} />}
      {open?.kind === 'tag' && <TagSheet ev={open.ev} cur={tagOf(open.ev, tags)} onClose={() => setOpen(null)} onDone={done} />}
      {open?.kind === 'floor' && <LinkFloorSheet ev={open.ev} floors={floors} events={events} onClose={() => setOpen(null)} onDone={done} />}
      {open?.kind === 'event' && <LinkEventSheet fp={open.fp} events={events} floors={floors} time={fpTime(open.fp.id)} onClose={() => setOpen(null)} onDone={done} />}
      {open?.kind === 'settings' && <LinkSettings ev={open.ev} floorName={floorOf(open.ev)?.name || ''} hasSheet={hasSheet(open.ev.id)} onClose={() => setOpen(null)} onDone={done} />}
    </div>
  )
}

registerResolver('floor-times', {
  save: e => saveFloorTime(e.data.id, e.data.a, e.data.b),
  discard: () => {},
})

// Times for a floor plan event from T's Tables. Reservations closes its rooms only between them.
function FloorTimes({ ev, cur, onClose, onSaved }) {
  const [a, setA] = useState((cur?.start_time || '').slice(0, 5))
  const [b, setB] = useState((cur?.end_time || '').slice(0, 5))
  const [err, setErr] = useState('')
  const dirty = a !== (cur?.start_time || '').slice(0, 5) || b !== (cur?.end_time || '').slice(0, 5)
  const save = async () => {
    if (!!a !== !!b) { setErr('Add both times, or neither for all day.'); throw new Error('Add both times, or neither for all day.') }
    if (a && b <= a) { setErr('The end time comes after the start.'); throw new Error('The end time comes after the start.') }
    try { await saveFloorTime(ev.id, a, b); dropLeft(['ftimes-' + ev.id]); onSaved() } catch (e) { setErr(e.message); throw e }
  }
  useUnsaved('ftimes-' + ev.id, {
    dirty: () => dirty,
    save,
    stash: () => ({ id: 'ftimes-' + ev.id, kind: 'floor-times', label: `Times: ${ev.name}`, data: { id: ev.id, a, b } }),
  })
  return (
    <Sheet title={ev.name} onClose={onClose} dirty={dirty} onSave={() => save().catch(() => {})}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={() => save().catch(() => {})}>Save</button></>}>
      <div className="stack">
        <div className="timepair">
          <Field label="Start time"><TimeField label="Start time" value={a} onChange={setA} fallback="11:00" /></Field>
          <Field label="End time"><TimeField label="End time" value={b} onChange={setB} fallback={a ? fromMin(Math.min(toMin(a) + 180, 1425)) : '14:00'} /></Field>
        </div>
        {(a || b) && <button type="button" className="linkbtn" style={{ alignSelf: 'flex-start' }} onClick={() => { setA(''); setB('') }}>All day</button>}
        {err && <div className="formerr">{err}</div>}
      </div>
    </Sheet>
  )
}
