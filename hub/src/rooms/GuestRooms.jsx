import { useCallback, useEffect, useMemo, useState } from 'react'
import { canEdit } from '../lib/access.js'
import { today, addDays, parseYmd, ymd, fmtDate } from '../lib/time.js'
import { searchMembers, memberName } from '../lib/club.js'
import { Sheet, ExitApp, Field, Switch } from '../ui.jsx'
import { InvoiceEditor } from '../fsheets/Invoices.jsx'
import {
  ROOM_STATUS, STAY_STATUS, FLAGS, loadRooms, loadSettings, saveSettings, saveRoom, setRoomStatus, loadStays, getStay, freeRooms,
  searchGuests, createStay, updateStay, setStayRooms, moveStay, billLines, invoiceFor, nightsOf, stayDates, money,
} from './data.js'
import './rooms.css'

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const HELD = ['Storage', 'Out of Order', 'Attention Required']
const statusKey = s => String(s).toLowerCase().replace(/\s+/g, '-')

// Guest Rooms: room status for the chosen night on the left third, the month calendar on the rest.
// Reception and managers book and run stays; everyone else with the tool sees it and changes room status.
export function GuestRooms({ acc, go, sub }) {
  const editor = canEdit(acc.me, acc.tools, 'guest-rooms')
  const inv = sub?.match(/^invoices\/([0-9a-f-]{36})$/)
  if (inv) return <InvoiceEditor go={go} id={inv[1]} back="/guest-rooms" noSend />
  return <Board acc={acc} go={go} editor={editor} />
}

