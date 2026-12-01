import { WAITING_AREAS } from './Sheets.jsx'
import { DIET_DEFAULTS } from './lib/rules.js'
import { useState } from 'react'
import { Field, Opts, Switch } from './ui.jsx'
import { PersonPicker } from './People.jsx'
import { PersonSheet } from './Sheets.jsx'
import { ImportPanel } from './Import.jsx'
import { res, must } from './lib/supabase.js'
import { fmtDate } from './lib/time.js'

const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const WDL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const MO = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const SRV_COLORS = ['#7B3418', '#3A6B35', '#8B6914', '#1A4A6A', '#7A2A5A', '#2A5A4A', '#5A3018', '#3A4A6A']

export function SettingsPage({ ctx, act, onClose }) {
  const { settings, rooms, roomStates, date, meal, servers, sections } = ctx
  const [s, setS] = useState(() => JSON.parse(JSON.stringify(settings)))
  const [saved, setSaved] = useState('')
  const [person, setPerson] = useState(null)
  const [extraWd, setExtraWd] = useState([])
  const set = patch => { setS(x => ({ ...x, ...patch })); setSaved('') }
  const caps = s.caps || {}
  const setCaps = patch => set({ caps: { ...caps, ...patch } })
  const num = v => (v === '' ? null : Math.max(0, parseInt(v, 10) || 0))

  // seasonal: { month: [weekdays] } shown as weekday -> months
  const seasonal = s.seasonalClosedWeekdays || {}
  const byWd = {}
  Object.entries(seasonal).forEach(([m, wds]) => wds.forEach(w => { (byWd[w] = byWd[w] || []).push(Number(m)) }))
  const setSeasonal = (wd, months) => {
    const next = {}
    Object.entries({ ...byWd, [wd]: months }).forEach(([w, ms]) => ms.forEach(m => { (next[m] = next[m] || []).push(Number(w)) }))
    set({ seasonalClosedWeekdays: next })
  }

  const save = async () => {
    try { await must(res.from('settings').update({ data: s }).eq('id', 1)); setSaved('Saved.'); ctx.reloadStatic() } catch (e) { setSaved(e.message) }
  }

  return (
    <div className="page">
      <div className="pageinner">
        <div className="row" style={{ marginBottom: 14 }}>
          <h1 style={{ fontSize: 24 }}>Settings</h1>
          <span style={{ marginLeft: 'auto' }} className="note">{saved}</span>
          <button className="btn" onClick={onClose}>Back to service</button>
          <button className="btn primary" onClick={save}>Save settings</button>
        </div>

        <div className="panel">
          <h3>Service hours</h3>
          <div className="grid3">
            <Field label="Lunch from"><input className="in" type="time" value={s.lunchStart} onChange={e => set({ lunchStart: e.target.value })} /></Field>
            <Field label="Sunday lunch from"><input className="in" type="time" value={s.lunchStartSunday} onChange={e => set({ lunchStartSunday: e.target.value })} /></Field>
            <Field label="Dinner from"><input className="in" type="time" value={s.dinnerStart} onChange={e => set({ dinnerStart: e.target.value })} /></Field>
            <Field label="Last seating"><input className="in" type="time" value={s.lastSeating} onChange={e => set({ lastSeating: e.target.value })} /></Field>
            <Field label="Booking interval (minutes)"><input className="in" type="number" min="5" step="5" value={s.slotMinutes} onChange={e => set({ slotMinutes: num(e.target.value) || 15 })} /></Field>
          </div>
          <div className="toggle" style={{ marginTop: 10 }}><span>24-hour clock</span><Switch on={!!s.clock24} label="24-hour clock" onChange={v => set({ clock24: v })} /></div>
          <Field label="Dietary list"><ListEditor value={s.dietaryList?.length ? s.dietaryList : DIET_DEFAULTS} onChange={v => set({ dietaryList: v })} label="dietary item" /></Field>
          <Field label="Waiting areas"><input className="in" key={(s.waitingAreas || WAITING_AREAS).join('|')} defaultValue={(s.waitingAreas || WAITING_AREAS).join(', ')}
            onBlur={e => set({ waitingAreas: e.target.value.split(',').map(x => x.trim()).filter(Boolean) })} aria-label="Waiting areas" /></Field>
        </div>

        <div className="panel">
          <h3>Closed days</h3>
          <div className="stack">
            <Field label="Every week"><Opts multi value={s.closedWeekdays || []} onChange={v => set({ closedWeekdays: v })} options={WD.map((d, i) => ({ value: i, label: d }))} /></Field>
            <Field label="Whole months"><Opts multi value={s.closedMonths || []} onChange={v => set({ closedMonths: v })} options={MO.map((m, i) => ({ value: i + 1, label: m }))} /></Field>
            {WD.map((d, i) => (s.closedWeekdays || []).includes(i) || !(byWd[i] || extraWd.includes(i)) ? null : (
              <Field key={d} label={`${WDL[i]}s also closed in`}><Opts multi value={byWd[i] || []} onChange={v => setSeasonal(i, v)} options={MO.map((m, j) => ({ value: j + 1, label: m }))} /></Field>
            ))}
            <div className="row">
              <select className="in" style={{ maxWidth: 260 }} value="" aria-label="Add a seasonal closure" onChange={e => e.target.value !== '' && setExtraWd([...extraWd, Number(e.target.value)])}>
                <option value="">Add a seasonal closure…</option>
                {WDL.map((d, i) => (s.closedWeekdays || []).includes(i) || byWd[i] || extraWd.includes(i) ? null : <option key={d} value={i}>{d}s</option>)}
              </select>
            </div>
          </div>
        </div>

        <div className="panel">
          <h3>Rooms</h3>
          <Field label="Closed unless opened for the day"><Opts multi value={s.roomsClosedByDefault || []} onChange={v => set({ roomsClosedByDefault: v })} options={rooms.map(r => ({ value: r.key, label: r.name }))} /></Field>
          <div style={{ marginTop: 12 }}>
            <span className="lbl">{fmtDate(date)}</span>
            {rooms.map(r => {
              const st = roomStates[r.key]
              return (
                <div className="toggle" key={r.key}>
                  <span>{r.name} <span className="note">{st.open ? 'Open' : st.reason}</span></span>
                  <span className="row">
                    {st.override && <button className="btn sm" onClick={() => act.setRoomDay(date, r.key, null)}>Reset</button>}
                    {!st.event && r.tables.length > 0 && <Switch on={st.open} label={`${r.name} open`} onChange={v => act.setRoomDay(date, r.key, v)} />}
                  </span>
                </div>
              )
            })}
          </div>
        </div>

        <div className="panel">
          <h3>Pacing</h3>
          <div className="stack">
            <Field label="When a time is full"><Opts value={caps.mode || 'soft'} onChange={v => setCaps({ mode: v })} options={[{ value: 'soft', label: 'Warn, allow booking' }, { value: 'hard', label: 'Block, manager PIN to book' }]} /></Field>
            <div className="grid3">
              <Field label="Window (minutes)"><input className="in" type="number" min="15" step="15" value={caps.windowMinutes ?? 30} onChange={e => setCaps({ windowMinutes: num(e.target.value) || 30 })} /></Field>
              <Field label="Max covers"><input className="in" type="number" value={caps.covers ?? ''} onChange={e => setCaps({ covers: num(e.target.value) })} /></Field>
              <Field label="Max tables"><input className="in" type="number" value={caps.tables ?? ''} onChange={e => setCaps({ tables: num(e.target.value) })} /></Field>
            </div>
            {rooms.map(r => {
              const pr = (caps.perRoom || {})[r.key] || {}
              const setPr = patch => setCaps({ perRoom: { ...(caps.perRoom || {}), [r.key]: { ...pr, ...patch } } })
              return (
                <div className="grid3" key={r.key}>
                  <div style={{ alignSelf: 'end', paddingBottom: 9 }}>{r.name}</div>
                  <Field label="Max covers"><input className="in" type="number" value={pr.covers ?? ''} onChange={e => setPr({ covers: num(e.target.value) })} /></Field>
                  <Field label="Max tables"><input className="in" type="number" value={pr.tables ?? ''} onChange={e => setPr({ tables: num(e.target.value) })} /></Field>
                </div>
              )
            })}
          </div>
        </div>

        <div className="panel">
          <h3>Large parties and approvals</h3>
          <div className="grid3">
            <Field label="Largest party without approval"><input className="in" type="number" value={s.maxParty} onChange={e => set({ maxParty: num(e.target.value) || 12 })} /></Field>
            <Field label="Manager PIN"><input className="in" inputMode="numeric" value={s.managerPin} onChange={e => set({ managerPin: e.target.value.replace(/\D/g, '') })} /></Field>
            <Field label="Event requests go to"><input className="in" type="email" value={s.eventRequestEmail} onChange={e => set({ eventRequestEmail: e.target.value })} /></Field>
          </div>
        </div>

        <div className="panel">
          <h3>Turn times</h3>
          <div className="toggle"><span>Show expected finish times</span><Switch on={s.turnTimes?.enabled} label="Turn times" onChange={v => set({ turnTimes: { ...s.turnTimes, enabled: v } })} /></div>
          {s.turnTimes?.enabled && (
            <div className="grid3" style={{ marginTop: 8 }}>
              {Object.entries(s.turnTimes.minutes || {}).map(([k, v]) => (
                <Field key={k} label={`Parties of ${k}+ (minutes)`}><input className="in" type="number" value={v} onChange={e => set({ turnTimes: { ...s.turnTimes, minutes: { ...s.turnTimes.minutes, [k]: num(e.target.value) || 0 } } })} /></Field>
              ))}
            </div>
          )}
        </div>

        <div className="panel">
          <h3>Host stand</h3>
          <div className="toggle"><span>Lock screen (manager PIN to unlock)</span><Switch on={s.lockScreen} label="Lock screen" onChange={v => set({ lockScreen: v })} /></div>
        </div>

        <Servers servers={servers} sections={sections} rooms={rooms} date={date} meal={meal} act={act} reload={ctx.reloadStatic} />

        <ImportPanel onDone={() => ctx.reload()} />

        <div className="panel">
          <h3>Guest book</h3>
          <div className="row" style={{ alignItems: 'flex-start' }}>
            <div style={{ flex: 1 }}><PersonPicker onPick={p => setPerson(p)} placeholder="Find a member or guest" /></div>
            <button className="btn" onClick={() => setPerson({ first_name: '', last_name: '', status: 'member' })}>New entry</button>
          </div>
        </div>
      </div>
      {person && <PersonSheet person={person} rooms={rooms} onClose={() => setPerson(null)} onSaved={() => ctx.reload()} />}
    </div>
  )
}

