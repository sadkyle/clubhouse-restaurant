import { useState } from 'react'
import { createDraftEvent } from '../lib/club.js'
import { today, addDays } from '../lib/time.js'
import { Sheet } from '../ui.jsx'

// New event: a blank event sheet, or the Event Wizard. Either makes a new draft event at once
// (it joins the calendar once it has a title and a time; a blank one nobody fills in goes away).
export function NewSheet({ go, mon, onClose }) {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  // A new event lands on today when this week is showing, otherwise on the Monday of the week showing.
  const day = mon && mon !== addDays(today(), -((new Date().getDay() + 6) % 7)) ? mon : today()
  const start = async wizard => {
    setBusy(true); setErr('')
    try { const e = await createDraftEvent(day); go(`/function-sheets/${e.id}${wizard ? '?build=1' : ''}`) } catch (x) { setErr(x.message); setBusy(false) }
  }
  return (
    <Sheet title="New event" onClose={onClose}>
      {err && <div className="formerr">{err}</div>}
      <div className="bpick two-up">
        <button className="bopt" disabled={busy} onClick={() => start(false)}><b>Blank sheet</b></button>
        <button className="bopt" disabled={busy} onClick={() => start(true)}><b>Event wizard</b></button>
      </div>
    </Sheet>
  )
}
