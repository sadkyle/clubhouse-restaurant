import { useEffect, useMemo, useState } from 'react'
import { res, must } from '../lib/supabase.js'
import { listEvents, sheetsFor, diningRooms, daysOf } from '../lib/club.js'
import { canUse } from '../lib/access.js'
import { today, addDays, parseYmd, fmtDate, fmtTime } from '../lib/time.js'
import { Switch, Stepper, ExitApp } from '../ui.jsx'
import { Paper } from './SheetEditor.jsx'
import { normalize, FONTS } from './model.js'
import { useFsSettings } from './settings.js'
import { buildDocx, download, fileName } from './docx.js'

const monday = d => addDays(d, -((parseYmd(d).getDay() + 6) % 7))
const long = d => fmtDate(d, { weekday: 'long', month: 'long', day: 'numeric' })

// Weekly packet: a front page for the date range, then every function sheet in it.
// Rows can be hidden from the front page for this export only; nothing is deleted.
export function Packet({ acc, go }) {
  const st = useFsSettings()
  const canRes = canUse(acc.me, acc.tools, 'reservations')
  const [from, setFrom] = useState(() => monday(today()))
  const [to, setTo] = useState(() => addDays(monday(today()), 6))
  const [withRes, setWithRes] = useState(false)
  const [cut, setCut] = useState(10)
  const [events, setEvents] = useState([])
  const [sheets, setSheets] = useState({}) // event id -> { day: data }
  const [resv, setResv] = useState([])
  const [rooms, setRooms] = useState([])
  const [hidden, setHidden] = useState(() => new Set())
  const [busy, setBusy] = useState('')
  const [err, setErr] = useState('')

  useEffect(() => { diningRooms().then(setRooms).catch(() => {}) }, [])
  useEffect(() => {
    let live = true
    listEvents(from, to).then(async ev => {
      const all = await Promise.all(ev.map(e => sheetsFor(e.id).catch(() => [])))
      if (!live) return
      setEvents(ev)
      setSheets(Object.fromEntries(ev.map((e, i) => [e.id, Object.fromEntries(all[i].map(s => [s.day, normalize(s.data, st)]))])))
      setErr('')
    }).catch(e => live && setErr(e.message))
    return () => { live = false }
  }, [from, to]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!withRes || !canRes) { setResv([]); return }
    must(res.from('reservations').select('id,service_date,time,party_size,name,room,status,kind').gte('service_date', from).lte('service_date', to).gte('party_size', cut).eq('kind', 'reservation').not('status', 'in', '(cancelled,no_show)').order('service_date').order('time'))
      .then(setResv).catch(() => setResv([]))
  }, [withRes, canRes, from, to, cut])

  const roomName = k => rooms.find(r => r.key === k)?.name || k
  const rows = useMemo(() => {
    const out = []
    for (let d = from; d <= to; d = addDays(d, 1)) {
      for (const e of events) {
        if (!daysOf(e).includes(d)) continue
        const s = sheets[e.id]?.[d]
        out.push({ key: `e:${e.id}:${d}`, day: d, dateLabel: long(d), name: e.title, time: s?.timing || '', place: s?.location || e.rooms.map(roomName).join(', '), guests: s?.guests || e.guest_count || '', ev: e, sheet: s })
      }
      for (const r of resv.filter(x => x.service_date === d)) {
        out.push({ key: `r:${r.id}`, day: d, dateLabel: long(d), name: `${r.name || 'Reservation'} (reservation)`, time: fmtTime(r.time), place: r.room ? roomName(r.room) : '', guests: String(r.party_size), res: true })
      }
    }
    return out
  }, [events, sheets, resv, from, to, rooms]) // eslint-disable-line react-hooks/exhaustive-deps

  const shown = rows.filter(r => !hidden.has(r.key))
  const papers = shown.filter(r => r.sheet)
  const toggle = k => setHidden(h => { const n = new Set(h); if (n.has(k)) n.delete(k); else n.add(k); return n })
  const range = `${fmtDate(from, { month: 'long', day: 'numeric' })} to ${fmtDate(to, { month: 'long', day: 'numeric', year: 'numeric' })}`
  const roomsFor = e => e.rooms.map(roomName).join(', ')
  const word = async () => {
    setBusy('word')
    try {
      const blob = await buildDocx({
        st, title: `Function Sheets ${range}`,
        front: { title: 'Function Sheets', range, rows: shown },
        sheets: papers.map(r => ({ head: r.ev, day: r.day, data: r.sheet, roomNames: roomsFor(r.ev) })),
      })
      download(blob, fileName(`Function Sheets ${from} to ${to}`) + '.docx')
    } catch (e) { setErr(e.message) }
    setBusy('')
  }

  return (
    <div className="shell fsx">
      <header className="shellbar">
        <ExitApp />
        <button className="hbtn" onClick={() => go('/function-sheets')}>‹ Function Sheets</button>
        <span className="barttl hide-sm">Packet</span>
        <span className="grow" />
        <button className="hbtn" disabled={busy === 'word'} onClick={word}>Word</button>
        <button className="hbtn" onClick={() => window.print()}>Print or PDF</button>
      </header>
      <div className="pkbar">
        <label><span className="lbl">From</span><input className="in" type="date" value={from} onChange={e => { const v = e.target.value; if (v) { setFrom(v); if (to < v) setTo(addDays(v, 6)) } }} /></label>
        <label><span className="lbl">To</span><input className="in" type="date" value={to} min={from} onChange={e => e.target.value && setTo(e.target.value)} /></label>
        {canRes && <div className="swrow"><span>Reservations</span><Switch on={withRes} onChange={setWithRes} label="Include reservations" /></div>}
        {canRes && withRes && <div className="swrow"><span>Parties of</span><Stepper value={cut} min={2} max={60} onChange={setCut} /><span>and up</span></div>}
      </div>
      {err && <div className="formerr" style={{ margin: '0 16px' }}>{err}</div>}
      <div className="paperwrap packet">
        <article className="paper front" style={{ '--pf': FONTS[st.font] || FONTS.Garamond }}>
          <h1 className="fronttitle">Function Sheets</h1>
          <p className="frontrange">{range}</p>
          <table className="ffront">
            <thead><tr><th>DATE</th><th>EVENT</th><th>TIME</th><th>LOCATION</th><th>GUESTS</th><th className="noprint" /></tr></thead>
            <tbody>
              {!rows.length && <tr><td colSpan={6} className="c">No events</td></tr>}
              {rows.map(r => (
                <tr key={r.key} className={(hidden.has(r.key) ? 'hid' : '') + (r.res ? ' res' : '')}>
                  <td>{r.dateLabel}</td><td className={r.res ? '' : 'b'}>{r.name}</td><td>{r.time}</td><td>{r.place}</td><td className="c">{r.guests}</td>
                  <td className="noprint c"><button className="mini" aria-label={hidden.has(r.key) ? `Show ${r.name}` : `Hide ${r.name}`} onClick={() => toggle(r.key)}>{hidden.has(r.key) ? '+' : '×'}</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </article>
        {papers.map(r => <Paper key={r.key} ro st={st} day={r.day} data={r.sheet} head={r.ev} roomNames={roomsFor(r.ev)} />)}
      </div>
    </div>
  )
}