function Servers({ servers, sections, rooms, date, meal, act, reload }) {
  const [name, setName] = useState('')
  const add = async () => {
    const n = name.trim(); if (!n) return
    const initials = n.split(/\s+/).map(w => w[0]).join('').slice(0, 3).toUpperCase()
    await must(res.from('servers').insert({ name: n, initials, color_idx: servers.length % SRV_COLORS.length }))
    setName(''); reload()
  }
  const active = servers.filter(s => s.active)
  return (
    <div className="panel">
      <h3>Servers and sections</h3>
      <div className="stack">
        <div className="opts">
          {servers.map(s => (
            <button key={s.id} className={'opt' + (s.active ? '' : ' ')} style={s.active ? { borderColor: SRV_COLORS[s.color_idx % 8] } : { opacity: .45 }}
              onClick={async () => { await must(res.from('servers').update({ active: !s.active }).eq('id', s.id)); reload() }}
              aria-pressed={s.active}>{s.name}{s.active ? '' : ' (off)'}</button>
          ))}
        </div>
        <div className="row"><input className="in" style={{ maxWidth: 260 }} placeholder="Server name" aria-label="Server name" value={name} onChange={e => setName(e.target.value)} onKeyDown={e => e.key === 'Enter' && add()} /><button className="btn" onClick={add}>Add server</button></div>
        <span className="lbl" style={{ marginTop: 6 }}>Sections for {fmtDate(date)}, {meal}</span>
        {rooms.map(r => {
          const cur = sections.find(x => x.room === r.key && x.meal === meal)?.server_id || ''
          return (
            <div className="toggle" key={r.key}>
              <span>{r.name}</span>
              <select className="in" style={{ maxWidth: 220 }} value={cur} onChange={e => act.setSection(date, meal, r.key, e.target.value || null)} aria-label={`${r.name} server`}>
                <option value="">No server</option>
                {active.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </div>
          )
        })}
      </div>
    </div>
  )
}

// Chips with remove, plus an add field. Used for the dietary list.
function ListEditor({ value, onChange, label }) {
  const [t, setT] = useState('')
  const add = () => { const v = t.trim(); if (v && !value.some(x => x.toLowerCase() === v.toLowerCase())) onChange([...value, v]); setT('') }
  return (
    <div className="listed">
      <div className="dietchips">{value.map(v => <span key={v} className="dchip d-plain">{v}<button className="dx" aria-label={`Remove ${v}`} onClick={() => onChange(value.filter(x => x !== v))}>×</button></span>)}</div>
      <div className="row" style={{ gap: 6, marginTop: 6 }}>
        <input className="in" value={t} aria-label={`New ${label}`} onChange={e => setT(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') add() }} />
        <button className="btn" disabled={!t.trim()} onClick={add}>Add</button>
      </div>
    </div>
  )
}
