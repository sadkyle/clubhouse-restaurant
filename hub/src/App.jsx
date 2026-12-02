import { useEffect, useMemo, useRef, useState } from 'react'
import { useDay, actions } from './lib/store.js'
import { roomState } from './lib/floor.js'
import { today, addDays, fmtDate, fmtTime, closedReason, setClock24, slots } from './lib/time.js'
import { ROLES, can, tableStatus, tableRefs, tablesIn, tableText } from './lib/service.js'
import { TonightSheet } from './Tonight.jsx'
import { useLocal, Sheet } from './ui.jsx'
import { ResList } from './Host.jsx'
import { FloorMap, Legend } from './Floor.jsx'
import { ResForm, AddChooser } from './Booking.jsx'
import { BookingModal, Calendar } from './BookingModal.jsx'
import { ReservationSheet, TableStateSheet, NotesSheet, DayNotesBanner } from './Sheets.jsx'
import { KitchenView, SommView } from './Views.jsx'
import { SettingsPage } from './Settings.jsx'
import { DirectoryPage } from './Directory.jsx'

const FLOORPLANS_URL = 'https://clubhouse-restaurant-floorplans.vercel.app'
const VIEWS = [
  { key: 'split', label: 'Split view' },
  { key: 'list', label: 'List view' },
  { key: 'floor', label: 'Floor view' },
  { key: 'kitchen', label: 'Kitchen / Busser' },
  { key: 'somm', label: 'Somm / Manager' },
]

