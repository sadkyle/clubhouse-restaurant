import { useState } from 'react'
import { Sheet } from './ui.jsx'
import { readLeft, dropLeft, resolverFor } from './lib/unsaved.js'

// On open: work left unsaved when the window last closed. Save or Discard each.
// handlers override or add kinds for this page (Reservations passes its booking resume).
export function LeftChanges({ handlers = {} }) {
  const pick = kind => handlers[kind] || resolverFor(kind)
  const [list, setList] = useState(() => readLeft().filter(e => pick(e.kind)))
  const [busy, setBusy] = useState('')
  const [err, setErr] = useState('')
  if (!list.length) return null
  const done = id => { dropLeft([id]); setList(l => l.filter(e => e.id !== id)) }
  const run = async (e, how) => {
    setBusy(e.id + how); setErr('')
    try { await pick(e.kind)[how]?.(e); done(e.id) } catch (x) { setErr(x.message || 'Could not save.') }
    setBusy('')
  }
  return (
    <Sheet title="Unsaved changes from last time" onClose={() => setList([])}>
      <div className="leftlist">
        {list.map(e => {
          const r = pick(e.kind)
          return (
            <div key={e.id} className="leftrow">
              <div className="leftwhat"><b>{e.label}</b><small>{new Date(e.at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</small></div>
              <button className="btn" disabled={!!busy} onClick={() => run(e, 'discard')}>Discard</button>
              <button className="btn primary" disabled={!!busy} onClick={() => run(e, 'save')}>{r.saveLabel || 'Save'}</button>
            </div>
          )
        })}
        {err && <div className="err">{err}</div>}
      </div>
    </Sheet>
  )
}
