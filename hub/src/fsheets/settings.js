import { useEffect, useState } from 'react'
import { getSettings, listPlaces, diningRooms } from '../lib/club.js'
import { DEFAULT_SETTINGS } from './model.js'

// Function Sheets settings, cached for the session. Saving calls setFsSettings so every screen sees it.
let cache = null
const subs = new Set()
export function setFsSettings(data) {
  cache = { ...DEFAULT_SETTINGS, ...(data || {}), loaded: true }
  subs.forEach(f => f(cache))
}
export function useFsSettings() {
  const [st, setSt] = useState(cache || DEFAULT_SETTINGS)
  useEffect(() => {
    subs.add(setSt)
    if (!cache) getSettings().then(d => setFsSettings(d)).catch(() => setFsSettings(null))
    return () => subs.delete(setSt)
  }, [])
  return st
}

// Locations for the place pickers: T's dining rooms, then saved places.
export function usePlaces() {
  const [list, setList] = useState([])
  useEffect(() => {
    let live = true
    Promise.all([diningRooms().catch(() => []), listPlaces().catch(() => [])]).then(([rs, ps]) => {
      if (!live) return
      const names = [...rs.map(r => r.name), ...ps.map(p => p.name)]
      setList([...new Set(names)])
    })
    return () => { live = false }
  }, [])
  return list
}
