// Calendar card menus: tag, floor plan links, and unlinking (Settings), each in its own small sheet.
import { useState } from 'react'
import { Sheet } from '../ui.jsx'
import { TAGS, setEventTag, tagKey, linkFloor, splitSheets, fs, saveEvent } from '../lib/club.js'
import { fmtDate } from '../lib/time.js'

const when = (a, b) => (b && b !== a ? `${fmtDate(a)} to ${fmtDate(b)}` : fmtDate(a))

export function TagSheet({ ev, cur, onDone, onClose }) {
  const [err, setErr] = useState('')
  const pick = async tag => {
    try { await setEventTag(tagKey(ev), tag); onDone() } catch (e) { setErr(e.message) }
  }
  return (
    <Sheet title={ev.title} onClose={onClose} footer={<button className="btn" onClick={onClose}>Cancel</button>}>
      <div className="picklist">
        {TAGS.map(([k, l]) => <button key={k} className={'pickrow' + (cur === k ? ' on' : '')} onClick={() => pick(k)}>{l}</button>)}
        <button className={'pickrow' + (!cur ? ' on' : '')} onClick={() => pick('')}>No tag</button>
      </div>
      {err && <div className="formerr">{err}</div>}
    </Sheet>
  )
}

// Ask before a change that touches something else. choices: [{ label, run, kind }].
function Ask({ title, body, choices, onClose }) {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const go = async run => { setBusy(true); setErr(''); try { await run() } catch (e) { setErr(e.message); setBusy(false) } }
  return (
    <Sheet title={title} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button>{choices.map(c => <button key={c.label} className={'btn ' + (c.kind || '')} disabled={busy} onClick={() => go(c.run)}>{c.label}</button>)}</>}>
      {body && <p style={{ margin: 0 }}>{body}</p>}
      {err && <div className="formerr">{err}</div>}
    </Sheet>
  )
}

// Link a floor plan to an event by hand. Plans on the event's dates come first.
export function LinkFloorSheet({ ev, floors, events, onDone, onClose }) {
  const [ask, setAsk] = useState(null)
  const touches = f => f.start <= ev.end_date && f.end >= ev.start_date
  const list = [...floors].sort((a, b) => (touches(b) - touches(a)) || a.start.localeCompare(b.start))
  const owner = f => events.find(e => e.floor_id === f.id && e.id !== ev.id)
  const pick = f => {
    const other = owner(f)
    const cur = floors.find(x => x.id === ev.floor_id)
    const link = async () => { await linkFloor(ev.id, f.id); onDone() }
    if (!other && !cur) return link().catch(e => setAsk({ title: 'Not linked', body: e.message, choices: [] }))
    const parts = [other && `${f.name} is linked to ${other.title}. Linking it here unlinks it there.`, cur && cur.id !== f.id && `This replaces ${cur.name}.`].filter(Boolean)
    setAsk({ title: `Link ${f.name}?`, body: parts.join(' '), choices: [{ label: 'Link', kind: 'primary', run: link }] })
  }
  if (ask) return <Ask {...ask} onClose={() => setAsk(null)} />
  return (
    <Sheet title={`Link floor plan: ${ev.title}`} onClose={onClose} footer={<button className="btn" onClick={onClose}>Cancel</button>}>
      {!list.length && <p className="cdempty" style={{ margin: 0 }}>No floor plans</p>}
      <div className="picklist">
        {list.map(f => (
          <button key={f.id} className={'pickrow' + (ev.floor_id === f.id ? ' on' : '')} onClick={() => pick(f)}>
            <b>{f.name}</b><span>{when(f.start, f.end)}</span>
          </button>
        ))}
      </div>
    </Sheet>
  )
}