function Board({ go, editor }) {
  const t = today()
  const [month, setMonth] = useState(() => t.slice(0, 7))
  const [day, setDay] = useState(t)
  const [rooms, setRooms] = useState(null)
  const [stays, setStays] = useState([])
  const [set, setSet] = useState(null)
  const [modal, setModal] = useState(null) // 'settings' | { room } | { stay } | { book: { room, day } }
  const [err, setErr] = useState('')
  const first = `${month}-01`
  const gridStart = addDays(first, -parseYmd(first).getDay())
  const cells = useMemo(() => Array.from({ length: 42 }, (_, i) => addDays(gridStart, i)), [gridStart])
  const from = day < cells[0] ? day : cells[0]
  const to = addDays(day > cells[41] ? day : cells[41], 1)

  const load = useCallback(async () => {
    try {
      const [rs, ss, st] = await Promise.all([loadRooms(), loadStays(from, to), loadSettings()])
      setRooms(rs); setStays(ss); setSet(st); setErr('')
    } catch (e) { setErr(e.message) }
  }, [from, to])
  useEffect(() => { load() }, [load])

  const live = stays.filter(s => s.status !== 'canceled')
  const onNight = d => live.filter(s => s.check_in <= d && s.check_out > d)
  const stayIn = (room, d) => onNight(d).find(s => s.rooms.some(r => r.room_id === room.id))
  const statusOn = (room, s) => {
    if (day === t) return room.status
    if (s) return s.status === 'hold' || s.status === 'confirmed' ? 'Booked' : 'Occupied'
    return day > t && HELD.includes(room.status) ? room.status : 'Available'
  }
  const shift = n => { const d = parseYmd(first); d.setMonth(d.getMonth() + n); setMonth(ymd(d).slice(0, 7)) }
  const [y, m] = month.split('-').map(Number)
  const tapRoom = (r, s) => {
    if (day === t) setModal({ room: r.id })
    else if (s) setModal({ stay: s.id })
    else setModal({ book: { room: r.id, day } })
  }

  return (
    <div className="shell grx">
      <header className="shellbar calbar">
        <ExitApp />
        <span className="barttl hide-sm">Guest Rooms</span>
        <span className="grow" />
        <div className="calnav">
          <button className="hbtn icon" onClick={() => shift(-1)} aria-label="Previous month">‹</button>
          <b>{MONTHS[m - 1]} {y}</b>
          <button className="hbtn icon" onClick={() => shift(1)} aria-label="Next month">›</button>
        </div>
        <button className="hbtn today" onClick={() => { setMonth(t.slice(0, 7)); setDay(t) }}>Today</button>
        <span className="grow" />
        {editor && <button className="hbtn" onClick={() => setModal({ book: { day: day >= t ? day : t } })}>+ Book</button>}
        {editor && <button className="hbtn" onClick={() => setModal('settings')}>Settings</button>}
      </header>
      {err && <div className="formerr" style={{ margin: '12px 16px 0' }}>{err}</div>}
      {rooms && (
        <div className="grboard">
          <section className="grstatus" aria-label="Rooms">
            <div className="grhead"><span>{day === t ? 'Tonight' : fmtDate(day, { weekday: 'long', month: 'long', day: 'numeric' })}</span></div>
            {rooms.map(r => {
              const s = stayIn(r, day)
              const st = statusOn(r, s)
              return (
                <button key={r.id} className="grroom" disabled={day !== t && !s && (!editor || day < t)} onClick={() => tapRoom(r, s)}>
                  <span className="grname"><b>{r.name}</b><small>{r.setup}</small></span>
                  <span className="grwho">{s ? s.guest : ''}</span>
                  <span className={'grst st-' + statusKey(st)}>{st}</span>
                </button>
              )
            })}
          </section>
          <section className="cmonth grmonth" aria-label="Room calendar">
            <div className="cmdow">{DOW.map(d => <span key={d}>{d}</span>)}</div>
            <div className="cmgrid">
              {cells.map(d => {
                const night = onNight(d)
                const taken = rooms.map(r => night.find(s => s.rooms.some(x => x.room_id === r.id)))
                const n = taken.filter(Boolean).length
                return (
                  <button key={d} className={'cmday' + (d.slice(0, 7) !== month ? ' out' : '') + (d === t ? ' today' : '') + (d === day ? ' sel' : '')}
                    aria-label={`${fmtDate(d)}${n ? `, ${n} booked` : ''}`} onClick={() => setDay(d)}>
                    <span className="cmn">{Number(d.slice(8))}</span>
                    {n > 0 && (
                      <span className="grpips">
                        {taken.map((s, i) => <i key={i} className={s ? 'sb-' + s.status + (s.no_show ? ' noshow' : '') : ''} />)}
                      </span>
                    )}
                    {n > 0 && <span className="grcount">{n} of {rooms.length}</span>}
                  </button>
                )
              })}
            </div>
          </section>
        </div>
      )}

      {modal?.room && <RoomSheet room={rooms.find(r => r.id === modal.room)} stay={stayIn(rooms.find(r => r.id === modal.room), t)} onClose={() => setModal(null)}
        onStatus={async st => { await setRoomStatus(modal.room, st).catch(e => setErr(e.message)); setModal(null); load() }}
        onOpen={s => setModal({ stay: s.id })} />}
      {modal?.book && set && <BookSheet rooms={rooms} start={modal.book} onClose={() => setModal(null)} onMade={id => { load(); setModal({ stay: id }) }} />}
      {modal?.stay && set && <StayCard id={modal.stay} rooms={rooms} set={set} editor={editor} go={go} onClose={() => { setModal(null); load() }} onChanged={load} />}
      {modal === 'settings' && set && <SettingsSheet rooms={rooms} set={set} onClose={() => setModal(null)} onSaved={() => { setModal(null); load() }} />}
    </div>
  )
}

// A room: set its status; open tonight's booking.
function RoomSheet({ room, stay, onClose, onStatus, onOpen }) {
  return (
    <Sheet title={room.name} sub={room.setup} onClose={onClose}>
      {stay && <button className="grtonight" onClick={() => onOpen(stay)}><b>{stay.guest}</b><small>{stayDates(stay)}</small></button>}
      <div className="grpick">
        {ROOM_STATUS.map(s => (
          <button key={s} className={'st-' + statusKey(s) + (room.status === s ? ' on' : '')} aria-pressed={room.status === s} onClick={() => onStatus(s)}>{s}</button>
        ))}
      </div>
    </Sheet>
  )
}

