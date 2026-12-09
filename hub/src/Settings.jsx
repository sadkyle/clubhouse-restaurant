// Settings: collapsed sections, one open at a time, each with a one-line summary.
import { useState } from 'react'
import { Field, Opts, Switch, MultiPick, SaveAsk } from './ui.jsx'
import { useUnsaved, registerResolver, dropLeft } from './lib/unsaved.js'
import { ImportPanel } from './Import.jsx'
import { WAITING_AREAS } from './Sheets.jsx'
import { DIET_DEFAULTS } from './lib/rules.js'
import { res, must } from './lib/supabase.js'
import { fmtTime, fmtDate } from './lib/time.js'

const WDL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const WD_OPTS = WDL.map((d, i) => ({ value: i, label: d }))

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
  const [roomLimits, setRoomLimits] = useState(false)
  const set = patch => { setS(x => ({ ...x, ...patch })); setSaved('') }
  const caps = s.caps || {}
  const setCaps = patch => set({ caps: { ...caps, ...patch } })
  const num = v => (v === '' ? null : Math.max(0, parseInt(v, 10) || 0))

  const save = async () => {
    try { await must(res.from('settings').update({ data: s }).eq('id', 1)); setBase(JSON.stringify(s)); dropLeft(['res-settings']); setSaved('Saved.'); ctx.reloadStatic() } catch (e) { setSaved(e.message); throw e }
  }
  useUnsaved('res-settings', { dirty: () => dirty, save, stash: () => ({ id: 'res-settings', kind: 'res-settings', label: 'Reservations settings', data: s }) })
  const back = () => (dirty ? setAskLeave(true) : onClose())

  const closedWd = s.closedWeekdays || [], stretches = s.closedDates || []
  const diet = s.dietaryList?.length ? s.dietaryList : DIET_DEFAULTS
  const areas = s.waitingAreas?.length ? s.waitingAreas : WAITING_AREAS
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
      summary: [closedWd.map(i => WDL[i] + 's').join(', '), stretches.length ? `${stretches.length} closed ${stretches.length === 1 ? 'stretch' : 'stretches'}` : '', (s.roomsClosedByDefault || []).length ? `${(s.roomsClosedByDefault || []).map(roomName).join(', ')} closed unless opened` : ''].filter(Boolean).join(' · ') || 'Open every day',
      body: (
        <div className="stack">
          <Field label="Closed every week"><MultiPick label="Closed every week" value={closedWd} options={WD_OPTS} onChange={v => set({ closedWeekdays: v })} /></Field>
          <ClosedDates value={stretches} onChange={v => set({ closedDates: v })} />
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
      summary: `Parties over ${s.maxParty} need approval`,
      body: (
        <div className="stack">
          <div className="grid3">
            <Field label="Largest party without approval"><input className="in" type="number" value={s.maxParty} onChange={e => set({ maxParty: num(e.target.value) || 12 })} /></Field>
            <Field label="Event requests go to"><input className="in" type="email" value={s.eventRequestEmail} onChange={e => set({ eventRequestEmail: e.target.value })} /></Field>
          </div>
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

// Days or stretches closed for normal service. Events still run on them.
function ClosedDates({ value, onChange }) {
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const add = () => {
    if (!from) return
    const end = to && to >= from ? to : from
    onChange([...value, { from, to: end }].sort((a, b) => a.from.localeCompare(b.from)))
    setFrom(''); setTo('')
  }
  return (
    <Field label="Closed dates">
      <div className="stack">
        {value.map((r, i) => (
          <div key={r.from + i} className="row" style={{ gap: 8 }}>
            <span>{fmtDate(r.from)}{r.to !== r.from ? ` to ${fmtDate(r.to)}` : ''}</span>
            <button className="x" aria-label="Remove closed dates" onClick={() => onChange(value.filter((_, j) => j !== i))}>×</button>
          </div>
        ))}
        <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
          <input className="in" type="date" style={{ maxWidth: 170 }} aria-label="First closed day" value={from} onChange={e => setFrom(e.target.value)} />
          <input className="in" type="date" style={{ maxWidth: 170 }} aria-label="Last closed day" min={from || undefined} value={to} onChange={e => setTo(e.target.value)} />
          <button className="btn" disabled={!from} onClick={add}>Add</button>
        </div>
      </div>
    </Field>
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
