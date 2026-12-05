// One modal frame for new reservations, walk-ins and the wait list:
// centered title, search tabs, a section bar whose labels become the confirmed choices, Cancel / Next.
import { useEffect, useMemo, useRef, useState } from 'react'
import { Sheet, Field, PinSheet, Stepper, useDragBox } from './ui.jsx'
import { FloorMap } from './Floor.jsx'
import { useDayData, bookingIssues, saveBooking, sendEventRequest, Issues, Chosen, GuestSearch, FamilyChips, dinerOf } from './Booking.jsx'
import { loadFamily } from './Profile.jsx'
import { DietChips, partyDiet } from './Diet.jsx'
import { PersonPicker } from './People.jsx'
import { slots, fmtTime, fmtShort, fmtDate, mealFor, nowMin, fromMin, toMin, today, addDays, isClock24, closedReason } from './lib/time.js'
import { loadEventRanges } from './lib/floor.js'
import { fullName, OCCASIONS, occasionLabel } from './lib/rules.js'
import { can, tableStatus } from './lib/service.js'
import { lastFirst } from './lib/names.js'

const MODES = {
  reservation: { title: 'New Reservation', noun: 'Reservation', sections: ['Party', 'Time', 'Table', 'Occasion', 'Review'], cta: 'Confirm reservation' },
  walkin: { title: 'Walk-in', noun: 'Walk-in', sections: ['Party', 'Table', 'Review'], cta: 'Seat now' },
  waitlist: { title: 'Wait List', noun: 'Wait List', sections: ['Party', 'Room', 'Review'], cta: 'Add to wait list' },
}
const SEARCH_TABS = [
  { key: 'member', label: 'Member', placeholder: 'Search member directory', search: { status: 'member' }, type: 'member' },
  { key: 'reciprocal', label: 'Reciprocal', placeholder: 'Search reciprocal guests', search: { status: 'reciprocal' }, type: 'reciprocal', add: 'reciprocal' },
  { key: 'guestbook', label: 'Guest Book', placeholder: 'Search the guest book', search: { notStatus: 'member' }, type: 'unaffiliated', add: 'guest' },
]
const startTime = () => '18:00'
const half = n => Math.max(1, Math.floor(n / 2))
const tabTitle = (t, M) => (t.key === 'guestbook' ? 'Guest Book' : `${t.label} ${M.noun}`)
const uniq = list => [...new Map(list.filter(Boolean).map(p => [p.id, p])).values()]
const NEAR = 120 // minutes either side of a booking time that count as "taken" on the map