// + Book: sponsor, dates, rooms, guest. Saves as a Hold.
function BookSheet({ rooms, start, onClose, onMade }) {
  const [step, setStep] = useState(0)
  const [member, setMember] = useState(null)
  const [from, setFrom] = useState(start.day || today())
  const [to, setTo] = useState(addDays(start.day || today(), 1))
  const [pick, setPick] = useState(start.room ? [start.room] : [])
  const [free, setFree] = useState(null)
  const [guest, setGuest] = useState({ id: null, name: '', phone: '', email: '' })
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  useEffect(() => {
    if (step !== 2) return
    freeRooms(rooms, from, to).then(f => { setFree(f); setPick(p => p.filter(id => f.some(r => r.id === id))) }).catch(e => setErr(e.message))
  }, [step, from, to, rooms])
  const nights = Math.round((parseYmd(to) - parseYmd(from)) / 864e5)
  const steps = ['Sponsor', 'Dates', 'Rooms', 'Guest']
  const ok = [!!member, nights > 0, pick.length > 0, !!guest.name.trim()][step]
  const save = async () => {
    setBusy(true); setErr('')
    try { onMade(await createStay({ member, guest, from, to, rooms: rooms.filter(r => pick.includes(r.id)) })) } catch (e) { setErr(e.message); setBusy(false) }
  }
  return (
    <Sheet title={steps[step]} onClose={onClose}
      footer={<>
        {step > 0 && <button className="btn" style={{ marginRight: 'auto' }} onClick={() => setStep(step - 1)}>Back</button>}
        {step < 3 ? <button className="btn primary" disabled={!ok} onClick={() => setStep(step + 1)}>Next</button>
          : <button className="btn primary" disabled={!ok || busy} onClick={save}>Book</button>}
      </>}>
      {step === 0 && <MemberSearch value={member} onPick={setMember} />}
      {step === 1 && (
        <div className="two">
          <Field label="Check in"><input className="in" type="date" value={from} onChange={e => { const v = e.target.value; if (!v) return; setFrom(v); if (to <= v) setTo(addDays(v, 1)) }} /></Field>
          <Field label={`Check out${nights > 0 ? ` (${nights} night${nights === 1 ? '' : 's'})` : ''}`}><input className="in" type="date" min={addDays(from, 1)} value={to} onChange={e => e.target.value && setTo(e.target.value)} /></Field>
        </div>
      )}
      {step === 2 && (
        free && !free.length ? <p className="cdempty">No rooms open</p> : (
          <div className="grrooms">
            {(free || []).map(r => (
              <button key={r.id} className={pick.includes(r.id) ? 'on' : ''} aria-pressed={pick.includes(r.id)} onClick={() => setPick(p => (p.includes(r.id) ? p.filter(x => x !== r.id) : [...p, r.id]))}>
                <b>{r.name}</b><small>{r.setup}</small><span>{money(r.rate)}</span>
              </button>
            ))}
          </div>
        )
      )}
      {step === 3 && <GuestFields guest={guest} onChange={setGuest} />}
      {err && <div className="formerr">{err}</div>}
    </Sheet>
  )
}