export default function App() {
  const [date, setDate] = useState(today())
  const day = useDay(date)
  const [mealPick, setMeal] = useState(null)
  const [view, setView] = useLocal('hub.layout', 'split')
  const [role, setRole] = useLocal('hub.role', 'manager')
  const [page, setPage] = useState('host')          // host | directory | settings
  const [mtab, setMtab] = useState('reservations')  // phone tabs
  const [sheet, setSheet] = useState(null)
  const [roomKey, setRoomKey] = useState(null)
  const [menu, setMenu] = useState(false)
  const [unlocked, setUnlocked] = useState(() => { try { return sessionStorage.getItem('hub.unlocked') === '1' } catch { return false } })
  const [calOpen, setCalOpen] = useState(false)
  const [listW, setListW] = useLocal('hub.listW', 400)
  const [listOpen, setListOpen] = useLocal('hub.listOpen', true)
  const [panel, setPanel] = useState(null)      // { id, seat }
  const panelId = panel?.id
  const setPanelId = id => setPanel(id ? { id } : null)
  const [focusId, setFocusId] = useState(null)
  const [moveAsk, setMoveAsk] = useState(null)

  // Roll the service date over at midnight when it was showing today.
  const lastToday = useRef(today())
  useEffect(() => {
    const tick = () => {
      const t = today()
      if (t !== lastToday.current) { const prev = lastToday.current; lastToday.current = t; setDate(d => (d === prev ? t : d)); setMeal(null) }
    }
    const id = setInterval(tick, 20000)
    const vis = () => document.visibilityState === 'visible' && tick()
    document.addEventListener('visibilitychange', vis)
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', vis) }
  }, [])

  // New build check: on return to the screen and every few minutes. Reloads once nothing is open.
  const [stale, setStale] = useState(false)
  useEffect(() => {
    const mine = document.querySelector('script[type="module"][src*="/assets/"]')?.getAttribute('src')
    if (!mine) return
    const check = async () => {
      try {
        const html = await (await fetch('/', { cache: 'no-store' })).text()
        const m = html.match(/src="(\/assets\/[^"]+\.js)"/)
        if (m && m[1] !== mine) setStale(true)
      } catch { /* offline: try again later */ }
    }
    const id = setInterval(check, 4 * 60000)
    const vis = () => document.visibilityState === 'visible' && check()
    document.addEventListener('visibilitychange', vis)
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', vis) }
  }, [])
  useEffect(() => { if (stale && !sheet && !menu && !calOpen && page === 'host') window.location.reload() }, [stale, sheet, menu, calOpen, page])

  const act = useMemo(() => actions(day.reload), [day.reload])
  const settings = day.settings || {}
  setClock24(settings.clock24)
  const meal = mealPick || (day.settings && !slots(date, 'dinner', settings).length && slots(date, 'lunch', settings).length ? 'lunch' : 'dinner')
  const rooms = day.floor?.rooms || []
  const roomStates = useMemo(() => Object.fromEntries(rooms.map(r => [r.key, roomState(r, { events: day.events, roomDays: day.roomDays, settings })])), [rooms, day.events, day.roomDays, settings])
  useEffect(() => { if (!roomKey && rooms.length) setRoomKey((rooms.find(r => roomStates[r.key]?.open) || rooms[0]).key) }, [rooms, roomStates, roomKey])
  useEffect(() => { if (role !== 'manager' && page === 'settings') setPage('host') }, [role, page])

  if (!day.loaded) return <div className="app"><div className="hdr"><span className="brand">Clubhouse</span></div><div className="banner">{day.error ? `Could not load: ${day.error}` : 'Loading service…'}</div></div>
  if (settings.lockScreen && !unlocked) return <Lock settings={settings} onOpen={() => { setUnlocked(true); try { sessionStorage.setItem('hub.unlocked', '1') } catch { /* off */ } }} />

  const serverOf = r => {
    if (r.server_id) return day.servers.find(s => s.id === r.server_id)
    const sec = day.sections.find(s => s.room === r.room && s.meal === r.meal)
    return sec ? day.servers.find(s => s.id === sec.server_id) : null
  }
  const roleLabel = ROLES.find(r => r.key === role)?.label
  const serversOn = day.servers.filter(s => s.active !== false && day.onShift.includes(s.id))
  const ctx = { ...day, serversOn, date, meal, settings, rooms, roomStates, role, serverOf, user: `Test: ${roleLabel}`, types: day.floor.types }
  const mealRes = day.reservations.filter(r => r.meal === meal)
  const live = mealRes.filter(r => !['cancelled', 'no_show'].includes(r.status))
  const covers = live.reduce((a, r) => a + r.party_size, 0)
  const active = mealRes.filter(r => !['cancelled', 'no_show', 'finished'].includes(r.status)).length
  const closed = closedReason(date, settings)
  const room = rooms.find(r => r.key === roomKey) || rooms[0]
  const open = s => setSheet(s)
  const close = () => setSheet(null)
  const openRes = (r, extra = {}) => open({ kind: 'res', id: r.id, ...extra })
  const sheetRes = sheet?.kind === 'res' && day.reservations.find(r => r.id === sheet.id)
  const panelRes = panelId && day.reservations.find(r => r.id === panelId)
  const focusRes = focusId && mealRes.find(r => r.id === focusId)
  const onFocus = r => {
    setFocusId(r ? r.id : null)
    if (r && r.room && rooms.some(x => x.key === r.room)) setRoomKey(tableRefs(r).find(t => t.room)?.room || r.room)
  }
  const showRes = (r, seat) => openRes(r, seat ? { seat } : {})
  const onAct = async (r, a) => {
    if (a === 'details') return showRes(r)
    if (a === 'seat') return showRes(r, 'seated')
    if (a === 'partial') return showRes(r, 'partial')
    if (a === 'arrived') return act.saveReservation({ id: r.id, arrival: 'arrived', arrived: r.party_size })
    if (a === 'reserve') return act.setStatus(r.id, 'reserved')
    if (a === 'finish') return onQuick(r, 'finish')
  }
  const moveTo = async (r, rk, tid) => {
    const keep = tableRefs(r).filter(t => !(t.room === rk && t.id === tid))
    const rm = rooms.find(x => x.key === rk)
    await act.saveReservation({ id: r.id, room: rk, tables: [tid] })
    if (['seated', 'partial'].includes(r.status)) for (const t of keep) if (t.room) await act.setTable(r.service_date, r.meal, t.room, t.id, { status: null })
    setFocusId(r.id); if (rm) setRoomKey(rk)
  }
  const onDrop = (r, rk, tid) => {
    if (!can(role, 'book') && r.status !== 'waitlist') return
    const rm = rooms.find(x => x.key === rk)
    const s = tableStatus(rk, tid, { ...ctx, roomOpen: roomStates[rk]?.open })
    if (s.res?.id === r.id) return
    if ((s.status === 'sat' && s.res) || s.status === 'blocked' || s.status === 'dirty') return setMoveAsk({ r, rk, tid, text: s.status === 'sat' ? `${s.res.name} is seated at table ${tid}.` : `Table ${tid} is ${s.status}.`, room: rm?.name })
    moveTo(r, rk, tid)
  }
  const wide = () => typeof window !== 'undefined' && window.innerWidth > 760 && showView === 'split'
  const dateCal = calOpen && (
    <Calendar past value={date} settings={settings} rooms={rooms} onClose={() => setCalOpen(false)}
      onPick={d => { setDate(d); setCalOpen(false) }} onToday={() => { setDate(today()); setCalOpen(false) }} />
  )
  const backToday = date !== today() && <button className="backtoday" onClick={() => { setDate(today()); setCalOpen(false) }}>Back to today</button>
  const serviceBar = () => (
    <div className="servicebar hide-sm">
      <button className="notesbtn" onClick={() => open({ kind: 'notes' })}>Notes<i className={'ndot' + (day.notes.length ? ' on' : '')} /></button>
      {can(role, 'personal') && <button className="notesbtn" onClick={() => open({ kind: 'tonight' })}>{date === today() ? 'Tonight' : 'Staff'}<span className="srvcount">{serversOn.length}</span></button>}
      <div className="datenav">{calOpen === 'bar' && dateCal}
        <button onClick={() => setDate(addDays(date, -1))} aria-label="Previous day">‹</button>
        <button className="mid calopener" aria-haspopup="dialog" aria-expanded={!!calOpen} onClick={() => setCalOpen(calOpen ? false : 'bar')}><b>{fmtDate(date, { weekday: 'long', month: 'long', day: 'numeric' })}</b>{date === today() && <small>TODAY</small>}</button>
        <button onClick={() => setDate(addDays(date, 1))} aria-label="Next day">›</button>
      </div>
      <div className="seg light" role="group" aria-label="Service">
        {['lunch', 'dinner'].map(m => <button key={m} className={meal === m ? 'on' : ''} onClick={() => setMeal(m)}>{m === 'lunch' ? 'Lunch' : 'Dinner'}</button>)}
      </div>
      {backToday}
    </div>
  )

  // v10 table tap: closed → reopen sheet, sat → quick sheet, reserved → reservation, open → book it.
  const onTable = (t, s) => {
    const rm = room
    if (s.status === 'blocked' || s.status === 'dirty') return open({ kind: 'tstate', room: rm.key, table: t.id })
    if ((s.status === 'sat' || s.status === 'reserved') && s.res) {
      if (wide()) { setPanelId(s.res.id); setListOpen(true); return }
      return openRes(s.res)
    }
    open({ kind: 'tablecard', room: rm.key, table: t.id })
  }
  const onQuick = async (r, a) => {
    if (a === 'reserve') return act.setStatus(r.id, 'reserved')
    if (a === 'seat') return openRes(r, { seat: true })
    if (a === 'finish') {
      await act.setStatus(r.id, 'finished', { finished_at: new Date().toISOString() })
      for (const t of tableRefs(r)) if (t.room) await act.setTable(r.service_date, r.meal, t.room, t.id, { status: 'dirty' })
    }
  }
  const pillProps = { role,  diners: day.diners, people: day.people, rooms, serverOf, date, tableState: day.tableState, onOpen: r => openRes(r), onQuick }
  const tableOf = (rk, tid) => rooms.find(r => r.key === rk)?.tables.find(t => t.id === tid)

  const showView = page === 'host' ? view : null
  const listCol = (
    <section className="listcol">
      <div className="listhd">
        <div><h3>{meal === 'lunch' ? 'Lunch' : 'Dinner'} service</h3><div className="note">{active} active</div></div>
        <div className="row nowrap" style={{ gap: 6 }}>
          {view === 'split' && <button className="btn sm hide-sm" onClick={() => setListOpen(false)} aria-label="Hide reservation list">‹</button>}
          <button className="btn sm hide-sm" onClick={() => window.print()}>Print</button>
        </div>
      </div>
      {view === 'list' && serviceBar()}
      {panelRes
        ? <ReservationSheet inline key={panelRes.id + (panel.seat || '')} r={panelRes} ctx={ctx} act={act} startSeat={panel.seat} onClose={() => setPanelId(null)} onEdit={r => open({ kind: 'form', initial: r })} />
        : <ResList reservations={mealRes} onAdd={can(role, 'book') || date === today() ? () => open({ kind: 'add' }) : null} {...pillProps} focusId={focusId} onFocus={onFocus} onAct={onAct} onDrop={showView === 'split' ? onDrop : null} />}
    </section>
  )
  const floorCol = room && closed ? (
    <section className="floorcol">
      {serviceBar()}
      <div className="closedday"><div>Clubhouse closed today</div></div>
    </section>
  ) : room && (
    <section className="floorcol">
      {serviceBar()}
      <div className="roomtabs" role="tablist">
        {rooms.map(r => (
          <button key={r.key} role="tab" aria-selected={r.key === room.key} className={'roomtab' + (r.key === room.key ? ' on' : '')} onClick={() => setRoomKey(r.key)}>
            {roomStates[r.key]?.event ? <>{r.name}<span className="evtag">{roomStates[r.key].event.name}</span></> : <><span className={'dot' + (roomStates[r.key]?.open ? '' : ' off')} />{r.name}</>}
          </button>
        ))}
      </div>
      <div className={'floorwrap' + (roomStates[room.key]?.open ? '' : ' shut')}>
        <FloorMap room={room} state={roomStates[room.key]} ctx={ctx} types={day.floor.types} onTable={onTable} highlight={(sheetRes || panelRes || focusRes) ? tablesIn(sheetRes || panelRes || focusRes, room.key) : []} />
        {!roomStates[room.key]?.open && (
          <div className="shutcard">
            <b>{roomStates[room.key].event ? roomStates[room.key].event.name : `${room.name} closed`}</b>
            <span>{roomStates[room.key].event ? 'Private event' : roomStates[room.key].reason}</span>
          </div>
        )}
      </div>
      <div className="floorbar"><Legend /><span style={{ marginLeft: 'auto' }}>{live.length} parties · {covers} covers</span></div>
    </section>
  )

  return (
    <div className={'app' + (date !== today() ? ' offday' : '')} style={{ '--listw': listW + 'px' }}>
      <header className="hdr">
        <span className="brand">Clubhouse</span>
        <div className="mobbrand show-sm"><b>Clubhouse</b><small>{live.length} RES · {covers} COVERS</small></div>
        <select className="hbtn hide-sm" value={page === 'host' ? view : ''} aria-label="View" onChange={e => { setView(e.target.value); setPage('host') }}>
          {page !== 'host' && <option value="" disabled>View…</option>}
          {VIEWS.map(v => <option key={v.key} value={v.key} style={{ color: '#1C1008' }}>{v.label}</option>)}
        </select>
        <span className="grow" />
        <div className="counts hide-md"><b>{live.length}</b><small>RESERVATIONS</small></div>
        <div className="counts hide-md"><b>{covers}</b><small>COVERS</small></div>
        <button className={'hbtn hide-sm' + (page === 'directory' ? ' on' : '')} onClick={() => setPage(page === 'directory' ? 'host' : 'directory')}>Directory</button>
        <a className="hbtn hide-md" href={FLOORPLANS_URL} target="_blank" rel="noreferrer">Floor plans</a>
        <label className="testas hide-sm"><span>Test as</span>
          <select className="hbtn" value={role} onChange={e => setRole(e.target.value)} aria-label="Test as">
            {ROLES.map(r => <option key={r.key} value={r.key} style={{ color: '#1C1008' }}>{r.label}</option>)}
          </select>
        </label>
        <button className="hbtn icon hide-sm" onClick={() => window.location.reload()} aria-label="Refresh" title="Refresh">↻</button>
        {can(role, 'settings') && <button className={'hbtn hide-sm' + (page === 'settings' ? ' on' : '')} onClick={() => setPage(page === 'settings' ? 'host' : 'settings')}>Settings</button>}
        <button className="hbtn icon show-sm" onClick={() => open({ kind: 'notes' })} aria-label="Notes">Notes{day.notes.length ? <i className="hdot green" /> : null}</button>
        <button className="hbtn icon show-sm" onClick={() => setMenu(true)} aria-label="More">⋯</button>
      </header>
      <div className="mobdate show-flex-sm">
        <div className="datenav">{calOpen === 'mob' && dateCal}
          <button onClick={() => setDate(addDays(date, -1))} aria-label="Previous day">‹</button>
          <button className="mid calopener" aria-haspopup="dialog" aria-expanded={!!calOpen} onClick={() => setCalOpen(calOpen ? false : 'mob')}><b>{fmtDate(date)}</b>{date === today() && <small>TODAY</small>}</button>
          <button onClick={() => setDate(addDays(date, 1))} aria-label="Next day">›</button>
        </div>
        <div className="seg light" role="group" aria-label="Service">
          {['lunch', 'dinner'].map(m => <button key={m} className={meal === m ? 'on' : ''} onClick={() => setMeal(m)}>{m === 'lunch' ? 'Lunch' : 'Dinner'}</button>)}
        </div>
        {backToday}
      </div>

      {page === 'host' && day.error && <div className="banner alert"><span>Connection problem: {day.error}</span></div>}
      {page === 'host' && <DayNotesBanner notes={day.notes} onManage={() => open({ kind: 'notes' })} />}

      {page === 'settings' && <SettingsPage ctx={ctx} act={act} onClose={() => setPage('host')} />}
      {page === 'directory' && <DirectoryPage ctx={ctx} onClose={() => setPage('host')} />}
      {page === 'host' && (showView === 'kitchen' || showView === 'somm') && (
        <div className="body col">{serviceBar()}{showView === 'kitchen' ? <KitchenView ctx={ctx} act={act} onOpen={openRes} /> : <SommView ctx={ctx} act={act} onOpen={openRes} />}</div>
      )}
      {page === 'host' && ['split', 'list', 'floor'].includes(showView) && (
        <div className={`body v-${showView} m-${mtab}` + (listOpen ? '' : ' listshut')}>
          {listCol}
          {showView === 'split' && <Grip className={'splitter hide-sm' + (listOpen ? '' : ' shut')} value={listW} min={300} max={720} disabled={!listOpen}
            onChange={setListW} button={!listOpen && <button className="gripbtn" onClick={() => setListOpen(true)} aria-label="Show reservation list">›</button>} />}
          {floorCol}
          <PrintSheet date={date} meal={meal} list={live} rooms={rooms} serverOf={serverOf} />
        </div>
      )}
      {page !== 'settings' && (
        <nav className="mobtabs">
          {[['reservations', 'Reservations'], ['floor', 'Floor'], ['directory', 'Directory']].map(([k, l]) => (
            <button key={k} className={(k === 'directory' ? page === 'directory' : page === 'host' && mtab === k) ? 'on' : ''}
              onClick={() => { if (k === 'directory') setPage('directory'); else { setPage('host'); setMtab(k); if (!['split', 'list', 'floor'].includes(view)) setView('split') } }}>{l}</button>
          ))}
        </nav>
      )}

      {sheet?.kind === 'tonight' && <TonightSheet ctx={ctx} act={act} onClose={close} />}
      {sheet?.kind === 'add' && <AddChooser ctx={ctx} onClose={close} onPick={k => open(k === 'walkin' ? { kind: 'walkin', preset: { room: room?.key } } : { kind: k })} />}
      {sheet?.kind === 'wizard' && <BookingModal mode="reservation" dateFirst preset={{ room: room?.key, date }} ctx={ctx} act={act} onClose={close} onSaved={r => { close(); if (r.service_date !== date) setDate(r.service_date) }} />}
      {sheet?.kind === 'form' && <ResForm ctx={ctx} act={act} initial={sheet.initial} onClose={close} onSaved={r => { close(); if (r.service_date !== date) setDate(r.service_date) }}
        onBlockTable={sheet.fromTable ? async () => { await act.setTable(date, meal, sheet.fromTable.room, sheet.fromTable.table, { status: 'blocked' }); close() } : undefined}
        onWalkin={sheet.fromTable && date === today() ? () => open({ kind: 'walkin', preset: { room: sheet.fromTable.room, tables: [sheet.fromTable.table] } }) : undefined} />}
      {sheet?.kind === 'tablecard' && (() => {
        const rm = rooms.find(r => r.key === sheet.room), t = tableOf(sheet.room, sheet.table)
        const srv = serverOf({ room: sheet.room, meal })
        const preset = { room: sheet.room, tables: [sheet.table] }
        const canBook = can(role, 'book'), canWalk = date === today()
        return (
          <Sheet title={`Table ${t?.label || sheet.table}`} sub={`${rm?.name} · ${t?.seats || 0} seats`} onClose={close}
            footer={<>
              <button className="btn big" style={{ flex: 1 }} onClick={close}>Cancel</button>
              {can(role, 'book') && <button className="btn big" style={{ flex: 1 }} onClick={async () => { await act.setTable(date, meal, sheet.room, sheet.table, { status: 'blocked' }); close() }}>Block table</button>}
              {canWalk && <button className="btn big" style={{ flex: 1 }} onClick={() => open({ kind: 'walkin', preset })}>Seat Walk-In</button>}
              {canBook && <button className="btn big primary" style={{ flex: 1 }} onClick={() => open({ kind: 'newres', preset: { ...preset, date } })}>Make Reservation</button>}
            </>}>
            <div className="tcard">
              <div><span>Reservation</span><b className="muted">No reservation assigned</b></div>
              <div><span>Server</span><b className={srv ? '' : 'muted'}>{srv ? srv.name : 'No server assigned'}</b></div>
            </div>
          </Sheet>
        )
      })()}
      {sheet?.kind === 'newres' && <BookingModal mode="reservation" preset={sheet.preset} ctx={ctx} act={act} onClose={close} onSaved={r => { close(); if (r.service_date !== date) setDate(r.service_date) }} />}
      {sheet?.kind === 'waitlist' && <BookingModal mode="waitlist" ctx={ctx} act={act} onClose={close} onSaved={close} />}
      {sheet?.kind === 'walkin' && <BookingModal mode="walkin" ctx={ctx} act={act} preset={sheet.preset} onClose={close} onSaved={close} />}
      {sheetRes && <ReservationSheet key={sheetRes.id} r={sheetRes} ctx={ctx} act={act} startSeat={sheet.seat} onClose={close} onEdit={r => open({ kind: 'form', initial: r })} />}
      {sheet?.kind === 'tstate' && (() => {
        const rm = rooms.find(r => r.key === sheet.room), t = tableOf(sheet.room, sheet.table)
        const s = tableStatus(rm.key, t.id, { ...ctx, roomOpen: roomStates[rm.key]?.open })
        return <TableStateSheet room={rm} table={t} s={s} roomOpen={roomStates[rm.key]?.open} roomReason={roomStates[rm.key]?.reason} ctx={ctx} act={act} onClose={close} />
      })()}
      {moveAsk && (
        <Sheet title={`Move to table ${moveAsk.tid}?`} sub={moveAsk.room} onClose={() => setMoveAsk(null)}
          footer={<><button className="btn big" style={{ flex: 1 }} onClick={() => setMoveAsk(null)}>Back</button><button className="btn big primary" style={{ flex: 2 }} onClick={() => { const m = moveAsk; setMoveAsk(null); moveTo(m.r, m.rk, m.tid) }}>Move anyway</button></>}>
          <p style={{ margin: 0 }}>{moveAsk.text}</p>
        </Sheet>
      )}
      {sheet?.kind === 'notes' && <NotesSheet date={date} notes={day.notes} act={act} role={role} settings={settings} onClose={close} />}
      {menu && (
        <Sheet title="More" onClose={() => setMenu(false)}>
          <div className="stack">
            <label><span className="lbl">View</span>
              <select className="in" value={view} onChange={e => { setView(e.target.value); setPage('host'); setMenu(false) }}>{VIEWS.map(v => <option key={v.key} value={v.key}>{v.label}</option>)}</select></label>
            <label><span className="lbl">Test as</span>
              <select className="in" value={role} onChange={e => setRole(e.target.value)}>{ROLES.map(r => <option key={r.key} value={r.key}>{r.label}</option>)}</select></label>
            <a className="btn big" href={FLOORPLANS_URL} target="_blank" rel="noreferrer">Floor plans</a>
            {can(role, 'personal') && <button className="btn big" onClick={() => { open({ kind: 'tonight' }); setMenu(false) }}>{date === today() ? 'Tonight' : 'Staff'}</button>}
            {can(role, 'settings') && <button className="btn big" onClick={() => { setPage('settings'); setMenu(false) }}>Settings</button>}
            <button className="btn big" onClick={() => window.location.reload()}>Refresh</button>
          </div>
        </Sheet>
      )}
    </div>
  )
}

