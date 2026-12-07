// Settings: collapsed sections, one open at a time, each with a one-line summary.
import { useState } from 'react'
import { Field, Opts, Switch, MultiPick, SaveAsk } from './ui.jsx'
import { useUnsaved, registerResolver, dropLeft } from './lib/unsaved.js'
import { ImportPanel } from './Import.jsx'
import { WAITING_AREAS } from './Sheets.jsx'
import { DIET_DEFAULTS } from './lib/rules.js'
import { res, must } from './lib/supabase.js'
import { fmtTime } from './lib/time.js'

const WDL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const MO = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const MOL = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const WD_OPTS = WDL.map((d, i) => ({ value: i, label: d }))
const MO_OPTS = MOL.map((m, i) => ({ value: i + 1, label: m }))

registerResolver('res-settings', {
  save: e => must(res.from('settings').update({ data: e.data }).eq('id', 1)),
  discard: () => {},
})

export function SettingsPage({ ctx, act, onClose }) {
  const { settings, rooms, servers } = ctx
  const [s, setS] = useState(() => JSON.parse(JSON.stringify(settings)))
  const [saved, setSaved] = useState('')
  const [base, setBase] = useState(() => JSON.stringify(settings))
  const [askLeave, setAskLeave] = useState(false)
  const dirty = JSON.stringify(s) !== base
  const [open, setOpen] = useState(null)
  const [extraWd, setExtraWd] = useState([])
  const [roomLimits, setRoomLimits] = useState(false)
  const set = patch => { setS(x => ({ ...x, ...patch })); setSaved('') }
  const caps = s.caps || {}
  const setCaps = patch => set({ caps: { ...caps, ...patch } })
  const num = v => (v === '' ? null : Math.max(0, parseInt(v, 10) || 0))

  // seasonal: { month: [weekdays] } edited as weekday -> months
  const seasonal = s.seasonalClosedWeekdays || {}
  const byWd = {}
  Object.entries(seasonal).forEach(([m, wds]) => wds.forEach(w => { (byWd[w] = byWd[w] || []).push(Number(m)) }))
  const setSeasonal = (wd, months) => {
    const next = {}
    Object.entries({ ...byWd, [wd]: months }).forEach(([w, ms]) => ms.forEach(m => { (next[m] = next[m] || []).push(Number(w)) }))
    set({ seasonalClosedWeekdays: next })
  }
  const save = async () => {
    try { await must(res.from('settings').update({ data: s }).eq('id', 1)); setBase(JSON.stringify(s)); dropLeft(['res-settings']); setSaved('Saved.'); ctx.reloadStatic() } catch (e) { setSaved(e.message); throw e }
  }
  useUnsaved('res-settings', { dirty: () => dirty, save, stash: () => ({ id: 'res-settings', kind: 'res-settings', label: 'Reservations settings', data: s }) })
  const back = () => (dirty ? setAskLeave(true) : onClose())

  const closedWd = s.closedWeekdays || [], closedMo = s.closedMonths || []
  const seasonalWds = WDL.map((_, i) => i).filter(i => !closedWd.includes(i) && (byWd[i] || extraWd.includes(i)))
  const diet = s.dietaryList?.length ? s.dietaryList : DIET_DEFAULTS
  const areas = s.waitingAreas?.length ? s.waitingAreas : WAITING_AREAS
  const roster = servers.filter(x => x.active !== false)
  const roomName = k => rooms.find(r => r.key === k)?.name || k

  const sections = [
    { key: 'hours', title: 'Service hours',
      summary: `Lunch ${fmtTime(s.lunchStart)} · Dinner ${fmtTime(s.dinnerStart)} · Last seating ${fmtTime(s.lastSeating)}`,
      body: (
        <div className="grid3">
          <Field label="Lunch from"><input className="in" type="time" value={s.lunchStart} onChange={e => set({ lunchStart: e.target.value })} /></Field>
          <Field label="Sunday lunch from"><input className="in" type="time" value={s.lunchStartSunday} onChange={e => set({ lunchStartSunday: e.target.value })} /></Field>
          <Field label="Dinner from"><input className="in" type="time" value={s.dinnerStart} onChange={e => set({ dinnerStart: e.target.value })} /></Field>
          <Field label="Last seating"><input className="in" type="time" value={s.lastSeating} onChange={e => set({ lastSeating: e.target.value })} /></Field>
          <Field label="Booking interval (minutes)"><input className="in" type="number" min="5" step="5" value={s.slotMinutes} onChange={e => set({ slotMinutes: num(e.target.value) || 15 })} /></Field>
        </div>
      ) },
    { key: 'closed', title: 'Closed days',
      summary: [closedWd.map(i => WDL[i] + 's').join(', '), closedMo.map(m => MO[m - 1]).join(', '), Object.keys(byWd).length ? 'seasonal closures' : '', (s.roomsClosedByDefault || []).length ? `${(s.roomsClosedByDefault || []).map(roomName).join(', ')} closed unless opened` : ''].filter(Boolean).join(' · ') || 'Open every day',
      body: (
        <div className="stack">
          <div className="grid2">
            <Field label="Every week"><MultiPick label="Closed every week" value={closedWd} options={WD_OPTS} onChange={v => set({ closedWeekdays: v })} /></Field>
            <Field label="Whole months"><MultiPick label="Closed whole months" value={closedMo} options={MO_OPTS} onChange={v => set({ closedMonths: v })} /></Field>
          </div>
          {seasonalWds.map(i => (
            <Field key={i} label={`${WDL[i]}s also closed in`}><MultiPick label={`${WDL[i]}s closed in`} value={byWd[i] || []} options={MO_OPTS} onChange={v => setSeasonal(i, v)} /></Field>
          ))}
          <select className="in" style={{ maxWidth: 260 }} value="" aria-label="Add a seasonal closure" onChange={e => e.target.value !== '' && setExtraWd([...extraWd, Number(e.target.value)])}>
            <option value="">Add a seasonal closure</option>
            {WDL.map((d, i) => (closedWd.includes(i) || byWd[i] || extraWd.includes(i) ? null : <option key={d} value={i}>{d}s</option>))}
          </select>
          <Field label="Rooms closed unless opened for the day"><MultiPick label="Rooms closed by default" value={s.roomsClosedByDefault || []} options={rooms.map(r => ({ value: r.key, label: r.name }))} onChange={v => set({ roomsClosedByDefault: v })} /></Field>
        </div>
      ) },
    { key: 'pacing', title: 'Pacing',
      summary: `${caps.mode === 'hard' ? 'Block' : 'Warn'} at ${caps.covers ?? '—'} covers per ${caps.windowMinutes ?? 30} min${s.turnTimes?.enabled ? ' · turn times on' : ''}`,
      body: (
        <div className="stack">
          <Field label="When a time is full"><Opts value={caps.mode || 'soft'} onChange={v => setCaps({ mode: v })} options={[{ value: 'soft', label: 'Warn, allow booking' }, { value: 'hard', label: 'Block, manager PIN to book' }]} /></Field>
          <div className="grid3">
            <Field label="Window (minutes)"><input className="in" type="number" min="15" step="15" value={caps.windowMinutes ?? 30} onChange={e => setCaps({ windowMinutes: num(e.target.value) || 30 })} /></Field>
            <Field label="Max covers"><input className="in" type="number" value={caps.covers ?? ''} onChange={e => setCaps({ covers: num(e.target.value) })} /></Field>
            <Field label="Max tables"><input className="in" type="number" value={caps.tables ?? ''} onChange={e => setCaps({ tables: num(e.target.value) })} /></Field>
          </div>
          {!roomLimits && <button className="linkbtn" style={{ alignSelf: 'flex-start' }} onClick={() => setRoomLimits(true)}>Limits by room</button>}
          {roomLimits && rooms.map(r => {
            const pr = (caps.perRoom || {})[r.key] || {}
            const setPr = patch => setCaps({ perRoom: { ...(caps.perRoom || {}), [r.key]: { ...pr, ...patch } } })
            return (
              <div className="grid3" key={r.key}>
                <div style={{ alignSelf: 'end', paddingBottom: 9, fontWeight: 600 }}>{r.name}</div>
                <Field label="Max covers"><input className="in" type="number" value={pr.covers ?? ''} onChange={e => setPr({ covers: num(e.target.value) })} /></Field>
                <Field label="Max tables"><input className="in" type="number" value={pr.tables ?? ''} onChange={e => setPr({ tables: num(e.target.value) })} /></Field>
              </div>
            )
          })}
          <div className="toggle"><span>Show expected finish times</span><Switch on={s.turnTimes?.enabled} label="Turn times" onChange={v => set({ turnTimes: { ...s.turnTimes, enabled: v } })} /></div>
          {s.turnTimes?.enabled && (
            <div className="grid3">
              {Object.entries(s.turnTimes.minutes || {}).map(([k, v]) => (
                <Field key={k} label={`Parties of ${k}+ (minutes)`}><input className="in" type="number" value={v} onChange={e => set({ turnTimes: { ...s.turnTimes, minutes: { ...s.turnTimes.minutes, [k]: num(e.target.value) || 0 } } })} /></Field>
              ))}
            </div>
          )}
        </div>
      ) },
    { key: 'approvals', title: 'Approvals',
      summary: `Parties over ${s.maxParty} need approval · Lock screen ${s.lockScreen ? 'on' : 'off'}`,
      body: (
        <div className="stack">
          <div className="grid3">
            <Field label="Largest party without approval"><input className="in" type="number" value={s.maxParty} onChange={e => set({ maxParty: num(e.target.value) || 12 })} /></Field>
            <Field label="Manager PIN"><input className="in" inputMode="numeric" value={s.managerPin} onChange={e => set({ managerPin: e.target.value.replace(/\D/g, '') })} /></Field>
            <Field label="Event requests go to"><input className="in" type="email" value={s.eventRequestEmail} onChange={e => set({ eventRequestEmail: e.target.value })} /></Field>
          </div>
          <div className="toggle"><span>Lock screen (manager PIN to unlock)</span><Switch on={s.lockScreen} label="Lock screen" onChange={v => set({ lockScreen: v })} /></div>
        </div>
      ) },
    { key: 'lists', title: 'Lists',
      summary: `${diet.length} dietary items · ${areas.length} waiting areas`,
      body: (
        <div className="stack">
          <Field label="Dietary list"><ListEditor value={diet} onChange={v => set({ dietaryList: v })} label="dietary item" /></Field>
          <Field label="Waiting areas"><ListEditor value={areas} onChange={v => set({ waitingAreas: v })} label="waiting area" /></Field>
        </div>
      ) },
    { key: 'staff', title: 'Staff',
      summary: roster.length ? `${roster.length} server${roster.length === 1 ? '' : 's'} on the roster` : 'No servers yet',
      body: <Roster servers={roster} act={act} reload={ctx.reloadStatic} /> },
    { key: 'import', title: 'Member import', summary: 'Clubessential export', body: <ImportPanel bare onDone={() => ctx.reload()} /> },
    { key: 'display', title: 'Display', summary: s.clock24 ? '24-hour clock' : '12-hour clock',
      body: <div className="toggle"><span>24-hour clock</span><Switch on={!!s.clock24} label="24-hour clock" onChange={v => set({ clock24: v })} /></div> },
  ]

  return (
    <div className="page">
      <div className="pageinner">
        <div className="row" style={{ marginBottom: 14 }}>
          <h1 style={{ fontSize: 24 }}>Settings</h1>
          <span style={{ marginLeft: 'auto' }} className="note">{saved}</span>
          <button className="btn" onClick={back}>Back to service</button>
          <button className="btn primary" onClick={() => save().catch(() => {})}>Save settings</button>
        </div>
        {askLeave && <SaveAsk onCancel={() => setAskLeave(false)} onDiscard={() => { setAskLeave(false); onClose() }} onSave={async () => { try { await save(); setAskLeave(false); onClose() } catch { setAskLeave(false) } }} />}
        <div className="setlist">
          {sections.map(x => (
            <div key={x.key} className={'setsec' + (open === x.key ? ' open' : '')}>
              <button className="sethd" aria-expanded={open === x.key} onClick={() => setOpen(open === x.key ? null : x.key)}>
                <b>{x.title}</b><span>{x.summary}</span><i>{open === x.key ? '▴' : '▾'}</i>
              </button>
              {open === x.key && <div className="setbody">{x.body}</div>}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

// The server roster: add, rename, remove. Who's on each day is picked from the main screen.
const SRV_COLORS = 8
function Roster({ servers, act, reload }) {
  const [name, setName] = useState('')
  const [editing, setEditing] = useState(null)
  const [err, setErr] = useState('')
  const initials = n => n.split(/\s+/).map(w => w[0]).join('').slice(0, 3).toUpperCase()
  const add = async () => {
    const n = name.trim(); if (!n) return
    try { await act.saveServer(null, { name: n, initials: initials(n), color_idx: servers.length % SRV_COLORS, active: true }); setName(''); reload() } catch (e) { setErr(e.message) }
  }
  const rename = async (s, n) => {
    n = n.trim(); setEditing(null)
    if (!n || n === s.name) return
    try { await act.saveServer(s.id, { name: n, initials: initials(n) }); reload() } catch (e) { setErr(e.message) }
  }
  const remove = async s => { try { await act.saveServer(s.id, { active: false }); reload() } catch (e) { setErr(e.message) } }
  return (
    <div className="stack">
      <div className="roster">
        {servers.map(s => (
          <div key={s.id} className="rosterrow">
            <span className="srvdot">{s.initials}</span>
            {editing === s.id
              ? <input className="in" autoFocus defaultValue={s.name} aria-label={`Rename ${s.name}`} onBlur={e => rename(s, e.target.value)} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') setEditing(null) }} />
              : <button className="rname" onClick={() => setEditing(s.id)}>{s.name}</button>}
            <button className="x" aria-label={`Remove ${s.name}`} onClick={() => remove(s)}>×</button>
          </div>
        ))}
      </div>
      <div className="row" style={{ gap: 6 }}>
        <input className="in" style={{ maxWidth: 280 }} aria-label="New server name" value={name} onChange={e => setName(e.target.value)} onKeyDown={e => e.key === 'Enter' && add()} />
        <button className="btn" disabled={!name.trim()} onClick={add}>Add server</button>
      </div>
      {err && <div className="err">{err}</div>}
    </div>
  )
}

// Chips with remove, plus an add field.
function ListEditor({ value, onChange, label }) {
  const [t, setT] = useState('')
  const add = () => { const v = t.trim(); if (v && !value.some(x => x.toLowerCase() === v.toLowerCase())) onChange([...value, v]); setT('') }
  return (
    <div className="listed">
      <div className="dietchips">{value.map(v => <span key={v} className="dchip d-plain">{v}<button className="dx" aria-label={`Remove ${v}`} onClick={() => onChange(value.filter(x => x !== v))}>×</button></span>)}</div>
      <div className="row" style={{ gap: 6, marginTop: 6 }}>
        <input className="in" style={{ maxWidth: 280 }} value={t} aria-label={`New ${label}`} onChange={e => setT(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') add() }} />
        <button className="btn" disabled={!t.trim()} onClick={add}>Add</button>
      </div>
    </div>
  )
}
