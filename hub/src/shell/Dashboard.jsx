import { useEffect, useMemo, useState } from 'react'
import { sb } from '../lib/supabase.js'
import { club, listEvents, floorEvents, floorTimes, diningRooms } from '../lib/club.js'
import { fmtTime } from '../lib/time.js'
import { lastFirst } from '../lib/names.js'

// Club Dashboard: the day at a glance on the hub home.
// Weather (National Weather Service via weather-sync), events, lunch and dinner, golf traffic.

const OPEN_H = 11, CLOSE_H = 23            // the 12 operating hours used for the average and the day's rain chance
const WIND_NUISANCE = 20, WIND_DANGER = 30, GUST_DANGER = 40
const res = sb.schema('reservations')
const DAY_MS = 864e5

const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const parse = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d) }
const addDays = (s, n) => ymd(new Date(parse(s).getTime() + n * DAY_MS + 3 * 36e5))
const hhmm = t => (t ? fmtTime(String(t).slice(0, 5)) : '')
const short = t => hhmm(t).replace(' ', '').toLowerCase()

function windLevel(h) {
  if (!h) return 0
  if (h.wind >= WIND_DANGER || (h.gust ?? 0) >= GUST_DANGER) return 2
  if (h.wind >= WIND_NUISANCE) return 1
  return 0
}

export function Dashboard({ acc, can }) {
  const today = ymd(new Date())
  const [day, setDay] = useState(today)
  const [open, setOpen] = useState(() => { try { return localStorage.getItem('hub.dash.open') !== '0' } catch { return true } })
  const toggle = () => { const v = !open; setOpen(v); try { localStorage.setItem('hub.dash.open', v ? '1' : '0') } catch { /* private mode */ } }
  const wx = useWeather()
  const data = useDay(day, can)

  const hour = new Date().getHours()
  const hello = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'
  const first = (acc.me?.name || '').trim().split(/\s+/)[0]
  const narrow = typeof window !== 'undefined' && window.innerWidth < 520
  const dateTxt = parse(day).toLocaleDateString([], { weekday: 'long', month: narrow ? 'short' : 'long', day: 'numeric' })
  const lead = day === today ? 'Today is' : day === addDays(today, 1) ? 'Tomorrow is' : day === addDays(today, -1) ? 'Yesterday was' : ''

  return (
    <section className={'dash' + (open ? '' : ' shut')} aria-label="Club dashboard">
      <div className="dashhd">
        <div className="dashhello" onClick={toggle}>
          <h1>{hello}{first ? `, ${first}` : ''}</h1>
          <p>{lead ? `${lead} ` : ''}<b>{dateTxt}</b></p>
        </div>
        {open && <div className="dashnav">
          <button className="dnav" aria-label="Previous day" onClick={() => setDay(addDays(day, -1))}>‹</button>
          {day !== today && <button className="dnav today" onClick={() => setDay(today)}>Today</button>}
          <button className="dnav" aria-label="Next day" onClick={() => setDay(addDays(day, 1))}>›</button>
        </div>}
        <button className="dashfold" aria-expanded={open} aria-label={open ? 'Fold the dashboard' : 'Open the dashboard'} onClick={toggle}>{open ? '▴' : '▾'}</button>
      </div>
      {open && <div className="dashbody">
        <Alerts list={wx?.alerts || []} day={day} />
        <Weather wx={wx} day={day} isToday={day === today} />
        <div className="dashgrid">
          {can.calendar && <Card title="Events" empty={day === today ? 'No events today' : 'No events'} loading={!data}>
            {data?.events.map(e => <div key={e.id} className="dline"><b className="dtime">{e.time || 'All day'}</b><span>{e.name}</span>{e.room && <span className="dmute">{e.room}</span>}{e.guests && <span className="dnum">{e.guests}</span>}</div>)}
          </Card>}
          {can.reservations && ['lunch', 'dinner'].map(m => {
            const s = data?.meals[m]
            return (
              <Card key={m} title={m === 'lunch' ? 'Lunch' : 'Dinner'} empty={`No ${m} reservations`} loading={!data}
                stat={s && s.tables ? <><b>{s.tables}</b> {s.tables === 1 ? 'table' : 'tables'} · <b>{s.covers}</b> covers</> : null}>
                {s?.flags.map(f => <div key={f.id} className="dline flag"><b className="dtime">{short(f.time)}</b><span>{f.who}</span><span className="dtags">{f.tags.map(t => <span key={t.kind + t.text} className={'dtag ' + t.kind}>{t.text}</span>)}</span></div>)}
              </Card>
            )
          })}
          <Card title="Golf" empty="No tee times" loading={!data} tag={data?.golf?.sample ? 'Sample' : ''}
            stat={data?.golf?.players ? <><b>{data.golf.players}</b> players · <b>{data.golf.groups}</b> groups</> : null}>
            {data?.golf?.players > 0 && <>
              <div className="dline"><span className="dmute">First</span><b>{short(data.golf.first)}</b><span className="dmute">Last</span><b>{short(data.golf.last)}</b><span className="dmute">Busiest</span><b>{data.golf.peak}</b></div>
              <Bars hours={data.golf.byHour} />
            </>}
          </Card>
        </div>
      </div>}
    </section>
  )
}

