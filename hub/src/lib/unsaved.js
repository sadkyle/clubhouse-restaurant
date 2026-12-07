import { useEffect, useRef } from 'react'

// Unsaved work across the hub.
// Each open editor registers how to tell it has unsaved changes, how to save them now,
// and what to keep if the window closes first. Exit asks Save / Discard / Cancel when
// anything is unsaved. Closing the window keeps a copy on this device (and lets
// autosaving editors push to the cloud as it closes); the next open asks Save or Discard.

const live = new Map()          // id -> ref({ dirty, save, stash })
const resolvers = {}            // kind -> { save(entry), discard(entry) }
const KEY = 'hub.leftChanges.v1'
let leaving = false

export function useUnsaved(id, spec) {
  const ref = useRef(spec)
  ref.current = spec
  useEffect(() => {
    if (!id) return
    live.set(id, ref)
    // Closed inside the app (saved, cancelled or flushed): any copy kept from an earlier close attempt is stale.
    return () => { if (live.get(id) === ref) live.delete(id); dropLeft([id]) }
  }, [id])
}

export const anyDirty = () => [...live.values()].some(r => safe(() => r.current.dirty()))
export async function saveAll() {
  for (const r of [...live.values()]) if (safe(() => r.current.dirty())) await r.current.save()
}
// Leave on purpose (after Save or Discard): no close handling.
export function leave(url) { leaving = true; window.location.assign(url) }

export function registerResolver(kind, r) { resolvers[kind] = r }

export function readLeft() { try { return JSON.parse(localStorage.getItem(KEY) || '[]') } catch { return [] } }
function writeLeft(list) { try { list.length ? localStorage.setItem(KEY, JSON.stringify(list)) : localStorage.removeItem(KEY) } catch { /* storage off */ } }
export function dropLeft(ids) { writeLeft(readLeft().filter(e => !ids.includes(e.id))) }
export const resolverFor = kind => resolvers[kind]

function safe(fn) { try { return fn() } catch { return false } }

// Window closing (X, tab close, reload, navigating away by URL).
function onClose(e) {
  if (leaving) return
  const dirty = [...live.values()].filter(r => safe(() => r.current.dirty()))
  if (!dirty.length) return
  const keep = readLeft()
  for (const r of dirty) {
    const s = safe(() => r.current.stash?.())
    if (s) {
      const i = keep.findIndex(x => x.id === s.id)
      const entry = { ...s, at: new Date().toISOString() }
      if (i >= 0) keep[i] = { ...entry, before: keep[i].before ?? s.before }
      else keep.push(entry)
    }
    // Autosaving editors push to the cloud now; forms only keep the local copy.
    if (r.current.autosave) safe(() => r.current.save())
  }
  writeLeft(keep)
  if (e.type === 'beforeunload') { e.preventDefault(); e.returnValue = '' }
}
if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', onClose)
  window.addEventListener('pagehide', onClose)
}