function MemberSearch({ value, onPick }) {
  const [q, setQ] = useState('')
  const [hits, setHits] = useState([])
  useEffect(() => {
    if (q.trim().length < 2) { setHits([]); return }
    let on = true
    const tm = setTimeout(() => searchMembers(q).then(r => on && setHits(r)).catch(() => {}), 180)
    return () => { on = false; clearTimeout(tm) }
  }, [q])
  if (value) return (
    <div className="grchosen"><b>{value.name}</b>{value.number && <small>#{value.number}</small>}<button className="linkbtn" onClick={() => onPick(null)}>Change</button></div>
  )
  return (
    <div className="stack">
      <input className="in" value={q} aria-label="Member" placeholder="Member name or number" onChange={e => setQ(e.target.value)} autoFocus />
      <div className="fspick">
        {hits.map(m => (
          <button key={m.id} onClick={() => onPick({ id: m.id, name: memberName(m), email: m.email || '', number: m.member_number })}>
            <b>{memberName(m)}</b><small>{m.member_number ? `#${m.member_number}` : ''}</small>
          </button>
        ))}
      </div>
    </div>
  )
}

// Guest: from the Guest Book, or a new name.
function GuestFields({ guest, onChange }) {
  const [hits, setHits] = useState([])
  const [typing, setTyping] = useState(false)
  useEffect(() => {
    if (!typing || guest.id || guest.name.trim().length < 2) { setHits([]); return }
    let on = true
    const tm = setTimeout(() => searchGuests(guest.name).then(r => on && setHits(r)).catch(() => {}), 180)
    return () => { on = false; clearTimeout(tm) }
  }, [guest.name, guest.id, typing])
  const set = (k, v) => onChange({ ...guest, [k]: v })
  return (
    <div className="stack">
      <div className="spons wide">
        <Field label="Guest"><input className="in" value={guest.name} autoFocus onChange={e => { setTyping(true); onChange({ ...guest, id: null, name: e.target.value }) }} onBlur={() => setTimeout(() => setHits([]), 160)} /></Field>
        {!!hits.length && (
          <span className="spolist" role="listbox">
            {hits.map(g => (
              <button key={g.id} type="button" role="option" onMouseDown={e => e.preventDefault()}
                onClick={() => { setTyping(false); setHits([]); onChange({ id: g.id, name: [g.first_name, g.last_name].filter(Boolean).join(' '), phone: g.phone || guest.phone, email: g.email || guest.email }) }}>
                <b>{[g.first_name, g.last_name].filter(Boolean).join(' ')}</b><small>Guest Book</small>
              </button>
            ))}
          </span>
        )}
      </div>
      <div className="two">
        <Field label="Phone"><input className="in" inputMode="tel" value={guest.phone} onChange={e => set('phone', e.target.value)} /></Field>
        <Field label="Email"><input className="in" inputMode="email" value={guest.email} onChange={e => set('email', e.target.value)} /></Field>
      </div>
    </div>
  )
}

// One booking: the basics, one next-step button, everything else under More.
function StayCard({ id, rooms, set, editor, go, onClose, onChanged }) {
  const [s, setS] = useState(null)
  const [mode, setMode] = useState(null) // 'more' | 'edit' | 'move' | 'cancel'
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const reload = useCallback(() => getStay(id).then(setS).catch(e => setErr(e.message)), [id])
  useEffect(() => { reload() }, [reload])
  if (!s) return <Sheet title="Booking" onClose={onClose}>{err && <div className="formerr">{err}</div>}</Sheet>

  const t = today()
  const roomNames = s.rooms.map(r => rooms.find(x => x.id === r.room_id)?.name).filter(Boolean)
  const lines = billLines(s, rooms, set)
  const total = lines.reduce((n, l) => n + l.amount, 0)
  const act = async fn => {
    setBusy(true); setErr('')
    try { await fn(); await reload(); onChanged() } catch (e) { setErr(e.message) }
    setBusy(false)
  }
  const openInvoice = () => act(async () => { const inv = await invoiceFor(s, rooms, set); go(`/guest-rooms/invoices/${inv}`) })
  const next = s.status === 'hold' ? ['Confirm', () => act(() => moveStay(s, 'confirmed'))]
    : s.no_show ? (lines.length ? ['Invoice', openInvoice] : null)
      : s.status === 'confirmed' ? ['Check in', () => act(() => moveStay(s, 'checked_in'))]
        : s.status === 'checked_in' ? ['Check out', () => act(async () => { await moveStay(s, 'checked_out'); await reload() })]
          : (s.status === 'checked_out' || (s.status === 'canceled' && s.cancel_fee)) && lines.length ? ['Invoice', openInvoice] : null
  // Within the cancellation window: less than cancelHours before check-in time on arrival day.
  const arrive = new Date(`${s.check_in}T${set.checkIn || '14:00'}:00`)
  const late = arrive - Date.now() < (Number(set.cancelHours) || 24) * 3600e3

  return (
    <Sheet title={s.guest} sub={`${STAY_STATUS[s.status]}${s.no_show ? ', no-show' : ''}`} onClose={onClose}
      footer={editor && <>
        <button className="btn" style={{ marginRight: 'auto' }} onClick={() => setMode('more')}>More</button>
        {next && <button className="btn primary" disabled={busy} onClick={next[1]}>{next[0]}</button>}
      </>}>
      <dl className="grinfo">
        <dt>Sponsor</dt><dd>{s.sponsor}</dd>
        <dt>Dates</dt><dd>{stayDates(s)} ({nightsOf(s)} night{nightsOf(s) === 1 ? '' : 's'})</dd>
        <dt>Room{roomNames.length > 1 ? 's' : ''}</dt><dd>{roomNames.join(', ')}</dd>
        {s.guest_phone && <><dt>Phone</dt><dd>{s.guest_phone}</dd></>}
        {s.arrival && <><dt>Arrival</dt><dd>{s.arrival}</dd></>}
        {s.occupants && <><dt>Staying</dt><dd className="pre">{s.occupants}</dd></>}
        {s.notes && <><dt>Notes</dt><dd className="pre">{s.notes}</dd></>}
        {editor && lines.length > 0 && <><dt>Charges</dt><dd>{money(total)}</dd></>}
      </dl>
      {!!(s.flags || []).length && <div className="grflags">{s.flags.map(f => <span key={f} className={'chip' + (f === 'Blacklist' ? ' bad' : '')}>{f}</span>)}</div>}
      {err && <div className="formerr">{err}</div>}

      {mode === 'more' && (
        <Sheet title="More" onClose={() => setMode(null)}>
          <div className="stack">
            {s.status !== 'canceled' && <button className="btn big" onClick={() => setMode('edit')}>Edit details</button>}
            {['hold', 'confirmed'].includes(s.status) && !s.no_show && <button className="btn big" onClick={() => setMode('move')}>Change dates or rooms</button>}
            <button className="btn big" disabled={!set.emails}>Send confirmation</button>
            <button className="btn big" disabled={!set.emails}>Send reminder</button>
            {['hold', 'confirmed'].includes(s.status) && !s.no_show && s.check_in <= t && <button className="btn big" onClick={() => { setMode(null); act(() => updateStay(s.id, { no_show: true })) }}>Mark no-show</button>}
            {s.no_show && !s.heard_from && <button className="btn big" onClick={() => { setMode(null); act(() => heardFrom(s)) }}>Heard from guest</button>}
            {s.invoice_id && <button className="btn big" onClick={() => go(`/guest-rooms/invoices/${s.invoice_id}`)}>Invoice</button>}
            {['hold', 'confirmed'].includes(s.status) && !s.no_show && <button className="btn big danger" onClick={() => setMode('cancel')}>Cancel booking</button>}
          </div>
        </Sheet>
      )}
      {mode === 'edit' && <EditStay s={s} onClose={() => setMode(null)} onSave={patch => { setMode(null); act(() => updateStay(s.id, patch)) }} />}
      {mode === 'move' && <MoveStay s={s} rooms={rooms} onClose={() => setMode(null)} onSave={(dates, pick) => { setMode(null); act(async () => { await updateStay(s.id, dates); await setStayRooms(s.id, pick) }) }} />}
      {mode === 'cancel' && <CancelStay s={s} set={set} late={late} onClose={() => setMode(null)} onCancel={fee => { setMode(null); act(() => updateStay(s.id, { status: 'canceled', cancel_fee: fee, canceled_at: new Date().toISOString() })) }} />}
    </Sheet>
  )
}

// No-show, then the guest gets in touch: nights before today stay billed (at least one), the rest of the stay is freed.
async function heardFrom(s) {
  const t = today()
  const keep = Math.max(1, Math.round((parseYmd(t) - parseYmd(s.check_in)) / 864e5))
  const out = addDays(s.check_in, keep)
  await updateStay(s.id, { heard_from: t, ...(out < s.check_out ? { check_out: out } : {}) })
}

function EditStay({ s, onClose, onSave }) {
  const [f, setF] = useState({ guest_phone: s.guest_phone, guest_email: s.guest_email, sponsor_email: s.sponsor_email, arrival: s.arrival, occupants: s.occupants, notes: s.notes, flags: s.flags || [] })
  const set = (k, v) => setF(x => ({ ...x, [k]: v }))
  return (
    <Sheet title="Edit details" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={() => onSave(f)}>Save</button></>}>
      <div className="stack">
        <div className="two">
          <Field label="Guest phone"><input className="in" inputMode="tel" value={f.guest_phone} onChange={e => set('guest_phone', e.target.value)} /></Field>
          <Field label="Guest email"><input className="in" inputMode="email" value={f.guest_email} onChange={e => set('guest_email', e.target.value)} /></Field>
        </div>
        <div className="two">
          <Field label="Arrival time"><input className="in" value={f.arrival} onChange={e => set('arrival', e.target.value)} /></Field>
          <Field label="Sponsor email"><input className="in" inputMode="email" value={f.sponsor_email} onChange={e => set('sponsor_email', e.target.value)} /></Field>
        </div>
        <Field label="Everyone staying"><textarea className="in" rows={2} value={f.occupants} onChange={e => set('occupants', e.target.value)} /></Field>
        <Field label="Notes"><textarea className="in" rows={2} value={f.notes} onChange={e => set('notes', e.target.value)} /></Field>
        <div className="grflags">
          {FLAGS.map(x => <button key={x} className={'chip' + (f.flags.includes(x) ? ' on' : '')} aria-pressed={f.flags.includes(x)} onClick={() => set('flags', f.flags.includes(x) ? f.flags.filter(y => y !== x) : [...f.flags, x])}>{x}</button>)}
        </div>
      </div>
    </Sheet>
  )
}

