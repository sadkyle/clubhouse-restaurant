import { useCallback, useEffect, useRef, useState } from 'react'
import { sb, res, must, members } from './supabase.js'
import { loadFloor, loadEvents } from './floor.js'
import { overnightsOn } from '../rooms/data.js'

// Everything one service day needs, kept live across every device.
// Days whose 7shifts servers were synced this session.
const synced = new Set()
const EMPTY_DAY = { reservations: [], diners: [], people: {}, tableState: [], sections: [], roomDays: [], notes: [], events: [], onShift: [], dayServers: [] }

export function useDay(date) {
  const [floor, setFloor] = useState(null)
  const [settings, setSettings] = useState(null)
  const [servers, setServers] = useState([])
  const [day, setDay] = useState({ ...EMPTY_DAY, d: null })
  const [error, setError] = useState('')
  const [loaded, setLoaded] = useState(false)
  const dateRef = useRef(date)
  dateRef.current = date

  const loadDay = useCallback(async () => {
    const d = dateRef.current
    try {
      const [reservations, tableState, sections, roomDays, notes, events, shifts, stays] = await Promise.all([
        must(res.from('reservations').select('*').eq('service_date', d).neq('kind', 'overnight').order('time')),
        must(res.from('table_state').select('*').eq('service_date', d)),
        must(res.from('sections').select('*').eq('service_date', d)),
        must(res.from('room_days').select('*').eq('service_date', d)),
        must(res.from('day_notes').select('*').eq('service_date', d).order('created_at')),
        loadEvents(d),
        must(res.from('server_days').select('server_id, off').eq('service_date', d)),
        overnightsOn(d),
      ])
      const ids = reservations.map(r => r.id)
      const diners = ids.length ? await must(res.from('diners').select('*').in('reservation_id', ids).order('position')) : []
      const pids = [...new Set([...diners.map(x => x.person_id), ...reservations.map(r => r.account_id)].filter(Boolean))]
      const plist = pids.length ? await must(members().select('*').in('id', pids)) : []
      const people = Object.fromEntries(plist.map(p => [p.id, p]))
      // Overnight guest flag: a guest staying in a guest room tonight, or their sponsoring member, on the reservation.
      for (const r of reservations) {
        const ids = new Set([r.account_id, ...diners.filter(x => x.reservation_id === r.id).map(x => x.person_id)].filter(Boolean))
        const st = stays.find(s => ids.has(s.guest_id) || ids.has(s.member_id))
        if (st) r._over = `Overnight guest: ${st.guest}, billed to ${st.sponsor}`
      }
      if (d !== dateRef.current) return
      setDay({ d, reservations, diners, people, tableState, sections, roomDays, notes, events, onShift: shifts.filter(x => !x.off).map(x => x.server_id), dayServers: shifts.map(x => x.server_id) })
      if (!synced.has(d)) { synced.add(d); sb.functions.invoke(`sevenshifts-day?date=${d}&sync=1`, { method: 'GET' }).catch(() => {}) }
      setError('')
    } catch (e) { setError(e.message) }
  }, [])

  const loadStatic = useCallback(async () => {
    try {
      const [f, s, sv] = await Promise.all([
        loadFloor(),
        must(res.from('settings').select('data').eq('id', 1)),
        must(res.from('servers').select('*').order('name')),
      ])
      setFloor(f); setSettings(s[0]?.data || {}); setServers(sv); setError('')
    } catch (e) { setError(e.message) }
  }, [])

  useEffect(() => { loadStatic() }, [loadStatic])
  useEffect(() => { loadDay().then(() => setLoaded(true)) }, [date, loadDay])

  // One channel; any change reloads the day (debounced) or the settings.
  useEffect(() => {
    let t = null
    const bump = () => { clearTimeout(t); t = setTimeout(loadDay, 250) }
    const ch = sb.channel('hub-live')
      .on('postgres_changes', { event: '*', schema: 'reservations' }, p => {
        if (p.table === 'settings' || p.table === 'servers') loadStatic(); else bump()
      })
      .subscribe()
    const vis = () => { if (document.visibilityState === 'visible') { loadDay(); loadStatic() } }
    document.addEventListener('visibilitychange', vis)
    const poll = setInterval(loadDay, 60000)
    return () => { clearTimeout(t); clearInterval(poll); sb.removeChannel(ch); document.removeEventListener('visibilitychange', vis) }
  }, [loadDay, loadStatic])

  // A day's data only shows on its own date; while the next day loads, nothing from the old one lingers.
  const fresh = day.d === date
  return { floor, settings, servers, ...(fresh ? day : EMPTY_DAY), pending: !fresh, error, loaded: loaded && !!floor && !!settings, reload: loadDay, reloadStatic: loadStatic }
}

