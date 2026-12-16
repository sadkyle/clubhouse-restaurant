import { useEffect, useMemo, useState } from 'react'
import { res, must } from '../lib/supabase.js'
import { sheetsInRange, diningRooms, getWeek, daysOf } from '../lib/club.js'
import { canUse } from '../lib/access.js'
import { today, addDays } from '../lib/time.js'
import { Switch, Stepper, ExitApp } from '../ui.jsx'
import { Paper, ZoomControl } from './Paper.jsx'
import { normalize } from './model.js'
import { useFsSettings } from './settings.js'
import { buildDocx, download, fileName } from './docx.js'
import { HurricanePage } from './Hurricane.jsx'
import { mondayOf, weekRange, buildWeek, clock, minutesIn } from './hurricane.js'

const weekParam = () => { const w = new URLSearchParams(window.location.search).get('week'); return w && /^\d{4}-\d{2}-\d{2}$/.test(w) ? mondayOf(w) : mondayOf(today()) }

// Weekly packet: the Hurricane Sheet as the front page, then every function sheet in the week.
// Reservations over a chosen party size can join the front page for this export.
export function Packet({ acc, go }) {
  const st = useFsSettings()
  const canRes = canUse(acc.me, acc.tools, 'reservations')
  const [mon] = useState(weekParam)
  const [withRes, setWithRes] = useState(false)
  const [cut, setCut] = useState(10)
  const [loaded, setLoaded] = useState(null)
  const [week, setWeek] = useState(null)
  const [resv, setResv] = useState([])
  const [rooms, setRooms] = useState([])
  const [busy, setBusy] = useState('')
  const [err, setErr] = useState('')
  const sun = addDays(mon, 6)

  useEffect(() => { diningRooms().then(setRooms).catch(() => {}) }, [])
  useEffect(() => {
    Promise.all([sheetsInRange(mon, sun), getWeek(mon)])
      .then(([s, w]) => { setLoaded(s); setWeek(w || {}) }).catch(e => setErr(e.message))
  }, [mon, sun])
  useEffect(() => {
    if (!withRes || !canRes) { setResv([]); return }
    must(res.from('reservations').select('id,service_date,time,party_size,name,room,status,kind').gte('service_date', mon).lte('service_date', sun).gte('party_size', cut).eq('kind', 'reservation').not('status', 'in', '(cancelled,no_show)').order('service_date').order('time'))
      .then(setResv).catch(() => setResv([]))
  }, [withRes, canRes, mon, sun, cut])

  const roomName = k => rooms.find(r => r.key === k)?.name || k
  const roomsOf = ev => (ev.rooms || []).map(roomName).join(', ')
  // Front page lines as published, hidden ones left out, plus reservations for this export only.
  const days = useMemo(() => {
    if (!loaded) return []
    const ds = buildWeek(mon, loaded.events, loaded.sheets, roomsOf, week?.data || {})
    return ds.map(d => {
      const lines = d.lines.filter(l => !l.hidden).map(l => ({ ...l, past: false }))
      for (const r of resv.filter(x => x.service_date === d.day)) {
        lines.push({ key: 'r:' + r.id, day: d.day, time: clock(r.time), text: [r.name || 'Reservation', r.room ? roomName(r.room) : '', `${r.party_size} ppl`, 'ala carte'].filter(Boolean).join(', '), sort: minutesIn(clock(r.time)) ?? 0 })
      }
      lines.sort((a, b) => a.sort - b.sort)
      return { ...d, past: false, lines }
    })
  }, [loaded, week, resv, rooms]) // eslint-disable-line react-hooks/exhaustive-deps
  const papers = useMemo(() => {
    if (!loaded) return []
    const out = []
    for (const d of days) for (const l of d.lines) if (l.linked) out.push({ key: l.key, day: d.day, ev: l.ev, data: normalize(loaded.sheets[l.ev.id][d.day], st) })
    // Sheets hidden from the front page still print.
    for (const ev of loaded.events) for (const day of daysOf(ev)) {
      if (day < mon || day > sun || !loaded.sheets[ev.id]?.[day] || out.some(p => p.key === `${ev.id}:${day}`)) continue
      out.push({ key: `${ev.id}:${day}`, day, ev, data: normalize(loaded.sheets[ev.id][day], st) })
    }
    return out.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0))
  }, [days, loaded, st]) // eslint-disable-line react-hooks/exhaustive-deps

  const dist = (st.distribution || []).map(d => d.name).filter(Boolean)
  const word = async () => {
    setBusy('word')
    try {
      const blob = await buildDocx({
        st, title: `Function Sheets ${weekRange(mon)}`,
        hurricane: { mon, days, dist },
        sheets: papers.map(p => ({ head: p.ev, day: p.day, data: p.data, roomNames: roomsOf(p.ev) })),
      })
      download(blob, fileName(`Function Sheets ${mon} to ${sun}`) + '.docx')
    } catch (e) { setErr(e.message) }
    setBusy('')
  }

  return (
    <div className="shell fsx">
      <header className="shellbar">
        <ExitApp />
        <button className="hbtn" onClick={() => go(`/function-sheets?week=${mon}`)}>‹ Function Sheets</button>
        <span className="barttl hide-sm">Packet</span>
        <span className="grow" />
        <button className="hbtn" disabled={busy === 'word' || !loaded} onClick={word}>Word</button>
        <button className="hbtn" onClick={() => window.print()}>Print or PDF</button>
      </header>
      <div className="pkbar">
        <b>{weekRange(mon)}</b>
        {canRes && <div className="swrow"><span>Reservations</span><Switch on={withRes} onChange={setWithRes} label="Include reservations" /></div>}
        {canRes && withRes && <div className="swrow"><span>Parties of</span><Stepper value={cut} min={2} max={60} onChange={setCut} /><span>and up</span></div>}
      </div>
      {err && <div className="formerr" style={{ margin: '0 16px' }}>{err}</div>}
      <ZoomControl />
      <div className="paperwrap packet">
        {loaded && <HurricanePage mon={mon} days={days} dist={dist} print />}
        {papers.map(p => <Paper key={p.key} ro st={st} day={p.day} data={p.data} head={p.ev} roomNames={roomsOf(p.ev)} />)}
      </div>
    </div>
  )
}