function MoveStay({ s, rooms, onClose, onSave }) {
  const [from, setFrom] = useState(s.check_in)
  const [to, setTo] = useState(s.check_out)
  const [pick, setPick] = useState(s.rooms.map(r => r.room_id))
  const [free, setFree] = useState(null)
  useEffect(() => { if (to > from) freeRooms(rooms, from, to, s.id).then(setFree).catch(() => setFree([])) }, [from, to, rooms, s.id])
  const ok = to > from && pick.length && free && pick.every(id => free.some(r => r.id === id))
  return (
    <Sheet title="Change dates or rooms" onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!ok} onClick={() => onSave({ check_in: from, check_out: to }, rooms.filter(r => pick.includes(r.id)).map(r => ({ ...r, rate: s.rooms.find(x => x.room_id === r.id)?.rate ?? r.rate })))}>Save</button></>}>
      <div className="two">
        <Field label="Check in"><input className="in" type="date" value={from} onChange={e => { const v = e.target.value; if (!v) return; setFrom(v); if (to <= v) setTo(addDays(v, 1)) }} /></Field>
        <Field label="Check out"><input className="in" type="date" min={addDays(from, 1)} value={to} onChange={e => e.target.value && setTo(e.target.value)} /></Field>
      </div>
      <div className="grrooms" style={{ marginTop: 12 }}>
        {(free || []).map(r => (
          <button key={r.id} className={pick.includes(r.id) ? 'on' : ''} aria-pressed={pick.includes(r.id)} onClick={() => setPick(p => (p.includes(r.id) ? p.filter(x => x !== r.id) : [...p, r.id]))}>
            <b>{r.name}</b><small>{r.setup}</small><span>{money(r.rate)}</span>
          </button>
        ))}
      </div>
    </Sheet>
  )
}