function Lock({ settings, onOpen }) {
  const [pin, setPin] = useState('')
  const [bad, setBad] = useState(false)
  const go = () => { if (pin === String(settings.managerPin)) onOpen(); else { setBad(true); setPin('') } }
  return (
    <div className="lock">
      <h1>Clubhouse</h1>
      <input className="in pin" type="password" inputMode="numeric" autoFocus value={pin} onChange={e => { setPin(e.target.value.replace(/\D/g, '')); setBad(false) }} onKeyDown={e => e.key === 'Enter' && go()} aria-label="Manager PIN" />
      <button className="btn" onClick={go}>Unlock</button>
      {bad && <div>That PIN doesn't match.</div>}
    </div>
  )
}

function PrintSheet({ date, meal, list, rooms, serverOf }) {
  return (
    <div className="printonly" style={{ position: 'absolute', inset: 0, background: '#fff', padding: 24 }}>
      <h1 style={{ fontSize: 22 }}>{fmtDate(date, { weekday: 'long', month: 'long', day: 'numeric' })} · {meal === 'lunch' ? 'Lunch' : 'Dinner'}</h1>
      <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 12, fontSize: 12 }}>
        <thead><tr>{['Time', 'Name', 'Guests', 'Room', 'Table', 'Server', 'Notes'].map(h => <th key={h} style={{ textAlign: 'left', borderBottom: '2px solid #7B3418', padding: '4px 6px' }}>{h}</th>)}</tr></thead>
        <tbody>{list.map(r => (
          <tr key={r.id}>{[fmtTime(r.time), r.name, r.party_size, rooms.find(x => x.key === r.room)?.name || '', tableText(r), serverOf(r)?.name || '', r.notes].map((v, i) => <td key={i} style={{ borderBottom: '1px solid #ddd', padding: '4px 6px' }}>{v}</td>)}</tr>
        ))}</tbody>
      </table>
    </div>
  )
}

// Drag handle for the list width. It stops at the smallest width and never closes the list.
function Grip({ className, value, min, max, onChange, button, disabled }) {
  const start = useRef(null)
  const down = e => {
    if (disabled || e.target.closest('.gripbtn')) return
    start.current = { p: e.clientX, v: value }
    e.currentTarget.setPointerCapture?.(e.pointerId)
    document.body.classList.add('dragging')
  }
  const move = e => {
    if (!start.current) return
    onChange(Math.max(min, Math.min(max, Math.round(start.current.v + e.clientX - start.current.p))))
  }
  const up = () => { start.current = null; document.body.classList.remove('dragging') }
  return <div className={className} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} role="separator" aria-orientation="vertical">{button}</div>
}