// From an unlinked floor plan: link it to a calendar event on its dates, or make one from it.
export function LinkEventSheet({ fp, events, floors = [], time, onDone, onClose }) {
  const [err, setErr] = useState('')
  const [ask, setAsk] = useState(null)
  const list = events.filter(e => e.start_date <= fp.end && e.end_date >= fp.start)
  const doLink = async e => { await linkFloor(e.id, fp.id); onDone() }
  const link = e => {
    if (!e.floor_id) return doLink(e).catch(x => setErr(x.message))
    const cur = floors.find(f => f.id === e.floor_id)?.name || 'its floor plan'
    setAsk({ title: `Link ${fp.name}?`, body: `${e.title} already has ${cur}. This replaces it.`, choices: [{ label: 'Link', kind: 'primary', run: () => doLink(e) }] })
  }
  const create = async () => {
    try {
      const ev = await saveEvent({ title: fp.name, start_date: fp.start, end_date: fp.end, rooms: fp.rooms || [], start_time: time?.start_time || null, end_time: time?.end_time || null })
      await linkFloor(ev.id, fp.id)
      onDone()
    } catch (x) { setErr(x.message) }
  }
  if (ask) return <Ask {...ask} onClose={() => setAsk(null)} />
  return (
    <Sheet title={`Link ${fp.name}`} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={create}>Create new event</button></>}>
      {!list.length && <p className="cdempty" style={{ margin: 0 }}>No calendar events on {when(fp.start, fp.end)}</p>}
      <div className="picklist">
        {list.map(e => (
          <button key={e.id} className="pickrow" onClick={() => link(e)}>
            <b>{e.title}</b><span>{e.floor_id ? 'Has a floor plan' : when(e.start_date, e.end_date)}</span>
          </button>
        ))}
      </div>
      {err && <div className="formerr">{err}</div>}
    </Sheet>
  )
}

// Event settings: unlink the floor plan, the function sheet, or both. Each asks first.
export function LinkSettings({ ev, floorName, hasSheet, onDone, onClose }) {
  const [ask, setAsk] = useState(null)
  const dropSheets = () => fs.from('sheets').delete().eq('event_id', ev.id).then(r => { if (r.error) throw new Error(r.error.message) })
  const unFloor = () => linkFloor(ev.id, null)
  const floorQ = () => setAsk({
    title: 'Unlink floor plan?', body: `${floorName} stays in T's Tables.`,
    choices: [{ label: 'Unlink', kind: 'primary', run: async () => { await unFloor(); onDone() } }],
  })
  const sheetQ = both => setAsk({
    title: both ? 'Unlink everything?' : 'Unlink function sheet?',
    body: both ? `Affects the function sheet and ${floorName}.` : 'Affects the function sheet.',
    choices: [
      { label: 'Delete sheet', kind: 'danger', run: async () => { await dropSheets(); if (both) await unFloor(); onDone() } },
      { label: 'Unlink and keep both', kind: 'primary', run: async () => { await splitSheets(ev.id); if (both) await unFloor(); onDone() } },
    ],
  })
  if (ask) return <Ask {...ask} onClose={() => setAsk(null)} />
  return (
    <Sheet title={`Settings: ${ev.title}`} onClose={onClose} footer={<button className="btn" onClick={onClose}>Done</button>}>
      <div className="picklist">
        {floorName && <button className="pickrow" onClick={floorQ}>Unlink floor plan</button>}
        {hasSheet && <button className="pickrow" onClick={() => sheetQ(false)}>Unlink function sheet</button>}
        {floorName && hasSheet && <button className="pickrow" onClick={() => sheetQ(true)}>Unlink everything</button>}
      </div>
    </Sheet>
  )
}

// Deleting an event that has a function sheet or floor plan: say what it touches, offer to keep the sheet.
export function DeleteLinked({ ev, floorName, hasSheet, onDelete, onClose }) {
  return (
    <Ask title={`Delete ${ev.title}?`} body={hasSheet && floorName ? `Affects its function sheet and ${floorName}, which stays in T's Tables.` : hasSheet ? 'Affects its function sheet.' : `Affects ${floorName}, which stays in T's Tables.`} onClose={onClose}
      choices={[
        ...(hasSheet ? [{ label: 'Unlink and keep both', kind: 'primary', run: async () => { await splitSheets(ev.id); await onDelete() } }] : []),
        { label: 'Delete', kind: 'danger', run: onDelete },
      ]} />
  )
}