function CancelStay({ s, set, late, onClose, onCancel }) {
  const [fee, setFee] = useState(late)
  const n = s.rooms.length
  return (
    <Sheet title="Cancel this booking?" onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Keep it</button><button className="btn primary danger" onClick={() => onCancel(fee)}>Cancel booking</button></>}>
      <div className="swrow"><span>Cancellation fee ({money((Number(set.cancelFee) || 0) * n)})</span><Switch on={fee} onChange={setFee} label="Cancellation fee" /></div>
    </Sheet>
  )
}

// Rates, setups and the cancellation fee.
function SettingsSheet({ rooms, set, onClose, onSaved }) {
  const [rs, setRs] = useState(() => rooms.map(r => ({ id: r.id, name: r.name, setup: r.setup, rate: String(r.rate) })))
  const [fee, setFee] = useState(String(set.cancelFee))
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const save = async () => {
    setBusy(true); setErr('')
    try {
      for (const r of rs) {
        const o = rooms.find(x => x.id === r.id)
        if (o.setup !== r.setup || Number(o.rate) !== Number(r.rate)) await saveRoom(r.id, { setup: r.setup.trim(), rate: Number(r.rate) || 0 })
      }
      if (Number(fee) !== Number(set.cancelFee)) await saveSettings({ ...set, cancelFee: Number(fee) || 0 })
      onSaved()
    } catch (e) { setErr(e.message); setBusy(false) }
  }
  return (
    <Sheet title="Settings" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy} onClick={save}>Save</button></>}>
      <div className="grset">
        {rs.map((r, i) => (
          <div key={r.id} className="grsetrow">
            <b>{r.name}</b>
            <input className="in" aria-label={`${r.name} setup`} value={r.setup} onChange={e => setRs(x => x.map((y, j) => (j === i ? { ...y, setup: e.target.value } : y)))} />
            <span className="grmoney"><i>$</i><input className="in" inputMode="decimal" aria-label={`${r.name} rate`} value={r.rate} onChange={e => setRs(x => x.map((y, j) => (j === i ? { ...y, rate: e.target.value } : y)))} /></span>
          </div>
        ))}
        <div className="grsetrow">
          <b>Cancellation</b><span>Per room</span>
          <span className="grmoney"><i>$</i><input className="in" inputMode="decimal" aria-label="Cancellation fee" value={fee} onChange={e => setFee(e.target.value)} /></span>
        </div>
      </div>
      {err && <div className="formerr">{err}</div>}
    </Sheet>
  )
}