export function BookingModal({ mode = 'reservation', ctx, act, onClose, onSaved, preset = {}, dateFirst }) {
  const M = MODES[mode]
  const { settings, rooms, role, user } = ctx
  const isRes = mode === 'reservation'
  const [sec, setSec] = useState(0)
  const [done, setDone] = useState(() => new Set(preset.tables?.length ? ['Table'] : []))
  const [tab, setTab] = useState('member')
  const [lead, setLead] = useState(null)          // person row, or { name } for a typed walk-in / wait list name
  const [draft, setDraft] = useState('')
  const [extra, setExtra] = useState([])
  const [party, setParty] = useState(preset.party_size || 2)
  const [partyWas, setPartyWas] = useState(null)   // party size before diners raised it
  const [date, setDate] = useState(isRes ? preset.date || ctx.date : today())
  const [time, setTime] = useState(isRes ? '' : fromMin(Math.floor(nowMin() / 5) * 5))
  const [room, setRoom] = useState(preset.room || '')
  const [picks, setPicks] = useState((preset.tables || []).map(id => ({ room: preset.room, id })))   // [{ room, id }]
  const [multi, setMulti] = useState(false)
  const [notes, setNotes] = useState('')
  const noteRef = useRef(null)
  const [calOpen, setCalOpen] = useState(false)
  const [choosing, setChoosing] = useState(!!dateFirst && mode === 'reservation')
  const [occs, setOccs] = useState([])
  const occasion = occs.join(',')
  const [srvId, setSrvId] = useState('')
  const [partialAsk, setPartialAsk] = useState(null)
  const [tabOpen, setTabOpen] = useState(false)
  const drag = useDragBox()
  // iPad keyboard (trial): fit the window to the space above the keyboard and tuck the section bar and notes away.
  const [kb, setKb] = useState(null)
  const [inNotes, setInNotes] = useState(false)
  useEffect(() => {
    const vv = window.visualViewport
    if (!vv) return
    const f = () => setKb(window.innerHeight - vv.height > 120 ? { h: Math.round(vv.height), top: Math.round(vv.offsetTop) } : null)
    vv.addEventListener('resize', f); vv.addEventListener('scroll', f); f()
    return () => { vv.removeEventListener('resize', f); vv.removeEventListener('scroll', f) }
  }, [])
  const [family, setFamily] = useState([])
  useEffect(() => {
    let live = true
    setFamily([])
    if (lead?.id) loadFamily(lead).then(f => { if (live) setFamily(f.filter(x => x.id !== lead.id)) }).catch(() => {})
    return () => { live = false }
  }, [lead?.id])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [sent, setSent] = useState(false)
  const [ask, setAsk] = useState(null)            // { title, text, ok, okLabel }
  const [pin, setPin] = useState(null)            // { reason, ok }
  const [capOk, setCapOk] = useState(null)        // time whose cap was accepted
  const [roomNote, setRoomNote] = useState('')
  const [full, setFull] = useState(false)
  const day = useDayData(date, ctx)
  const dateInput = useRef(null)
  const T = SEARCH_TABS.find(t => t.key === tab)
  const S = M.sections
  const cur = S[sec]

  const leadName = lead ? (lead.id ? fullName(lead) : lead.name) : ''
  const diners = [lead && (lead.id ? { name: leadName, person_id: lead.id, person: lead } : { name: leadName }), ...extra].filter(Boolean)
  const people = uniq([lead?.id && lead, ...extra.map(d => d.person)])
  useEffect(() => {
    if (diners.length > party) { if (partyWas === null) setPartyWas(party); setParty(diners.length) }
  }, [diners.length]) // eslint-disable-line react-hooks/exhaustive-deps
  const pdiet = partyDiet(people)
  const allergens = pdiet.allergies
  const roomObj = rooms.find(r => r.key === room)
  // Tables can span rooms: the first pick's room is the booking's room; others are stored as "room:table".
  const mainRoom = picks.length ? picks[0].room : room
  const tables = picks.map(p => (p.room === mainRoom ? p.id : `${p.room}:${p.id}`))
  const pickText = picks.map(p => p.id).join(' + ')
  const pickRooms = [...new Set(picks.map(p => rooms.find(r => r.key === p.room)?.name).filter(Boolean))].join(' + ')
  const t0 = time || startTime(date, ctx.meal, settings)
  const mapMeal = mealFor(t0, settings)

  // What the floor looks like at the booking time: bookings within two hours of it hold their tables.
  const mapRes = isRes
    ? day.reservations.filter(r => !['cancelled', 'no_show', 'finished'].includes(r.status) && Math.abs(toMin(r.time) - toMin(t0)) < NEAR).map(r => ({ ...r, meal: mapMeal }))
    : day.reservations
  const mapCtx = { reservations: mapRes, tableState: day.tableState, meal: isRes ? mapMeal : ctx.meal, date, settings }
  const statusAt = (rk, tid) => tableStatus(rk, tid, { ...mapCtx, roomOpen: true })
  const fits = r => r.tables.some(t => t.seats >= party && statusAt(r.key, t.id).status === 'open')

  const kind = isRes ? 'reservation' : mode
  const timeStates = useMemo(() => day.statesAt ? day.statesAt(isRes ? time : t0) : day.roomStates, [day, time, isRes, t0])
  const issues = bookingIssues({ kind, date, time: isRes ? time : t0, party, room: mainRoom, tables, people }, day, ctx).filter(i => mode !== 'waitlist' || i.key !== 'tbl')
  // Service hours: outside them, offer the nearest first or last seating. It never blocks.
  const spans = ['lunch', 'dinner'].map(ml => slots(date, ml, settings)).filter(l => l.length).map(l => [l[0], l[l.length - 1]])
  const outside = isRes && !!time && spans.length > 0 && !spans.some(([a, b]) => toMin(time) >= toMin(a) && toMin(time) <= toMin(b))
  const lastBefore = outside ? spans.map(x => x[1]).filter(x => toMin(x) < toMin(time)).pop() : null
  const firstAfter = outside ? spans.map(x => x[0]).find(x => toMin(x) > toMin(time)) : null
  if (outside) issues.unshift({ key: 'hours', step: 2, text: `${fmtTime(time)} is outside service hours.` })
  const capIssues = issues.filter(i => i.key === 'cap')
  const capHard = capIssues.some(i => i.pin)
  const occLabels = occs.map(v => OCCASIONS.find(o => o.value === v)?.label || v)
  const toggleOcc = v => setOccs(v === '' ? [] : occs.includes(v) ? occs.filter(x => x !== v) : [...occs, v])

  const value = {
    Party: `Table of ${party}`,
    Time: time ? fmtShort(time) : '',
    Table: picks.length ? `Table ${picks.map(p => p.id).join('+')}` : roomObj ? roomObj.name : '',
    Room: roomObj ? roomObj.name : 'No preference',
    Occasion: occs.length ? occLabels.join(', ') : 'None',
  }
  const label = (s, i) => (done.has(s) && value[s] ? value[s] : s)

  const go = n => {
    if (S[n] === 'Time' && !time) setTime(startTime(date, ctx.meal, settings))
    setSec(n); setErr(''); setRoomNote('')
  }
  const confirmSection = () => setDone(d => new Set(d).add(cur))

  // Next: a full time asks before moving on (soft) or needs a manager (hard).
  function next() {
    if (cur === 'Time' && capIssues.length && capOk !== time) {
      const pass = () => { setCapOk(time); confirmSection(); go(sec + 1) }
      if (capHard && !can(role, 'override')) return setPin({ reason: capIssues.map(i => i.text).join(' '), ok: pass })
      return setAsk({ title: "You're overbooking this time", text: capIssues.map(i => i.text).join(' '), okLabel: 'Continue', ok: pass })
    }
    confirmSection(); go(sec + 1)
  }

  function missing() {
    if (draft.trim() && !lead) return [0, 'Pick a name from the list, or clear the search.']
    if (mode !== 'walkin' && !leadName) return [0, 'Search for who this is for.']
    if (isRes && !time) return [S.indexOf('Time'), 'Pick a time.']
    if (isRes && !room) return [S.indexOf('Table'), 'Pick a room.']
    if (mode === 'walkin' && !picks.length) return [S.indexOf('Table'), 'Pick a table.']
    return null
  }

  const approvalIssues = issues.filter(i => i.pin && !(i.key === 'cap' && capOk === time))
  async function save(approvedBy, arrivedCount) {
    setBusy(true); setErr('')
    try {
      const base = {
        party_size: party, room: mainRoom || null, tables, notes: notes.trim(), account_id: lead?.id || null, name: leadName || 'Walk-in',
        booking_type: lead?.id ? T.type : 'unaffiliated', created_by: user, ...(approvedBy ? { approved_by: approvedBy } : {}),
      }
      const dn = diners.length ? diners : [{ name: base.name }]
      let saved
      if (isRes) saved = await saveBooking(act, { ...base, kind: 'reservation', status: 'reserved', service_date: date, time, meal: mealFor(time, settings), occasion, occasion_note: '' }, dn)
      else if (mode === 'walkin') {
        const part = arrivedCount && arrivedCount < party
        saved = await saveBooking(act, { ...base, kind: 'walkin', status: part ? 'partial' : 'seated', service_date: ctx.date, time: t0, meal: ctx.meal, arrived: part ? arrivedCount : party, seated_at: new Date().toISOString(), server_id: srvId || null, occasion, occasion_note: '' }, dn)
        for (const t of picks) await act.setTable(ctx.date, ctx.meal, t.room, t.id, { status: null })
      } else saved = await saveBooking(act, { ...base, kind: 'waitlist', status: 'waitlist', service_date: ctx.date, time: t0, meal: ctx.meal, tables: [] }, dn)
      onSaved(saved)
    } catch (e) { setErr(e.message); setBusy(false) }
  }
  function tryConfirm(arrivedCount) {
    const m = missing()
    if (m) { go(m[0]); setErr(m[1]); return }
    if (approvalIssues.length && !can(role, 'override')) return setPin({ reason: approvalIssues.map(i => i.text).join(' '), ok: who => save(who, arrivedCount) })
    save(approvalIssues.length ? user : null, arrivedCount)
  }
  async function toTeresa() {
    if (!leadName) { setErr('Search for who the reservation is for first.'); return }
    setBusy(true); setErr('')
    try {
      await sendEventRequest({ name: leadName, party, date, time: time ? fmtTime(time) : '', room: roomObj?.name || '', phone: lead?.phone || '', email: lead?.email || '',
        notes: [occasion && occasionLabel({ occasion }), notes.trim()].filter(Boolean).join('. '), from: user })
      setSent(true)
    } catch (e) { setErr(e.message) }
    setBusy(false)
  }

  const pickTable = t => {
    const tb = roomObj.tables.find(x => x.id === t.id)
    const on = picks.some(p => p.room === room && p.id === t.id)
    if (on) return setPicks(picks.filter(p => !(p.room === room && p.id === t.id)))
    const pick = { room, id: t.id }
    if (multi) return setPicks([...picks, pick])
    if (tb && tb.seats < party) return setAsk({ title: "This table won't fit that many guests", text: `Table ${tb.label} seats ${tb.seats}. The party is ${party}.`, okLabel: 'Book anyway', ok: () => setPicks([pick]) })
    setPicks([pick])
  }
  // An event in the room at the booking time still lets the room be picked; saving it takes a manager PIN.
  const pickRoom = r => {
    const st = timeStates[r.key]
    if (st && !st.open && !st.event) { setRoomNote('Room closed'); return false }
    setRoomNote(st?.event ? `${st.event.name} is in this room then` : ''); setRoom(r.key); if (!multi) setPicks([]); return true
  }

  if (choosing) {
    const live = day.reservations.filter(r => !['cancelled', 'no_show'].includes(r.status) && r.kind !== 'waitlist')
    const shut = closedReason(date, settings)
    const evs = [...new Map(Object.values(day.roomStates).map(x => x.event).filter(Boolean).map(e => [e.id || e.name, e])).values()]
    return (
      <div className="scrim" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
        <div className="sheet calstep" role="dialog" aria-label="Pick a date" style={drag.box}>
          <div className="wizhd" {...drag.handle}><h2>New Reservation</h2><button className="x" onClick={onClose} aria-label="Close">×</button></div>
          <div className="calstepbody">
            <Calendar inline bare value={date} settings={settings} rooms={rooms} onPick={d => { setDate(d); setCapOk(null) }} />
            <div className="dayinfo" aria-live="polite">
              <h3>{fmtDate(date, { weekday: 'long', month: 'long', day: 'numeric' })}</h3>
              {shut ? <div className="dishut">{shut.replace(' today', '')}</div> : <>
                {evs.map(e => <div key={e.id || e.name} className="dievent">{e.name}</div>)}
                <div className="dirooms">
                  {rooms.filter(r => r.tables.length).map(r => {
                    const st = day.roomStates[r.key]
                    const w = st?.event?.win
                    return <div key={r.key} className={'diroom' + (st && !st.open && !w ? ' off' : '')}><span className="dot" />{r.name}<small>{!day.ready ? '' : w ? `Event ${fmtTime(fromMin(w[0]))} to ${fmtTime(fromMin(w[1]))}` : st && !st.open ? (st.event ? 'Event' : 'Closed') : 'Open'}</small></div>
                  })}
                </div>
                {day.ready && <div className="dicount"><b>{live.length}</b> reservation{live.length === 1 ? '' : 's'} · <b>{live.reduce((n, r) => n + r.party_size, 0)}</b> covers</div>}
              </>}
            </div>
          </div>
          <div className="sheetft wizft">
            <button className="btn big" style={{ flex: 1 }} onClick={onClose}>Cancel</button>
            <button className="btn big primary" style={{ flex: 2 }} onClick={() => setChoosing(false)}>Next ›</button>
          </div>
        </div>
      </div>
    )
  }

  if (sent) return (
    <Sheet title="Sent to Teresa" onClose={onClose} footer={<button className="btn big primary" style={{ flex: 1 }} onClick={onClose}>Done</button>}>
      <p>The request for {leadName} ({party} guests, {fmtDate(date)}{time ? ` at ${fmtTime(time)}` : ''}) is in Teresa's inbox.</p>
    </Sheet>
  )

  const roomServer = roomObj && (() => { const sc = day.sections?.find(x => x.room === room && x.meal === ctx.meal); return sc && (ctx.servers || []).find(x => x.id === sc.server_id) })()
  const secIssues = issues.filter(i => (i.step === 1 && cur === 'Party') || (i.step === 2 && cur === 'Time') || (i.step === 3 && (cur === 'Table' || cur === 'Room')))
  const mapOn = (cur === 'Table') && roomObj && day.ready
  const map = roomObj && <FloorMap numbers room={roomObj} state={{ ...(day.roomStates[room] || { open: true }), open: true, event: null }} ctx={mapCtx} types={ctx.types} highlight={picks.filter(p => p.room === room).map(p => p.id)} onTable={pickTable} />

  return (
    <div className={'scrim' + (kb ? ' kbd' : '')} style={kb ? { top: kb.top, height: kb.h, bottom: 'auto' } : undefined} onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className={'sheet wizard' + (kb && !inNotes ? ' kbtuck' : '')} role="dialog" aria-label={M.title} style={kb ? { height: kb.h - 12, maxHeight: kb.h - 12 } : drag.box}>
        <div className={'wizhd' + (isRes ? ' withdate' : '')} {...drag.handle}>
          <div className="titlesel">
            <button className="titlebtn" aria-haspopup="listbox" aria-expanded={tabOpen} onClick={() => setTabOpen(!tabOpen)}><h2>{tabTitle(T, M)}</h2><i>▾</i></button>
            {tabOpen && (
              <div className="titlelist" role="listbox" aria-label="Booking type">
                {SEARCH_TABS.map(t => <button key={t.key} role="option" aria-selected={tab === t.key} className={tab === t.key ? 'on' : ''}
                  onClick={() => { if (tab !== t.key) { setTab(t.key); setLead(null); setDraft('') } setTabOpen(false) }}>{tabTitle(t, M)}</button>)}
              </div>
            )}
          </div>
          {isRes && (
            <div className="datesel">
              <button className={'datebtn' + (calOpen ? ' on' : '')} aria-haspopup="dialog" aria-expanded={calOpen} onClick={() => setCalOpen(!calOpen)}>
                {fmtDate(date, { weekday: 'long', month: 'short', day: 'numeric' })}<i>▾</i>
              </button>
              {calOpen && <Calendar value={date} settings={settings} rooms={rooms} onPick={d => { setDate(d); setCalOpen(false); setCapOk(null) }} onClose={() => setCalOpen(false)} />}
            </div>
          )}
          <button className="x" onClick={onClose} aria-label="Close">×</button>
        </div>

        {mapOn ? (
          lead && <div className="wizsearch slim"><b>{lead.id ? lastFirst(leadName) : leadName}</b>{lead.member_number && <span className="numtag">#{lead.member_number}</span>}</div>
        ) : (
          <div className="wizsearch">
            {lead ? <Chosen big p={lead.id ? lead : { first_name: lead.name }} onClear={() => setLead(null)} />
              : <GuestSearch key={tab} big search={T.search} placeholder={T.placeholder} newStatus={T.add || null} allowTyped={!isRes} onDraft={setDraft} bad={!!err && !!draft.trim()}
                onPick={p => { setLead(p.id ? p : { name: p.name }); setDraft(''); setErr('') }} autoFocus={!preset.tables} />}
          </div>
        )}

        <div className="secbar" role="tablist" aria-label="Sections" style={{ '--i': sec, '--n': S.length }}>
          {S.map((s, i) => (
            <button key={s} role="tab" aria-label={s} aria-selected={sec === i} className={(sec === i ? 'on' : '') + (label(s) !== s ? ' set' : '')} onClick={() => go(i)}>{label(s)}</button>
          ))}
          <i className="slider" />
        </div>

        <div className={'sheetbody wizbody' + (mapOn ? ' mapmode' : '')}>
          {cur === 'Party' && (
            <div className="wizcenter">
              <h3>How many guests?</h3>
              <div className="bigstep">
                <button onClick={() => setParty(Math.max(1, party - 1))} aria-label="Fewer">−</button>
                <span>{party}</span>
                <button onClick={() => setParty(Math.min(60, party + 1))} aria-label="More">+</button>
              </div>
              {isRes && secIssues.length > 0 && <div className="brassbox" style={{ textAlign: 'center' }}>{secIssues.map(i => <div key={i.text}>{i.text}</div>)}
                <div className="row" style={{ justifyContent: 'center', marginTop: 8 }}><button className="btn" disabled={busy} onClick={toTeresa}>Send to Teresa as event</button></div></div>}
            </div>
          )}

          {cur === 'Time' && (
            <div className="stack">
              <div className="timerow">
                <TimeWheel value={t0} onChange={setTime} />
                {(lastBefore || firstAfter) && <div className="seatsugg">
                  {lastBefore && <button className="btn" onClick={() => setTime(lastBefore)}>Last seating at <b>{fmtShort(lastBefore)}</b></button>}
                  {firstAfter && <button className="btn" onClick={() => setTime(firstAfter)}>First seating at <b>{fmtShort(firstAfter)}</b></button>}
                </div>}
                {secIssues.filter(i => i.key !== 'hours').length > 0 && <div className="sidenote">{secIssues.filter(i => i.key !== 'hours').map(i => <div key={i.text}>{i.text}</div>)}</div>}
              </div>
            </div>
          )}

          {(cur === 'Table' || cur === 'Room') && (
            <div className={mapOn ? 'mapstack' : 'stack'}>
              <div className="roombar">
                <RoomSelect rooms={rooms.filter(r => r.tables.length)} value={room} states={timeStates} fits={cur === 'Table' ? fits : null}
                  none={cur === 'Room' ? 'No preference' : null} onPick={pickRoom} onNone={() => { setRoom(''); setRoomNote('') }} />
                {cur === 'Table' && <label className="multichk"><input type="checkbox" checked={multi} onChange={e => { setMulti(e.target.checked); if (!e.target.checked && picks.length > 1) setPicks(picks.slice(0, 1)) }} />Select multiple tables</label>}
                {mapOn && <button className="btn sm expand" onClick={() => setFull(true)} aria-label="Full screen floor plan">⤢</button>}
              </div>
              {roomNote && <div className="sidenote center">{roomNote}</div>}
              {mapOn && <div className="wizmap big">{map}</div>}
              <Issues list={secIssues} />
            </div>
          )}

          {cur === 'Occasion' && (
            <div className="stack">
              <h3 className="wiztitle">Are we celebrating today?</h3>
              <div className="occgrid">
                {OCCASIONS.map(o => <button key={o.value || 'none'} aria-pressed={o.value ? occs.includes(o.value) : !occs.length} className={'opt' + ((o.value ? occs.includes(o.value) : !occs.length) ? ' on' : '')} onClick={() => toggleOcc(o.value)}>{o.label}</button>)}
              </div>
            </div>
          )}

          {cur === 'Review' && (
            <div className="stack tight">
              <div className="revhead">
                <b>{leadName ? (lead?.id ? lastFirst(leadName) : leadName) : mode === 'walkin' ? 'Walk-in' : 'No guest chosen'}</b>
                {lead?.member_number && <span className="numtag">#{lead.member_number}</span>}
                {lead?.id && <span className="dchips"><DietChips p={lead} small /></span>}
              </div>
              {allergens.length > 0 && <div className="allergy"><small>ALLERGY ALERT</small><b>{allergens.join(', ')}</b></div>}
              <div className="revgrid">
                {[
                  isRes && ['Date', 'Date', fmtDate(date, { weekday: 'short', month: 'short', day: 'numeric' })],
                  ['Time', 'Time', isRes ? (time ? `${fmtShort(time)} · ${mealFor(time, settings) === 'lunch' ? 'Lunch' : 'Dinner'}` : '—') : `${fmtShort(t0)} · Now`],
                  ['Party', 'Party', `${party} guest${party === 1 ? '' : 's'}`],
                  mode !== 'waitlist' && ['Table', 'Table', picks.length ? `${pickText} · ${pickRooms}` : roomObj ? roomObj.name : '—'],
                  mode === 'waitlist' && ['Room', 'Room', roomObj ? roomObj.name : 'No preference'],
                  mode !== 'waitlist' && ['Occasion', 'Occasion', occs.length ? occLabels.join(' + ') : 'None'],
                  ['Notes', 'Notes', notes.trim() || '—'],
                ].filter(Boolean).map(([to, k, v]) => <button key={k} className="revcell" onClick={() => (to === 'Date' ? setCalOpen(true) : to === 'Notes' ? noteRef.current?.focus() : S.includes(to) && go(S.indexOf(to)))}><span>{k}</span><b>{v}</b></button>)}
              </div>
              {mode === 'walkin' && <>
                <div className="occgrid small" aria-label="Occasion">
                  {OCCASIONS.filter(o => o.value).map(o => <button key={o.value} aria-pressed={occs.includes(o.value)} className={'opt' + (occs.includes(o.value) ? ' on' : '')} onClick={() => toggleOcc(o.value)}>{o.label}</button>)}
                </div>
                <select className="in" value={srvId} onChange={e => setSrvId(e.target.value)} aria-label="Server">
                  <option value="">{roomServer ? `Server: ${roomServer.name}` : 'No server assigned'}</option>
                  {(ctx.serversOn || []).map(x => <option key={x.id} value={x.id}>{x.name}</option>)}
                </select>
              </>}
              {mode !== 'waitlist' && (
                <div className="diners compact">
                  <div className="dhd"><span className="lbl" style={{ margin: 0 }}>Add diners</span>{partyWas !== null && partyWas !== party && <span className="partybump">Party {partyWas} → {party}</span>}</div>
                  {extra.map((d, i) => (
                    <div className="drow" key={i}>
                      <span className="nm">{d.person_id ? lastFirst(d.person ? fullName(d.person) : d.name) : d.name}</span>
                      {d.person?.member_number && <span className="note">#{d.person.member_number}</span>}
                      <DietChips p={d.person} small />
                      <button className="x" aria-label={`Remove ${d.name}`} onClick={() => setExtra(extra.filter((_, j) => j !== i))}>×</button>
                    </div>
                  ))}
                  <div className="drow slot">
                    {(() => {
                      const ids = new Set(diners.map(d => d.person_id))
                      const fam = family.filter(p => !ids.has(p.id))
                      return fam.length > 0 && <FamilyChips family={fam} onPick={p => setExtra(x => [...x, dinerOf(p)])} />
                    })()}
                    <PersonPicker allowNew aria="Add a diner" exclude={diners.map(d => d.person_id).filter(Boolean)} onPick={p => setExtra(x => [...x, p.id ? dinerOf(p) : { name: p.name }])} />
                  </div>
                </div>
              )}
              <Issues list={issues.filter(i => !(i.key === 'cap' && capOk === time))} />
            </div>
          )}
        </div>

        <div className="notesbar">
          <label htmlFor="bm-notes">Details and notes</label>
          <input id="bm-notes" ref={noteRef} className="in" value={notes} onChange={e => setNotes(e.target.value)} onFocus={() => setInNotes(true)} onBlur={() => setInNotes(false)} />
        </div>

        <div className="sheetft wizft">
          {err && <span className="err" style={{ flexBasis: '100%' }}>{err}</span>}
          <button className="btn big" style={{ flex: 1 }} onClick={onClose}>Cancel</button>
          {sec < S.length - 1
            ? <button className="btn big primary" style={{ flex: 2 }} onClick={next}>Next ›</button>
            : <>
              {isRes && issues.some(i => i.key === 'big') && <button className="btn big" disabled={busy} onClick={toTeresa}>Send to Teresa</button>}
              {mode === 'walkin' && <button className="btn big partial" disabled={busy || party < 2} onClick={() => setPartialAsk(half(party))}>Partially seat</button>}
              <button className="btn big primary" style={{ flex: 2 }} disabled={busy} onClick={() => tryConfirm()}>{approvalIssues.length && !can(role, 'override') ? 'Manager approval' : M.cta}</button>
            </>}
        </div>
      </div>

      {full && roomObj && (
        <div className="fullmap" role="dialog" aria-label={`${roomObj.name} floor plan`}>
          <div className="fullmaphd"><b>{roomObj.name}</b>{picks.length > 0 && <span className="tpill">{pickText}</span>}<button className="x" onClick={() => setFull(false)} aria-label="Close full screen">×</button></div>
          <div className="fullmapbody">{map}</div>
        </div>
      )}
      {ask && (
        <Sheet title={ask.title} onClose={() => setAsk(null)}
          footer={<><button className="btn big" style={{ flex: 1 }} onClick={() => setAsk(null)}>Back</button><button className="btn big primary" style={{ flex: 2 }} onClick={() => { const f = ask.ok; setAsk(null); f() }}>{ask.okLabel}</button></>}>
          <p style={{ margin: 0 }}>{ask.text}</p>
        </Sheet>
      )}
      {partialAsk !== null && (
        <Sheet title="Partially seat" onClose={() => setPartialAsk(null)}
          footer={<><button className="btn big" style={{ flex: 1 }} onClick={() => setPartialAsk(null)}>Back</button><button className="btn big primary" style={{ flex: 2 }} onClick={() => { const n = partialAsk; setPartialAsk(null); tryConfirm(n) }}>Seat {partialAsk} of {party}</button></>}>
          <div className="row" style={{ justifyContent: 'center' }}><span className="lbl" style={{ margin: 0 }}>Arrived</span><Stepper value={partialAsk} min={1} max={party - 1} onChange={setPartialAsk} /></div>
        </Sheet>
      )}
      {pin && <PinSheet settings={settings} reason={pin.reason} onClose={() => setPin(null)} onOk={who => { const f = pin.ok; setPin(null); f(who) }} />}
    </div>
  )
}

/* Room dropdown: closed rooms are grayed and explain themselves; rooms with no open table for the party show in red. */
function RoomSelect({ rooms, value, states, fits, none, onPick, onNone }) {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  useEffect(() => {
    if (!open) return
    const away = e => { if (ref.current && !ref.current.contains(e.target)) setOpen(false) }
    document.addEventListener('pointerdown', away)
    return () => document.removeEventListener('pointerdown', away)
  }, [open])
  const cur = rooms.find(r => r.key === value)
  const stateOf = r => {
    const st = states[r.key]
    if (st && !st.open) return 'off'
    if (fits && !fits(r)) return 'full'
    return ''
  }
  return (
    <div className="roomsel" ref={ref}>
      <button className={'roombtn ' + (cur ? stateOf(cur) : '')} onClick={() => setOpen(!open)} aria-haspopup="listbox" aria-expanded={open}>
        <span>{cur ? cur.name : 'Select room'}</span><i>▾</i>
      </button>
      {open && (
        <div className="roomlist" role="listbox" aria-label="Rooms">
          {none && <button role="option" aria-selected={!value} className={!value ? 'on' : ''} onClick={() => { onNone(); setOpen(false) }}>{none}</button>}
          {rooms.map(r => {
            const s = stateOf(r)
            return <button key={r.key} role="option" aria-selected={r.key === value} aria-disabled={s === 'off'} className={[s, r.key === value ? 'on' : ''].join(' ')}
              onClick={() => { onPick(r); setOpen(false) }}>{r.name}</button>
          })}
        </div>
      )}
    </div>
  )
}

/* Time wheel: hour (loops), minute in 15s, AM/PM, or hour 0–23 with the 24-hour clock. Touch, mouse drag, wheel, keys. */
const ITEM = 44
const H12 = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]
const H24 = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'))
const MINS = ['00', '15', '30', '45']
const HALVES = ['AM', 'PM']

export function TimeWheel({ value, onChange }) {
  const c24 = isClock24()
  const m = toMin(value)
  const h24 = Math.floor(m / 60)
  const mi = Math.min(3, Math.round((m % 60) / 15))
  const ai = h24 < 12 ? 0 : 1
  const hi = c24 ? h24 : (h24 + 11) % 12
  const setH = i => onChange(fromMin((c24 ? i : (H12[i] % 12) + ai * 12) * 60 + Number(MINS[mi])))
  const setM = i => onChange(fromMin(h24 * 60 + Number(MINS[i])))
  const setA = i => onChange(fromMin(((h24 % 12) + i * 12) * 60 + Number(MINS[mi])))
  return (
    <div className="wheel" role="group" aria-label="Time">
      <WheelCol label="Hour" items={c24 ? H24 : H12} index={hi} onIndex={setH} loop />
      <span className="wheelsep">:</span>
      <WheelCol label="Minute" items={MINS} index={mi} onIndex={setM} />
      {!c24 && <WheelCol label="AM or PM" items={HALVES} index={ai} onIndex={setA} />}
      <i className="wheelband" />
    </div>
  )
}

const mod = (a, n) => ((a % n) + n) % n

function WheelCol({ items, index, onIndex, label, loop }) {
  const n = items.length
  const copies = loop ? 9 : 1, mid = loop ? 4 : 0
  const list = loop ? Array.from({ length: n * copies }, (_, p) => items[p % n]) : items
  const ref = useRef(null)
  const timer = useRef(null)
  const first = useRef(true)
  const drag = useRef(null)
  const latest = useRef({ index, onIndex })
  latest.current = { index, onIndex }

  const posOf = el => Math.round(el.scrollTop / ITEM)
  const nearest = (p0, i) => {
    if (!loop) return i
    const base = p0 - mod(p0, n) + i
    return [base - n, base, base + n].reduce((a, b) => (Math.abs(b - p0) < Math.abs(a - p0) ? b : a))
  }
  useEffect(() => {
    const el = ref.current
    if (!el) return
    if (first.current) { el.scrollTop = (mid * n + index) * ITEM; first.current = false; return }
    const p0 = posOf(el)
    if (mod(p0, n) === index && !drag.current) return
    if (drag.current) return
    el.scrollTo({ top: nearest(p0, index) * ITEM, behavior: 'smooth' })
  }, [index]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => clearTimeout(timer.current), [])

  const settle = () => {
    const el = ref.current
    if (!el || drag.current) return
    const p = Math.max(0, Math.min(list.length - 1, posOf(el)))
    const i = mod(p, n)
    if (loop && Math.abs(Math.floor(p / n) - mid) > 2) el.scrollTop = (mid * n + i) * ITEM
    if (i !== latest.current.index) latest.current.onIndex(i)
  }
  const onScroll = () => { clearTimeout(timer.current); timer.current = setTimeout(settle, 110) }
  const onKey = e => {
    const step = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0
    if (!step) return
    e.preventDefault()
    const i = index + step
    if (loop) onIndex(mod(i, n)); else if (i >= 0 && i < n) onIndex(i)
  }
  // Press and drag with a mouse (touch already scrolls natively).
  const down = e => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return
    const el = ref.current
    drag.current = { y: e.clientY, top: el.scrollTop, moved: false, id: e.pointerId }
  }
  const move = e => {
    const d = drag.current
    if (!d) return
    const dy = e.clientY - d.y
    if (!d.moved && Math.abs(dy) > 3) { d.moved = true; ref.current.style.scrollSnapType = 'none'; ref.current.setPointerCapture?.(d.id) }
    if (d.moved) ref.current.scrollTop = d.top - dy
  }
  const up = () => {
    const d = drag.current
    if (!d) return
    const el = ref.current
    drag.current = null
    el.style.scrollSnapType = ''
    if (d.moved) { el.scrollTo({ top: posOf(el) * ITEM, behavior: 'smooth' }); clickBlock.current = true; setTimeout(() => { clickBlock.current = false }, 0) }
    onScroll()
  }
  const clickBlock = useRef(false)
  const tap = p => {
    if (clickBlock.current) return
    ref.current.scrollTo({ top: p * ITEM, behavior: 'smooth' })
    if (!loop) onIndex(p)
  }
  return (
    <div className="wheelcol" ref={ref} onScroll={onScroll} onKeyDown={onKey} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
      tabIndex={0} role="listbox" aria-label={label}>
      {list.map((it, p) => (
        <div key={p} role="option" aria-selected={mod(p, n) === index} className={'wheelitem' + (mod(p, n) === index ? ' on' : '')} onClick={() => tap(p)}>{it}</div>
      ))}
    </div>
  )
}

/* Pop-out month calendar for the booking date. Days with events get a marker; closed days are dimmed. */
export function Calendar({ value, settings, rooms, onPick, onClose, inline, past: allowPast, onToday, bare }) {
  const [month, setMonth] = useState(value.slice(0, 7))
  const [events, setEvents] = useState([])
  const [peek, setPeek] = useState(value)
  const ref = useRef(null)
  useEffect(() => { loadEventRanges().then(setEvents).catch(() => {}) }, [])
  useEffect(() => {
    if (inline) return
    const away = e => { if (ref.current && !ref.current.contains(e.target) && !e.target.closest('.calpop, .datebtn, .calopener')) onClose() }
    document.addEventListener('pointerdown', away)
    return () => document.removeEventListener('pointerdown', away)
  }, [onClose, inline])
  const [y, m] = month.split('-').map(Number)
  const first = new Date(y, m - 1, 1)
  const days = new Date(y, m, 0).getDate()
  const iso = d => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
  const shift = n => { const d = new Date(y, m - 1 + n, 1); setMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`) }
  const evOn = d => events.filter(e => d >= e.start && d <= e.end)
  const t = today()
  const cells = [...Array(first.getDay()).fill(null), ...Array.from({ length: days }, (_, i) => iso(i + 1))]
  const peekEv = evOn(peek)
  const peekClosed = closedReason(peek, settings)
  const roomName = k => rooms.find(r => r.key === k)?.name || k
  return (
    <div className={'calpop' + (inline ? ' inline' : '')} ref={ref} role={inline ? undefined : 'dialog'} aria-label="Pick a date">
      <div className="calhd">
        <button onClick={() => shift(-1)} aria-label="Previous month" disabled={!allowPast && month <= t.slice(0, 7)}>‹</button>
        <b>{first.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}</b>
        <button onClick={() => shift(1)} aria-label="Next month">›</button>
      </div>
      <div className="calgrid">
        {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, i) => <span key={i} className="dow">{d}</span>)}
        {cells.map((d, i) => {
          if (!d) return <span key={i} />
          const ev = evOn(d), closed = closedReason(d, settings), past = !allowPast && d < t
          return (
            <button key={d} disabled={past} aria-label={d} aria-pressed={d === value}
              className={['day', d === value && 'sel', d === t && 'today', closed && 'closed', ev.length && 'ev'].filter(Boolean).join(' ')}
              onPointerEnter={() => !past && setPeek(d)} onFocus={() => !past && setPeek(d)} onClick={() => onPick(d)}>
              {Number(d.slice(8))}{ev.length > 0 && <i />}
            </button>
          )
        })}
      </div>
      {!bare && <div className="calnote">
        {peekClosed ? <span className="closedtxt">{peekClosed.replace(' today', '')}</span>
          : peekEv.length ? peekEv.map(e => <span key={e.id} className="evtxt">{e.name}{e.rooms.length ? ` · ${e.rooms.map(roomName).join(', ')}` : ''}</span>)
          : <span className="okday">{fmtDate(peek, { weekday: 'long', month: 'short', day: 'numeric' })}</span>}
      </div>}
      {onToday && value !== t && <button className="btn caltoday" onClick={onToday}>Today</button>}
    </div>
  )
}