// Writes. Each one reloads so the acting screen updates even if live updates lag.
export function actions(reload) {
  const run = async q => { await must(q); await reload() }
  return {
    async saveReservation(r, diners) {
      const row = { ...r }
      delete row.created_at; delete row.updated_at
      const saved = row.id
        ? (await must(res.from('reservations').update(row).eq('id', row.id).select()))[0]
        : (await must(res.from('reservations').insert(row).select()))[0]
      if (diners) {
        await must(res.from('diners').delete().eq('reservation_id', saved.id))
        if (diners.length) await must(res.from('diners').insert(diners.map((d, i) => ({ reservation_id: saved.id, person_id: d.person_id || null, name: d.name, position: i }))))
      }
      await reload()
      return saved
    },
    setStatus: (id, status, extra = {}) => run(res.from('reservations').update({ status, ...extra }).eq('id', id)),
    async setTable(date, meal, room, table, patch) {
      const cur = (await must(res.from('table_state').select('*').match({ service_date: date, meal, room, table_id: table })))[0]
      const next = { service_date: date, meal, room, table_id: table, status: cur?.status ?? null, flags: { ...(cur?.flags || {}) }, ...patch }
      if (patch.flags) next.flags = { ...(cur?.flags || {}), ...patch.flags }
      await run(res.from('table_state').upsert(next))
    },
    async clearTables(date, meal, room, tables, flagKeys) {
      for (const t of tables) {
        const cur = (await must(res.from('table_state').select('*').match({ service_date: date, meal, room, table_id: t })))[0]
        if (!cur) continue
        const flags = { ...cur.flags }; flagKeys.forEach(k => delete flags[k])
        await must(res.from('table_state').update({ flags }).match({ service_date: date, meal, room, table_id: t }))
      }
      await reload()
    },
    setRoomDay: (date, room, open, start = null, end = null) => open === null
      ? run(res.from('room_days').delete().match({ service_date: date, room }))
      : run(res.from('room_days').upsert({ service_date: date, room, open, start_time: open ? null : start || null, end_time: open ? null : end || null })),
    setSection: (date, meal, room, server_id) => run(res.from('sections').upsert({ service_date: date, meal, room, server_id })),
    // Taken off stays off (7shifts syncs won't put them back). One-offs are removed outright.
    setOnShift: (date, server_id, on) => run(res.from('server_days').upsert({ service_date: date, server_id, off: !on })),
    addOneOff: async (date, name, color) => {
      const initials = name.split(/\s+/).filter(Boolean).map(w => w[0]).join('').slice(0, 2).toUpperCase()
      const [row] = await must(res.from('servers').insert({ name, initials, color_idx: color % 8, active: true, oneoff_date: date }).select('id'))
      await run(res.from('server_days').upsert({ service_date: date, server_id: row.id, off: false }))
    },
    saveServer: (id, patch) => run(id ? res.from('servers').update(patch).eq('id', id) : res.from('servers').insert(patch)),
    saveNote: n => run(n.id ? res.from('day_notes').update({ title: n.title, body: n.body }).eq('id', n.id) : res.from('day_notes').insert(n)),
    deleteNote: id => run(res.from('day_notes').delete().eq('id', id)),
  }
}

export async function searchPeople(q, opts = {}) {
  const s = q.trim()
  if (s.length < 2) return []
  const clean = s.replace(/[%_,()]/g, '')
  const words = clean.split(/\s+/)
  let query = members().select('*')
  if (words.length > 1) query = query.ilike('first_name', `${words[0]}%`).ilike('last_name', `${words.slice(1).join(' ')}%`)
  else query = query.or(`first_name.ilike.%${clean}%,last_name.ilike.%${clean}%,member_number.ilike.${clean}%`)
  query = query.order('last_name').order('first_name').limit(8)
  if (opts.members) query = query.eq('status', 'member')
  if (opts.status) query = query.eq('status', opts.status)
  if (opts.notStatus) query = query.neq('status', opts.notStatus)
  const rows = await must(query)
  const key = p => `${p.last_name} ${p.first_name}`.toLowerCase()
  return rows.sort((a, b) => key(a).localeCompare(key(b)))
}

// A read-only snapshot of another day, for booking ahead (statuses, caps and room closures on that date).
export async function loadSnapshot(date) {
  const [reservations, tableState, roomDays, events] = await Promise.all([
    must(res.from('reservations').select('*').eq('service_date', date).neq('kind', 'overnight').order('time')),
    must(res.from('table_state').select('*').eq('service_date', date)),
    must(res.from('room_days').select('*').eq('service_date', date)),
    loadEvents(date),
  ])
  return { reservations, tableState, roomDays, events }
}
