// Manager panel for the day on screen: who's on, which server has each room, which rooms are open.
import { useEffect, useState } from 'react'
import { Sheet, Switch } from './ui.jsx'
import { fmtDate, today } from './lib/time.js'

export function TonightSheet({ ctx, act, onClose }) {
  const { date, meal, rooms, roomStates, servers, onShift, sections } = ctx
  const roster = servers.filter(s => s.active !== false)
  const [on, setOn] = useState(onShift)
  useEffect(() => { setOn(onShift) }, [onShift])
  const toggle = (id, v) => { setOn(x => (v ? [...x, id] : x.filter(y => y !== id))); act.setOnShift(date, id, v) }
  const onList = roster.filter(s => on.includes(s.id))
  const title = date === today() ? 'Tonight' : fmtDate(date, { weekday: 'long', month: 'short', day: 'numeric' })
  const live = rooms.filter(r => r.tables.length)
  return (
    <Sheet title={title} onClose={onClose}>
      <div className="stack">
        <div>
          <span className="lbl">Servers on</span>
          <div className="onlist">
            {roster.map(s => {
              const isOn = on.includes(s.id)
              return (
                <label key={s.id} className={'onrow' + (isOn ? ' on' : '')}>
                  <input type="checkbox" checked={isOn} onChange={e => toggle(s.id, e.target.checked)} />
                  <span className="srvdot">{s.initials}</span>{s.name}
                </label>
              )
            })}
            {!roster.length && <div className="empty">No servers on the roster yet.</div>}
          </div>
        </div>
        {onList.length > 0 && (
          <div>
            <span className="lbl">Sections · {meal === 'lunch' ? 'Lunch' : 'Dinner'}</span>
            {live.map(r => {
              const cur = sections.find(x => x.room === r.key && x.meal === meal)?.server_id || ''
              return (
                <div className="toggle" key={r.key}>
                  <span>{r.name}</span>
                  <select className="in" style={{ maxWidth: 220 }} value={cur} onChange={e => act.setSection(date, meal, r.key, e.target.value || null)} aria-label={`${r.name} server`}>
                    <option value="">No server</option>
                    {onList.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                </div>
              )
            })}
          </div>
        )}
        <div>
          <span className="lbl">Rooms</span>
          {live.map(r => {
            const st = roomStates[r.key]
            return (
              <div className="toggle" key={r.key}>
                <span>{r.name} {!st.open && <span className="note">{st.reason}</span>}</span>
                <span className="row">
                  {st.override && <button className="btn sm" onClick={() => act.setRoomDay(date, r.key, null)}>Reset</button>}
                  {!st.event && <Switch on={st.open} label={`${r.name} open`} onChange={v => act.setRoomDay(date, r.key, v)} />}
                </span>
              </div>
            )
          })}
        </div>
      </div>
    </Sheet>
  )
}