function Card({ title, stat, empty, loading, tag, children }) {
  const kids = (Array.isArray(children) ? children.flat() : [children]).filter(Boolean)
  const blank = !loading && !stat && !kids.length
  if (blank) return <div className="dcard blank"><span>{empty}</span></div>
  return (
    <div className="dcard">
      <div className="dcardhd"><h2>{title}</h2>{tag && <span className="dsample">{tag}</span>}{stat && <span className="dstat">{stat}</span>}</div>
      {loading ? <div className="dload" /> : kids}
    </div>
  )
}

function Alerts({ list, day }) {
  const start = parse(day).getTime(), end = start + DAY_MS
  const live = list.filter(a => (!a.ends || Date.parse(a.ends) > Date.now()) && (!a.onset || Date.parse(a.onset) < end) && (!a.ends || Date.parse(a.ends) > start))
  if (!live.length) return null
  return (
    <div className="dalerts">
      {live.map(a => (
        <div key={a.id} className={'dalert ' + (/warning/i.test(a.event) ? 'warn' : 'watch')}>
          <b>{a.event}</b>
          <span>{a.ends ? `until ${new Date(a.ends).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}` : ''}</span>
        </div>
      ))}
    </div>
  )
}

function Weather({ wx, day, isToday }) {
  const hours = useMemo(() => (wx?.forecast?.hours || []).filter(h => ymd(new Date(h.t)) === day), [wx, day])
  if (!wx) return <div className="dwx"><div className="dload" /></div>
  if (!hours.length) return <div className="dcard blank"><span>{wx.forecast ? 'No forecast for this day yet' : 'Weather is loading'}</span></div>
  const ops = hours.filter(h => { const H = new Date(h.t).getHours(); return H >= OPEN_H && H < CLOSE_H })
  const use = ops.length ? ops : hours
  const avg = Math.round(use.reduce((s, h) => s + h.temp, 0) / use.length)
  const rain = Math.max(...use.map(h => h.pop || 0))
  const now = isToday ? hours.find(h => new Date(h.t).getHours() === new Date().getHours()) || hours[0] : null
  const hi = Math.max(...hours.map(h => h.temp)), lo = Math.min(...hours.map(h => h.temp))
  const worst = use.reduce((w, h) => (windLevel(h) > windLevel(w) || (windLevel(h) === windLevel(w) && h.wind > (w?.wind ?? -1)) ? h : w), null)
  const lvl = windLevel(worst)
  const strip = isToday ? hours.filter(h => new Date(h.t).getTime() >= Date.now() - 36e5) : hours.filter(h => new Date(h.t).getHours() >= 7)
  return (
    <div className="dwx">
      <div className="dwxtop">
        <div className="dwxnow">
          <span className="dwxtemp">{now ? now.temp : hi}°</span>
          <span className="dwxsky">{(now || worst || hours[0]).sky}</span>
        </div>
        <div className="dwxfacts">
          <span><b>{avg}°</b> avg {OPEN_H > 12 ? OPEN_H - 12 : OPEN_H}a to {CLOSE_H - 12}p</span>
          {!now && <span><b>{hi}°</b> / {lo}°</span>}
          <span><b>{rain}%</b> rain</span>
          <span className={'dwind l' + lvl}><b>{worst?.wind ?? 0}</b> mph {worst?.dir}{worst?.gust ? `, gusts ${worst.gust}` : ''}{lvl === 2 ? ' · Dangerous' : lvl === 1 ? ' · Nuisance' : ''}</span>
        </div>
      </div>
      <div className="dhours">
        {strip.map(h => {
          const d = new Date(h.t), l = windLevel(h)
          return (
            <div key={h.t} className="dhour">
              <small>{d.toLocaleTimeString([], { hour: 'numeric' }).replace(' ', '').toLowerCase()}</small>
              <b>{h.temp}°</b>
              <span className={'dpop' + (h.pop >= 50 ? ' wet' : '')}>{h.pop}%</span>
              <span className={'dw l' + l}><Arrow dir={h.dir} />{h.wind}</span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

const DIRS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW']
// Points the way the wind is blowing (from its direction, toward the opposite).
const Arrow = ({ dir }) => {
  const i = DIRS.indexOf(dir)
  if (i < 0) return null
  return <svg className="darrow" width="10" height="10" viewBox="0 0 10 10" style={{ transform: `rotate(${i * 22.5 + 180}deg)` }} aria-label={dir}><path d="M5 1 L8 8 L5 6.5 L2 8 Z" fill="currentColor" /></svg>
}

function Bars({ hours }) {
  const max = Math.max(1, ...hours.map(h => h.n))
  return (
    <div className="dbars" aria-label="Players by hour">
      {hours.map(h => (
        <div key={h.h} className="dbar"><i style={{ height: `${Math.max(6, (h.n / max) * 100)}%` }} /><small>{h.h > 12 ? h.h - 12 : h.h}</small></div>
      ))}
    </div>
  )
}

// Weather row: read the cache; ask weather-sync for a refresh when the forecast is old. Re-read every 2 minutes.
function useWeather() {
  const [wx, setWx] = useState(null)
  useEffect(() => {
    let live = true, poked = false
    const read = async () => {
      const { data } = await club.from('weather').select('forecast, forecast_at, alerts, alerts_at').eq('id', 1).maybeSingle()
      if (!live) return
      setWx(data || { forecast: null, alerts: [] })
      const old = !data?.forecast_at || Date.now() - Date.parse(data.forecast_at) > 45 * 60e3
      if (old && !poked) { poked = true; sb.functions.invoke('weather-sync', { body: {} }).then(() => live && read()).catch(() => {}) }
    }
    read()
    const iv = setInterval(read, 120e3)
    return () => { live = false; clearInterval(iv) }
  }, [])
  return wx
}

// Everything for one day: events, reservations by meal, tee sheet.
function useDay(day, can) {
  const [d, setD] = useState(null)
  useEffect(() => {
    let live = true
    setD(null)
    const load = async () => {
      const [ev, fl, ft, rooms, rs, tee] = await Promise.all([
        can.calendar ? listEvents(day, day).catch(() => []) : [],
        can.calendar ? floorEvents() : [],
        can.calendar ? floorTimes().catch(() => []) : [],
        diningRooms().catch(() => []),
        can.reservations ? res.from('reservations').select('id, kind, time, meal, party_size, name, status, occasion, occasion_note, notes').eq('service_date', day).then(r => r.data || []) : [],
        club.from('tee_sheet').select('tee_time, players, source').eq('day', day).order('tee_time').then(r => r.data || []),
      ])
      if (!live) return
      const roomName = k => rooms.find(r => r.key === k)?.name || k
      const events = [
        ...ev.filter(e => day >= e.start_date && day <= e.end_date).map(e => ({
          id: e.id, name: e.title, sort: e.start_time || '', time: short(e.start_time), room: (e.rooms || []).map(roomName).join(', '), guests: String(e.guest_count || '').trim(),
        })),
        ...fl.filter(e => day >= e.start && day <= e.end && !ev.some(h => h.title?.trim().toLowerCase() === e.name?.trim().toLowerCase() && day >= h.start_date && day <= h.end_date)).map(e => {
          const t = ft.find(x => x.layout_id === e.id)
          return { id: 'fp' + e.id, name: e.name, sort: t?.start_time || '', time: short(t?.start_time), room: (e.rooms || []).map(roomName).join(', '), guests: '' }
        }),
      ].sort((a, b) => (a.sort || '99').localeCompare(b.sort || '99'))
      const meals = {}
      for (const m of ['lunch', 'dinner']) {
        const list = rs.filter(r => r.meal === m && r.kind !== 'waitlist' && !['cancelled', 'no_show'].includes(r.status))
        meals[m] = {
          tables: list.length,
          covers: list.reduce((s, r) => s + (r.party_size || 0), 0),
          // One line per party: its occasions and its note side by side.
          flags: list.map(r => {
            const who = lastFirst(r.name || '').split(',')[0] || r.name
            const tags = String(r.occasion || '').split(',').map(x => x.trim()).filter(Boolean)
              .map(o => ({ kind: o, text: o === 'other' && r.occasion_note ? r.occasion_note : o[0].toUpperCase() + o.slice(1) }))
            if (String(r.notes || '').trim()) tags.push({ kind: 'note', text: r.notes.trim() })
            return { id: r.id, time: r.time, who, tags }
          }).filter(f => f.tags.length).sort((a, b) => String(a.time).localeCompare(String(b.time))),
        }
      }
      const players = tee.reduce((s, t) => s + (t.players || 0), 0)
      const byHourMap = {}
      for (const t of tee) { const h = Number(String(t.tee_time).slice(0, 2)); byHourMap[h] = (byHourMap[h] || 0) + (t.players || 0) }
      const hrs = Object.keys(byHourMap).map(Number).sort((a, b) => a - b)
      const byHour = hrs.length ? Array.from({ length: hrs[hrs.length - 1] - hrs[0] + 1 }, (_, i) => ({ h: hrs[0] + i, n: byHourMap[hrs[0] + i] || 0 })) : []
      const peakH = byHour.reduce((p, h) => (h.n > (p?.n ?? -1) ? h : p), null)
      const golf = {
        players, groups: tee.length, sample: tee.some(t => t.source === 'sample'),
        first: tee[0]?.tee_time, last: tee[tee.length - 1]?.tee_time, byHour,
        peak: peakH ? `${peakH.h > 12 ? peakH.h - 12 : peakH.h}${peakH.h >= 12 ? 'pm' : 'am'}` : '',
      }
      setD({ events, meals, golf })
    }
    load().catch(() => live && setD({ events: [], meals: { lunch: { tables: 0, covers: 0, flags: [] }, dinner: { tables: 0, covers: 0, flags: [] } }, golf: { players: 0 } }))
    return () => { live = false }
  }, [day, can.calendar, can.reservations])
  return d
}
