// Today Settings: one panel for the day on screen. Servers and sections, room blocks (all day or for a time), day notes.
// Each part folds; only the headers show until one is opened.
import { useEffect, useState } from 'react'
import { Sheet, PinSheet } from './ui.jsx'
import { TimeField } from './Wheel.jsx'
import { NotesBody } from './Sheets.jsx'
import { can } from './lib/service.js'
import { fmtDate, fmtTime, today } from './lib/time.js'

export const daySettingsLabel = date => (date === today() ? 'Today Settings' : 'Day Settings')

export function TodaySheet({ ctx, act, onClose, start }) {
  const { date, role, settings } = ctx
  const [unlocked, setUnlocked] = useState(can(role, 'override'))
  const staff = can(role, 'personal')
  const [open, setOpen] = useState(start || (staff ? 'servers' : 'rooms'))
  if (!unlocked) return <PinSheet settings={settings} title={daySettingsLabel(date)} reason="Enter PIN" onClose={onClose} onOk={() => setUnlocked(true)} />
  const fold = k => setOpen(open === k ? null : k)
  const blocked = ctx.roomDays.filter(r => !r.open).length
  return (
    <Sheet title={daySettingsLabel(date)} sub={fmtDate(date, { weekday: 'long', month: 'long', day: 'numeric' })} onClose={onClose}>
      <div className="daysets">
        {staff && <Part k="servers" title="Servers" count={ctx.onShift.length} open={open} fold={fold}><Servers ctx={ctx} act={act} /></Part>}
        <Part k="rooms" title="Rooms" count={blocked} open={open} fold={fold}><Rooms ctx={ctx} act={act} /></Part>
        <Part k="notes" title="Notes" count={ctx.notes.length} open={open} fold={fold}><NotesBody date={date} notes={ctx.notes} act={act} /></Part>
      </div>
    </Sheet>
  )
}

function Part({ k, title, count, open, fold, children }) {
  const on = open === k
  return (
    <section className={'dset' + (on ? ' open' : '')}>
      <button type="button" className="dsethd" aria-expanded={on} onClick={() => fold(k)}>
        <span>{title}</span>{count > 0 && <i className="dsetn">{count}</i>}<b className="dchev">{on ? '▴' : '▾'}</b>
      </button>
      {on && <div className="dsetbody">{children}</div>}
    </section>
  )
}

function Servers({ ctx, act }) {
  const { date, meal, rooms, servers, onShift, dayServers = [], sections } = ctx
  // Today's list: who 7shifts has on (or a manager took off), plus one-offs added for today.
  const roster = servers.filter(s => s.active !== false && (dayServers.includes(s.id) || s.oneoff_date === date))
  const [add, setAdd] = useState('')
  const addOne = async () => { const n = add.trim(); if (!n) return; setAdd(''); await act.addOneOff(date, n, servers.length) }
  const [on, setOn] = useState(onShift)
  useEffect(() => { setOn(onShift) }, [onShift])
  const toggle = (id, v) => { setOn(x => (v ? [...x, id] : x.filter(y => y !== id))); act.setOnShift(date, id, v) }
  const onList = roster.filter(s => on.includes(s.id))
  const live = rooms.filter(r => r.tables.length && (!r.more || ctx.roomStates?.[r.key]?.open))
  return (
    <div className="stack">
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
        {!roster.length && <div className="empty">No servers scheduled</div>}
      </div>
      <div className="row" style={{ gap: 6 }}>
        <input className="in" style={{ maxWidth: 240 }} placeholder="Name" aria-label="Add a server for today" value={add} onChange={e => setAdd(e.target.value)} onKeyDown={e => e.key === 'Enter' && addOne()} />
        <button className="btn" disabled={!add.trim()} onClick={addOne}>Add for today</button>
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
    </div>
  )
}

// Each room: open, closed all day, or closed for a time. Event rooms show the event and stay as they are.
const hm5 = t => (t ? String(t).slice(0, 5) : '')
function Rooms({ ctx, act }) {
  const { date, rooms, roomDays, roomStates, settings } = ctx
  // Rarely used spaces stay out of the list until opened for the day from More spaces.
  const live = rooms.filter(r => r.tables.length && (!r.more || roomDays.some(x => x.room === r.key && x.open)))
  const more = rooms.filter(r => r.tables.length && r.more && !live.includes(r))
  return (
    <div className="stack">
      {!!more.length && (
        <select className="in" style={{ maxWidth: 220 }} value="" onChange={e => e.target.value && act.setRoomDay(date, e.target.value, true)} aria-label="More spaces">
          <option value="">More spaces</option>
          {more.map(r => <option key={r.key} value={r.key}>{r.name}</option>)}
        </select>
      )}
      {live.map(r => {
        const st = roomStates[r.key] || {}
        const o = roomDays.find(x => x.room === r.key)
        const byDefault = r.more || (settings.roomsClosedByDefault || []).includes(r.key)
        const mode = !o ? 'default' : o.open ? 'open' : o.start_time && o.end_time ? 'time' : 'closed'
        const set = v => {
          if (v === 'default') return act.setRoomDay(date, r.key, null)
          if (v === 'open') return act.setRoomDay(date, r.key, true)
          if (v === 'closed') return act.setRoomDay(date, r.key, false)
          return act.setRoomDay(date, r.key, false, o?.start_time ? hm5(o.start_time) : '17:00', o?.end_time ? hm5(o.end_time) : '21:00')
        }
        return (
          <div className="roomset" key={r.key}>
            <div className="toggle">
              <span>{r.name}{st.event && <span className="note"> {st.event.name}</span>}</span>
              {!st.event && (
                <select className="in" style={{ maxWidth: 200 }} value={mode} onChange={e => set(e.target.value)} aria-label={`${r.name} today`}>
                  <option value="default">{byDefault ? 'Closed (usual)' : 'Open (usual)'}</option>
                  {byDefault && <option value="open">Open</option>}
                  <option value="closed">Closed all day</option>
                  <option value="time">Closed for a time</option>
                </select>
              )}
            </div>
            {mode === 'time' && !st.event && (
              <div className="roomtime">
                <TimeField label={`${r.name} closes`} value={hm5(o.start_time)} onChange={v => v && act.setRoomDay(date, r.key, false, v, hm5(o.end_time))} />
                <span>to</span>
                <TimeField label={`${r.name} reopens`} value={hm5(o.end_time)} onChange={v => v && act.setRoomDay(date, r.key, false, hm5(o.start_time), v)} />
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

export const blockText = o => (o.start_time && o.end_time ? `Closed ${fmtTime(hm5(o.start_time))} to ${fmtTime(hm5(o.end_time))}` : 'Closed today')
