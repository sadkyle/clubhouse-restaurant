import { useEffect, useMemo, useRef, useState } from 'react'
import { useDay, actions } from './lib/store.js'
import { roomState } from './lib/floor.js'
import { today, addDays, fmtDate, fmtTime, closedReason, currentMeal } from './lib/time.js'
import { ROLES, VIEWS, can, tableStatus } from './lib/service.js'
import { useLocal } from './ui.jsx'
import { ResList } from './Host.jsx'
import { FloorMap, Legend } from './Floor.jsx'
import { BookingSheet } from './Booking.jsx'
import { ReservationSheet, TableSheet, NotesSheet } from './Sheets.jsx'
import { KitchenView, SommView } from './Views.jsx'
import { SettingsPage } from './Settings.jsx'

export default function App() {
  const [date, setDate] = useState(today())
  const day = useDay(date)
  const [mealPick, setMeal] = useState(null)
  const [view, setView] = useLocal('hub.view', 'host')
  const [role, setRole] = useLocal('hub.role', 'manager')
  const [page, setPage] = useState('service')
  const [booking, setBooking] = useState(null)
  const [openRes, setOpenRes] = useState(null)
  const [openTable, setOpenTable] = useState(null)
  const [notesOpen, setNotesOpen] = useState(false)
  const [roomKey, setRoomKey] = useState(null)
  const [mtab, setMtab] = useState('list')
  const [unlocked, setUnlocked] = useState(() => { try { return sessionStorage.getItem('hub.unlocked') === '1' } catch { return false } })
  const dateInput = useRef(null)

  const act = useMemo(() => actions(day.reload), [day.reload])
  const settings = day.settings || {}
  const meal = mealPick || (day.settings ? (date === today() ? currentMeal(settings) : 'dinner') : 'dinner')
  const rooms = day.floor?.rooms || []
  const roomStates = useMemo(() => Object.fromEntries(rooms.map(r => [r.key, roomState(r, { events: day.events, roomDays: day.roomDays, settings })])), [rooms, day.events, day.roomDays, settings])
  useEffect(() => { if (!roomKey && rooms.length) setRoomKey((rooms.find(r => roomStates[r.key]?.open) || rooms[0]).key) }, [rooms, roomStates, roomKey])
  useEffect(() => { if (role !== 'manager' && page === 'settings') setPage('service') }, [role, page])

  if (!day.loaded) return <div className="app"><div className="hdr"><span className="brand">Clubhouse</span></div><div className="banner">{day.error ? `Could not load: ${day.error}` : 'Loading service…'}</div></div>

  const serverOf = r => {
    if (r.server_id) return day.servers.find(s => s.id === r.server_id)
    const sec = day.sections.find(s => s.room === r.room && s.meal === r.meal)
    return sec ? day.servers.find(s => s.id === sec.server_id) : null
  }
  const roleLabel = ROLES.find(r => r.key === role)?.label
  const ctx = {
    ...day, date, meal, settings, rooms, roomStates, role, serverOf, user: `Test: ${roleLabel}`,
    reservations: day.reservations, tableState: day.tableState, types: day.floor.types,
  }
  const mealRes = day.reservations.filter(r => r.meal === meal)
  const closed = closedReason(date, settings)
  const room = rooms.find(r => r.key === roomKey) || rooms[0]
  const covers = mealRes.filter(r => !['cancelled', 'no_show'].includes(r.status)).reduce((a, r) => a + r.party_size, 0)
  const openResRow = openRes && day.reservations.find(r => r.id === openRes)

  if (settings.lockScreen && !unlocked) return <Lock settings={settings} onOpen={() => { setUnlocked(true); try { sessionStorage.setItem('hub.unlocked', '1') } catch { /* off */ } }} />

  const pillProps = { diners: day.diners, people: day.people, rooms, serverOf, date, onOpen: r => setOpenRes(r.id) }
  const onTable = (t, s) => setOpenTable({ room: room.key, table: t.id })
  const tableRow = openTable && rooms.find(r => r.key === openTable.room)?.tables.find(t => t.id === openTable.table)

  return (
    <div className="app">
      <header className="hdr">
        <span className="brand">Clubhouse</span>
        <button className="hbtn icon" onClick={() => setDate(addDays(date, -1))} aria-label="Previous day">‹</button>
        <button className="hbtn datebtn" onClick={() => dateInput.current?.showPicker?.() ?? dateInput.current?.click()}>{date === today() ? 'Today' : fmtDate(date)}</button>
        <input ref={dateInput} type="date" value={date} onChange={e => e.target.value && setDate(e.target.value)} style={{ position: 'absolute', opacity: 0, pointerEvents: 'none', width: 0 }} tabIndex={-1} aria-hidden="true" />
        <button className="hbtn icon" onClick={() => setDate(addDays(date, 1))} aria-label="Next day">›</button>
        {date !== today() && <button className="hbtn hide-sm" onClick={() => setDate(today())}>Today</button>}
        <div className="seg" role="group" aria-label="Service">
          {['lunch', 'dinner'].map(m => <button key={m} className={meal === m ? 'on' : ''} onClick={() => setMeal(m)}>{m === 'lunch' ? 'Lunch' : 'Dinner'}</button>)}
        </div>
        <span className="grow" />
        <div className="seg hide-sm" role="group" aria-label="View">
          {VIEWS.map(v => <button key={v.key} className={view === v.key && page === 'service' ? 'on' : ''} onClick={() => { setView(v.key); setPage('service') }}>{v.label}</button>)}
        </div>
        <label className="testas"><span className="hide-sm">Test as</span>
          <select className="hbtn" value={role} onChange={e => setRole(e.target.value)} aria-label="Test as">
            {ROLES.map(r => <option key={r.key} value={r.key} style={{ color: '#1C1008' }}>{r.label}</option>)}
          </select>
        </label>
        {can(role, 'settings') && <button className={'hbtn' + (page === 'settings' ? ' on' : '')} onClick={() => setPage(page === 'settings' ? 'service' : 'settings')} aria-label="Settings"><span className="hide-sm">Settings</span><span className="show-sm">⚙</span></button>}
      </header>

      {(closed || day.events.length > 0 || day.notes.length > 0 || day.error) && page === 'service' && (
        <div className={'banner' + (closed || day.error ? ' alert' : '')}>
          {day.error && <span>Connection problem: {day.error}</span>}
          {closed && <b>{closed}</b>}
          {day.events.map(e => <span key={e.id}><b>Event:</b> {e.name} ({e.rooms.map(k => rooms.find(r => r.key === k)?.name).filter(Boolean).join(', ')})</span>)}
          {day.notes.length > 0 && <button className="btn sm" onClick={() => setNotesOpen(true)}>{day.notes.length === 1 ? day.notes[0].title || 'Day note' : `${day.notes.length} day notes`}</button>}
        </div>
      )}

      {page === 'settings' ? <SettingsPage ctx={ctx} act={act} onClose={() => setPage('service')} /> : (
        <>
          <div className="mobtabs top">
            {VIEWS.map(v => <button key={v.key} className={view === v.key ? 'on' : ''} onClick={() => setView(v.key)}>{v.label.split(' ')[0]}</button>)}
          </div>
          {view === 'kitchen' && <div className="body"><KitchenView ctx={ctx} act={act} onOpen={r => setOpenRes(r.id)} /></div>}
          {view === 'somm' && <div className="body"><SommView ctx={ctx} act={act} onOpen={r => setOpenRes(r.id)} /></div>}
          {view === 'host' && (
            <div className={`body m-${mtab}`}>
              <section className="listcol">
                <div className="listtools">
                  {can(role, 'book') && <button className="btn primary" onClick={() => setBooking({ mode: 'reservation' })}>Reservation</button>}
                  {date === today() && <button className="btn" onClick={() => setBooking({ mode: 'walkin', initial: { room: room?.key } })}>Walk-in</button>}
                  {date === today() && <button className="btn" onClick={() => setBooking({ mode: 'waitlist' })}>Waitlist</button>}
                  <span style={{ flex: 1 }} />
                  {day.notes.length === 0 && can(role, 'book') && <button className="btn" onClick={() => setNotesOpen(true)}>Note</button>}
                  <button className="btn hide-sm" onClick={() => window.print()}>Print</button>
                </div>
                <ResList reservations={mealRes} {...pillProps} />
              </section>
              <section className="floorcol">
                <div className="roomtabs" role="tablist">
                  {rooms.map(r => (
                    <button key={r.key} role="tab" aria-selected={r.key === room?.key} className={'roomtab' + (r.key === room?.key ? ' on' : '')} onClick={() => setRoomKey(r.key)}>
                      <span className={'dot' + (roomStates[r.key]?.open ? '' : ' off')} />{r.name}
                    </button>
                  ))}
                </div>
                <div className="floorwrap">
                  {room && <FloorMap room={room} state={roomStates[room.key]} ctx={ctx} types={day.floor.types} onTable={onTable} highlight={openResRow?.room === room.key ? openResRow.tables : []} />}
                  {room && !roomStates[room.key]?.open && <div className="closedmsg">{room.name} closed · {roomStates[room.key].reason}</div>}
                </div>
                <div className="floorbar">
                  <Legend />
                  <span style={{ marginLeft: 'auto' }}>{mealRes.filter(r => !['cancelled', 'no_show'].includes(r.status)).length} parties · {covers} covers</span>
                </div>
              </section>
              <PrintSheet date={date} meal={meal} list={mealRes.filter(r => !['cancelled', 'no_show'].includes(r.status))} rooms={rooms} serverOf={serverOf} />
            </div>
          )}
          {view === 'host' && (
            <div className="mobtabs">
              <button className={mtab === 'list' ? 'on' : ''} onClick={() => setMtab('list')}>List</button>
              <button className={mtab === 'floor' ? 'on' : ''} onClick={() => setMtab('floor')}>Floor</button>
            </div>
          )}
        </>
      )}

      {booking && <BookingSheet {...booking} ctx={ctx} act={act} onClose={() => setBooking(null)} onSaved={r => { setBooking(null); if (r.service_date !== date) setDate(r.service_date) }} />}
      {openResRow && <ReservationSheet key={openResRow.id + openResRow.status} r={openResRow} ctx={ctx} act={act} onClose={() => setOpenRes(null)} onEdit={r => { setOpenRes(null); setBooking({ mode: r.kind, initial: r }) }} />}
      {tableRow && (() => {
        const rm = rooms.find(r => r.key === openTable.room)
        const s = tableStatus(rm.key, tableRow.id, { ...ctx, roomOpen: roomStates[rm.key]?.open })
        return <TableSheet room={rm} table={tableRow} s={s} ctx={ctx} act={act} onClose={() => setOpenTable(null)}
          onOpenRes={r => { setOpenTable(null); setOpenRes(r.id) }}
          onWalkin={(rm2, t) => { setOpenTable(null); setBooking({ mode: 'walkin', initial: { room: rm2.key, tables: [t.id], party_size: Math.min(t.seats || 2, 4) } }) }} />
      })()}
      {notesOpen && <NotesSheet date={date} notes={day.notes} act={act} role={role} onClose={() => setNotesOpen(false)} />}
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
          <tr key={r.id}>{[fmtTime(r.time), r.name, r.party_size, rooms.find(x => x.key === r.room)?.name || '', r.tables.join(' + '), serverOf(r)?.name || '', r.notes].map((v, i) => <td key={i} style={{ borderBottom: '1px solid #ddd', padding: '4px 6px' }}>{v}</td>)}</tr>
        ))}</tbody>
      </table>
    </div>
  )
}
