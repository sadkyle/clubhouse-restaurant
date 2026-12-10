import { useEffect, useState } from 'react'
import { listEvents, sheetDaysIn, unlinkedFloorPlans, eventFromFloor, createDraftEvent } from '../lib/club.js'
import { today, addDays, fmtDate } from '../lib/time.js'
import { Sheet } from '../ui.jsx'

const SOURCES = [['blank', 'Blank'], ['calendar', 'Calendar event'], ['floor', 'Floor plan']]

// New sheet: Event Wizard or Blank Event Sheet, then where it starts from.
// Blank makes a new event at once (it joins the calendar once it has a title and a time).
export function NewSheet({ go, mon, onClose }) {
  const [mode, setMode] = useState(null) // 'wizard' | 'blank'
  const [src, setSrc] = useState('blank')
  const [cal, setCal] = useState(null)
  const [plans, setPlans] = useState(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  useEffect(() => {
    if (!mode) return
    const t = today()
    listEvents(t, addDays(t, 400), { outlook: 'events' }).then(async ev => {
      const sd = await sheetDaysIn(ev.map(e => e.id)).catch(() => [])
      setCal(ev.filter(e => !sd.some(s => s.event_id === e.id)))
    }).catch(() => setCal([]))
    unlinkedFloorPlans(t).then(setPlans).catch(() => setPlans([]))
  }, [mode])

  const open = id => go(`/function-sheets/${id}${mode === 'wizard' ? '?build=1' : ''}`)
  const run = async fn => {
    setBusy(true); setErr('')
    try { open(await fn()) } catch (e) { setErr(e.message); setBusy(false) }
  }
  // A blank event lands on today when this week is showing, otherwise on the Monday of the week showing.
  const blankDay = mon && mon !== addDays(today(), -((new Date().getDay() + 6) % 7)) ? mon : today()

  if (!mode) return (
    <Sheet title="New sheet" onClose={onClose}>
      <div className="bpick two-up">
        <button className="bopt" onClick={() => setMode('wizard')}><b>Event Wizard</b></button>
        <button className="bopt" onClick={() => setMode('blank')}><b>Blank Event Sheet</b></button>
      </div>
    </Sheet>
  )
  const list = src === 'calendar' ? cal : src === 'floor' ? plans : null
  return (
    <Sheet title={mode === 'wizard' ? 'Event Wizard' : 'Blank Event Sheet'} onClose={onClose}
      footer={<>
        <button className="btn" style={{ marginRight: 'auto' }} onClick={() => setMode(null)}>Back</button>
        <button className="btn" onClick={onClose}>Cancel</button>
        {src === 'blank' && <button className="btn primary" disabled={busy} onClick={() => run(async () => (await createDraftEvent(blankDay)).id)}>Start</button>}
      </>}>
      <div className="seg" role="tablist" aria-label="Start from">
        {SOURCES.map(([k, v]) => <button key={k} role="tab" aria-selected={src === k} className={src === k ? 'on' : ''} onClick={() => setSrc(k)}>{v}</button>)}
      </div>
      {err && <div className="formerr">{err}</div>}
      {list && !list.length && <p className="cdempty" style={{ margin: '12px 0 0' }}>{src === 'calendar' ? 'No calendar events without a sheet' : 'No unlinked floor plans'}</p>}
      {!!list?.length && (
        <div className="fspick" style={{ marginTop: 12 }}>
          {src === 'calendar' && list.map(e => (
            <button key={e.id} disabled={busy} onClick={() => open(e.id)}>
              <b>{e.title}</b>
              <small>{fmtDate(e.start_date)}{e.end_date !== e.start_date ? ` to ${fmtDate(e.end_date)}` : ''}</small>
            </button>
          ))}
          {src === 'floor' && list.map(p => (
            <button key={p.id} disabled={busy} onClick={() => run(async () => (await eventFromFloor(p)).id)}>
              <b>{p.name}</b>
              <small>{fmtDate(p.date)}{p.end !== p.date ? ` to ${fmtDate(p.end)}` : ''}</small>
            </button>
          ))}
        </div>
      )}
    </Sheet>
  )
}
