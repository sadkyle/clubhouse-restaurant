import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { getEvent, sheetsFor, saveSheet, saveEvent, deleteEvent, diningRooms, daysOf, createInvoice, getWeek, moveSheetDay, readyForCalendar, searchMembers, memberName, memberPhone, listPackages } from '../lib/club.js'
import { buildDocx, download, fileName } from './docx.js'
import { fmtDate } from '../lib/time.js'
import { canEdit } from '../lib/access.js'
import { useUnsaved, registerResolver, dropLeft } from '../lib/unsaved.js'
import { Sheet, Switch, ExitApp, SaveAsk } from '../ui.jsx'
import { EventSheet } from '../shell/EventSheet.jsx'
import { normalize, blankSheet, newLine, newBlock, lineRange, money, charges, showRange, uid, num, FONTS, barLine, insertLines, toggleHead } from './model.js'
import { useFsSettings, usePlaces } from './settings.js'
import { mondayOf, timesIn } from './hurricane.js'
import { emailPacket } from './send.js'
import { Builder } from './Builder.jsx'

const ordinalDate = d => {
  const dt = new Date(d + 'T12:00:00')
  const n = dt.getDate(), s = n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th'
  return `${dt.toLocaleDateString('en-US', { weekday: 'long' })}, ${dt.toLocaleDateString('en-US', { month: 'long' })} ${n}${s}, ${dt.getFullYear()}`
}
const params = () => new URLSearchParams(window.location.search)
// Line, block and charge ids in order: a change here is structural (add, remove, move) and always gets its own undo step.
const shape = d => [...d.blocks.map(b => b.id + ':' + b.lines.map(l => l.id + l.kind).join(',')), d.bev.map(l => l.id + l.kind).join(','), (d.charges || []).map(c => c.id).join(',')].join('|')

// Unsaved sheet work left when the window closed.
registerResolver('fsheet', {
  save: async e => {
    for (const [d, data] of Object.entries(e.data.sheets || {})) await saveSheet(e.data.eventId, d, data)
    if (e.data.event) await saveEvent(e.data.event)
  },
  discard: async e => {
    for (const [d, data] of Object.entries(e.before?.sheets || {})) if (data) await saveSheet(e.data.eventId, d, data)
    if (e.before?.event) await saveEvent(e.before.event)
  },
})

// One event, one sheet per day. The sheet is a fillable copy of T's Word layout.
// Sheets in an unpublished week save on their own (drafts). A published week opens read-only:
// Edit asks first, then changes wait for Save.
export function SheetEditor({ acc, go, eventId }) {
  const editor = canEdit(acc.me, acc.tools, 'function-sheets')
  const st = useFsSettings()
  const places = usePlaces()
  const [ev, setEv] = useState(null)
  const [rooms, setRooms] = useState([])
  const [sheets, setSheets] = useState({})
  const [day, setDay] = useState(() => params().get('day') || '')
  const [state, setState] = useState('')  // '', 'saving', 'saved', 'unsaved', error text
  const [modal, setModal] = useState(() => (params().get('build') && editor ? 'build' : null)) // 'event' | 'build' | 'more' | 'unlock' | 'leave' | 'sent' | 'add' | { charge }
  const [published, setPublished] = useState(null) // the week's published_at, once known
  const [unlocked, setUnlocked] = useState(false)
  const [, setTick] = useState(0)
  const [err, setErr] = useState('')
  const [cur, setCur] = useState(null) // the menu row being edited: { which, id }
  const [menus, setMenus] = useState(false)
  const timers = useRef({})
  const norm = useRef({}) // day -> { src, st, data }, so unsaved defaults keep stable ids between renders
  const hist = useRef({ past: [], future: [], at: 0 })
  const fresh = useRef(new Set()) // days that had no sheet when opened: a new sheet in a published week needs no unlock
  const live = useRef({ ev: null, sheets: {} })
  live.current = { ev, sheets }

  useEffect(() => {
    let on = true
    Promise.all([getEvent(eventId), sheetsFor(eventId), diningRooms().catch(() => [])]).then(([e, ss, rs]) => {
      if (!on) return
      if (!e) { setErr('This event is gone.'); return }
      setEv(e); setRooms(rs)
      setSheets(Object.fromEntries(ss.map(s => [s.day, s.data])))
      savedCopy.current = { sheets: Object.fromEntries(ss.map(s => [s.day, s.data])), event: e }
      const days = daysOf(e)
      fresh.current = new Set(days.filter(d => !ss.some(s => s.day === d)))
      setDay(d => (days.includes(d) ? d : days[0]))
    }).catch(x => setErr(x.message))
    return () => { on = false }
  }, [eventId])
  // Is this day's week published?
  useEffect(() => {
    if (!day) return
    let on = true
    getWeek(mondayOf(day)).then(w => on && setPublished(w?.published_at || '')).catch(() => on && setPublished(''))
    return () => { on = false }
  }, [day])

  const locked = !!published && !unlocked && !fresh.current.has(day)
  const ro = !editor || published == null || locked
  const auto = !published || fresh.current.has(day) // drafts and brand-new sheets save on their own

  // Pending saves: key -> { fn, kind, day?, value }. Saved copies are what the cloud holds.
  const pend = useRef(new Map())
  const savedCopy = useRef({ sheets: {}, event: null })
  const run = async key => {
    const p = pend.current.get(key)
    if (!p) return
    clearTimeout(timers.current[key]); pend.current.delete(key)
    try {
      await p.fn()
      if (p.kind === 'sheet') savedCopy.current.sheets[p.day] = p.value; else savedCopy.current.event = p.value
      if (!pend.current.size) { setState('saved'); dropLeft(['fsheet-' + eventId]) }
    } catch (e) { setState(e.message); throw e }
  }
  const flush = () => Promise.all([...pend.current.keys()].map(run))
  const autoRef = useRef(auto)
  autoRef.current = auto
  // Leaving the editor: drafts save what's pending; a blank draft event nobody filled in goes away.
  useEffect(() => () => {
    Object.values(timers.current).forEach(clearTimeout)
    if (autoRef.current) flush().catch(() => {})
    const { ev: e, sheets: ss } = live.current
    if (e?.draft && !String(e.title || '').trim() && !Object.keys(ss).length) deleteEvent(e.id).catch(() => {})
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const later = (key, fn, kind, value, d) => {
    clearTimeout(timers.current[key])
    pend.current.set(key, { fn, kind, value, day: d })
    if (autoRef.current) {
      setState('saving')
      timers.current[key] = setTimeout(() => { run(key).catch(() => {}) }, 700)
    } else setState('unsaved')
  }
  useUnsaved('fsheet-' + eventId, {
    autosave: auto,
    dirty: () => pend.current.size > 0,
    save: flush,
    stash: () => {
      const sheetsNow = {}, before = { sheets: {}, event: null }
      let evNow = null
      for (const p of pend.current.values()) {
        if (p.kind === 'sheet') { sheetsNow[p.day] = p.value; before.sheets[p.day] = savedCopy.current.sheets[p.day] ?? null } else { evNow = p.value; before.event = savedCopy.current.event }
      }
      return { id: 'fsheet-' + eventId, kind: 'fsheet', label: `Function sheet: ${(evNow || savedCopy.current.event)?.title || 'event'}`, data: { eventId, sheets: sheetsNow, event: evNow }, before }
    },
  })

  // Undo and redo: Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z or Ctrl+Y, and the header buttons.
  const undoRef = useRef(null), redoRef = useRef(null)
  useEffect(() => {
    const key = e => {
      if (!(e.ctrlKey || e.metaKey) || document.querySelector('.scrim')) return
      const k = e.key.toLowerCase()
      if (k === 'z' && !e.shiftKey) { e.preventDefault(); undoRef.current?.() } else if ((k === 'z' && e.shiftKey) || k === 'y') { e.preventDefault(); redoRef.current?.() }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])

  if (err) return <Frame go={go}><div className="formerr" style={{ margin: 24 }}>{err}</div></Frame>
  if (!ev) return <Frame go={go} />

  const days = daysOf(ev)
  const cached = norm.current[day]
  const data = cached && cached.src === sheets[day] && cached.st === st ? cached.data : (norm.current[day] = { src: sheets[day], st, data: sheets[day] ? normalize(sheets[day], st) : blankSheet(st) }).data
  const roomNames = (ev.rooms || []).map(k => rooms.find(r => r.key === k)?.name || k).join(', ')

  // Undo history: a snapshot before each change. Typing in one spot within a second is one step.
  const snap = (force, sig, prev) => {
    const h = hist.current, now = Date.now()
    if (!force && now - h.at < 1000 && h.sig === sig) { h.at = now; return }
    h.past.push({ day, sheet: prev !== undefined ? prev : sheets[day] ?? null, ev })
    if (h.past.length > 200) h.past.shift()
    h.future = []; h.at = now; h.sig = sig
    setTick(t => t + 1)
  }
  const putSheet = (d, next) => {
    norm.current[d] = { src: next, st, data: next }
    setSheets(s => ({ ...s, [d]: next }))
    if (next) later('sheet-' + d, () => saveSheet(ev.id, d, next), 'sheet', next, d)
  }
  // A draft event lands on the calendar once it has a title and a time.
  const putEvent = next => {
    if (next.draft && readyForCalendar(next)) next = { ...next, draft: false }
    setEv(next)
    later('event', () => saveEvent(next).then(s => { if (s) setEv(x => (x && x.id === s.id ? { ...x, draft: s.draft } : x)) }), 'event', next)
  }
  const setData = fn => {
    if (ro) return
    // Fast typing can run ahead of a render: build on the newest copy, not this render's.
    const base = norm.current[day]?.data || data
    const next = fn(base)
    snap(shape(next) !== shape(base), 'sheet:' + day, norm.current[day]?.src !== undefined ? norm.current[day].src : undefined)
    putSheet(day, next)
    // Timing typed on a sheet gives an event with no times its times.
    if (next.timing !== data.timing && !ev.start_time && day === ev.start_date) {
      const t = timesIn(next.timing)
      if (t) putEvent({ ...ev, start_time: t[0], end_time: t[1] || null })
    }
  }
  const setEvField = (k, v) => {
    if (ro) return
    snap(false, 'ev:' + k)
    putEvent({ ...ev, [k]: v })
  }
  const setEvFields = patch => {
    if (ro) return
    snap(true, 'ev')
    putEvent({ ...ev, ...patch })
  }
  const restore = (from, to) => {
    const h = hist.current
    const s = h[from].pop()
    if (!s) return
    h[to].push({ day: s.day, sheet: sheets[s.day] ?? null, ev })
    h.at = 0
    if (s.day !== day) pickDay(s.day)
    putSheet(s.day, s.sheet)
    if (JSON.stringify(s.ev) !== JSON.stringify(ev)) putEvent(s.ev)
    setTick(t => t + 1)
  }
  const undo = () => restore('past', 'future')
  const redo = () => restore('future', 'past')
  undoRef.current = ro ? null : undo
  redoRef.current = ro ? null : redo

  // Single-day events: the date on the sheet moves the event and its sheet.
  const setDate = async d => {
    if (ro || !d || d === day || days.length > 1) return
    try {
      await flush()
      await saveEvent({ ...ev, start_date: d, end_date: d })
      if (savedCopy.current.sheets[day] !== undefined) await moveSheetDay(ev.id, day, d)
      const ss = { ...sheets }; if (ss[day] !== undefined) { ss[d] = ss[day]; delete ss[day] }
      savedCopy.current.sheets = Object.fromEntries(Object.entries(savedCopy.current.sheets).map(([k, v]) => [k === day ? d : k, v]))
      hist.current = { past: [], future: [], at: 0 }
      setSheets(ss); setEv(x => ({ ...x, start_date: d, end_date: d })); pickDay(d)
    } catch (e) { setState(e.message) }
  }

  // The wizard's answers: a new date moves the event first, then the event fields and the sheet land together (one undo step).
  const wizardDone = async (next, patch = {}) => {
    const { start_date, end_date, ...rest } = patch // eslint-disable-line no-unused-vars
    let d = day
    if (start_date && start_date !== day && days.length === 1) { await setDate(start_date); d = start_date }
    snap(true, 'wizard')
    putEvent({ ...ev, ...rest, ...(d !== ev.start_date ? { start_date: d, end_date: d } : {}) })
    putSheet(d, next)
    setModal(null); window.history.replaceState(null, '', `?day=${d}`)
  }
  const pickDay = d => { setDay(d); setUnlocked(false); window.history.replaceState(null, '', `?day=${d}`) }
  const close = () => { setModal(null); window.history.replaceState(null, '', `?day=${day}`) }
  const back = () => (pend.current.size && !auto ? setModal('leave') : go('/function-sheets'))
  const save = async () => {
    try {
      await flush()
      if (published && st.emailPackets) setModal('sent')
    } catch { /* state shows the error */ }
  }
  const dirty = pend.current.size > 0
  const h = hist.current

  return (
    <Frame go={go} onBack={back} title={ev.title || 'New event'} right={<>
      {state && <span className="savest">{state === 'saving' ? 'Saving…' : state === 'saved' ? 'Saved' : state === 'unsaved' ? 'Unsaved' : state}</span>}
      {!ro && <button className="hbtn icon" aria-label="Undo" disabled={!h.past.length} onClick={undo}>↶</button>}
      {!ro && <button className="hbtn icon" aria-label="Redo" disabled={!h.future.length} onClick={redo}>↷</button>}
      {editor && locked && <button className="hbtn" onClick={() => setModal('unlock')}>Edit</button>}
      {!ro && <button className={'hbtn' + (dirty && !auto ? ' primary' : '')} disabled={!dirty} onClick={save}>Save</button>}
      {!ro && <button className="hbtn hide-sm" onClick={() => setModal('build')}>Event Wizard</button>}
      {editor && <button className="hbtn" onClick={() => setModal('more')}>More</button>}
    </>}>
      {days.length > 1 && (
        <nav className="daytabs" role="tablist">
          {days.map(d => <button key={d} role="tab" aria-selected={d === day} className={d === day ? 'on' : ''} onClick={() => pickDay(d)}>{fmtDate(d)}</button>)}
        </nav>
      )}
      <datalist id="fsplaces">{places.map(p => <option key={p} value={p} />)}</datalist>
      {!ro && <Toolbar shift={menus} cur={cur} isHead={!!cur && lineOf(data, cur)?.kind === 'head'} menus={menus} onMenus={() => setMenus(!menus)}
        onHeading={() => {
          const was = lineOf(data, cur)
          setData(x => toggleHead(x, cur.which, cur.id))
          focusRow(cur.id, was?.kind === 'head' ? 'name' : 'time')
        }} />}
      <div className={'paperwrap' + (menus && !ro ? ' withmenus' : '')}>
        <Paper ro={ro} onRow={setCur} st={st} day={day} data={data} head={ev} onHead={setEvField} onHeadMany={setEvFields} onDate={days.length === 1 ? setDate : null} roomNames={roomNames} setData={setData}
          onOpenCharge={c => setModal({ charge: c })} onAddCharge={() => setModal('add')} />
        {menus && !ro && <MenuPanel onClose={() => setMenus(false)}
          onAdd={(which, lines) => { setData(x => insertLines(x, which, cur?.which === which ? cur.id : null, lines)); setCur({ which, id: lines[lines.length - 1].id }); focusRow(lines[lines.length - 1].id, 'desc') }} />}
      </div>

      {modal === 'unlock' && (
        <Sheet title="This packet has already been published. Edit anyway?" onClose={close}
          footer={<><button className="btn" onClick={close}>Cancel</button><button className="btn primary" onClick={() => { setUnlocked(true); close() }}>Edit</button></>} />
      )}
      {modal === 'leave' && (
        <SaveAsk onCancel={close} onDiscard={() => { pend.current.clear(); go('/function-sheets') }}
          onSave={async () => { await flush(); go('/function-sheets') }} />
      )}
      {modal === 'sent' && (
        <Sheet title="Saved. Send the update?" onClose={close}
          footer={<>
            <button className="btn" onClick={close}>Not now</button>
            <button className="btn" onClick={async () => { close(); await emailPacket({ week: mondayOf(day), eventId: ev.id, day }).catch(e => setState(e.message)) }}>Send this sheet</button>
            <button className="btn primary" onClick={async () => { close(); await emailPacket({ week: mondayOf(day) }).catch(e => setState(e.message)) }}>Resend packet</button>
          </>} />
      )}
      {modal === 'event' && <EventSheet event={ev} rooms={rooms} date={ev.start_date} onClose={close}
        onSaved={e => { setEv(e); close(); if (!daysOf(e).includes(day)) pickDay(daysOf(e)[0]) }}
        onDeleted={() => go('/function-sheets')} />}
      {modal === 'more' && (
        <Sheet title="More" onClose={close}>
          <div className="stack">
            {!ro && ev.source !== 'outlook' && <button className="btn big" onClick={() => setModal('event')}>Event details</button>}
            {!ro && <button className="btn big show-sm" onClick={() => setModal('build')}>Event Wizard</button>}
            {!ro && <div className="swrow"><span>Tax exempt</span><Switch on={!!data.exempt} onChange={v => setData(x => ({ ...x, exempt: v }))} label="Tax exempt" /></div>}
            <button className="btn big" onClick={async () => { close(); download(await buildDocx({ sheets: [{ head: ev, day, data, roomNames }], st, title: ev.title }), fileName(`${ev.title} ${day}`) + '.docx') }}>Word</button>
            <button className="btn big" onClick={() => { close(); setTimeout(() => window.print(), 50) }}>Print or PDF</button>
            <button className="btn big" onClick={async () => {
              const { title, contact, phone, email, sponsor, guest_count } = ev
              const i = await createInvoice({ event_id: ev.id, day, head: { title, contact, phone, email, sponsor, guest_count }, data: JSON.parse(JSON.stringify(data)) })
              go(`/function-sheets/invoices/${i.id}`)
            }}>Make invoice</button>
          </div>
        </Sheet>
      )}
      {modal === 'build' && <Builder ev={ev} data={data} rooms={rooms} roomNames={roomNames} places={places} onClose={close}
        onDone={wizardDone} />}
      {modal === 'add' && <AddCharge st={st} onClose={close}
        onPick={p => {
          if (p && num(p.amount) != null) { setData(x => ({ ...x, charges: [...x.charges, { id: uid(), label: p.label, src: 'fixed', amount: String(p.amount), house: !!p.house, tax: p.tax || 0 }] })); close() }
          else setModal({ charge: { id: uid(), label: p?.label || '', src: 'fixed', amount: '', house: !!p?.house, tax: p?.tax || 0, isNew: true } })
        }} />}
      {modal?.charge && <ChargeSheet row={modal.charge} st={st} calc={charges(data, st).rows.find(r => r.id === modal.charge.id)} onClose={close}
        onSave={row => { setData(x => ({ ...x, charges: x.charges.some(c => c.id === row.id) ? x.charges.map(c => (c.id === row.id ? row : c)) : [...x.charges, row] })); close() }}
        onRemove={() => { setData(x => ({ ...x, charges: x.charges.filter(c => c.id !== modal.charge.id) })); close() }} />}
    </Frame>
  )
}

// Additional charges: the saved list from Settings, or a custom one.
function AddCharge({ st, onClose, onPick }) {
  const list = st.presets || []
  return (
    <Sheet title="Additional charges" onClose={onClose}>
      <div className="fspick">
        {list.map((p, i) => (
          <button key={i} onClick={() => onPick(p)}><b>{p.label}</b><small>{num(p.amount) != null ? money(num(p.amount)) : ''}</small></button>
        ))}
        <button onClick={() => onPick(null)}><b>Custom charge</b><small /></button>
      </div>
    </Sheet>
  )
}

// Member Sponsor: type to search the member list; picking a member asks whether to fill in their email and phone.
function SponsorCell({ value, onPick, onText }) {
  const [q, setQ] = useState(null) // text while typing
  const [hits, setHits] = useState([])
  const [ask, setAsk] = useState(null)
  const seq = useRef(0)
  useEffect(() => {
    if (q == null || q.trim().length < 2) { setHits([]); return }
    const n = ++seq.current
    const t = setTimeout(() => searchMembers(q).then(r => n === seq.current && setHits(r)).catch(() => {}), 180)
    return () => clearTimeout(t)
  }, [q])
  const shown = q ?? value ?? ''
  return (
    <span className="spons">
      <input className="cell" value={shown} aria-label="Member sponsor" spellCheck={false}
        onFocus={() => setQ(value || '')} onChange={e => { setQ(e.target.value); onText(e.target.value) }}
        onBlur={() => setTimeout(() => { setQ(null); setHits([]) }, 160)} />
      {!!hits.length && q != null && (
        <span className="spolist" role="listbox">
          {hits.map(m => (
            <button key={m.id} type="button" role="option" onMouseDown={e => e.preventDefault()} onClick={() => { setQ(null); setHits([]); setAsk(m) }}>
              <b>{memberName(m)}</b><small>{m.member_number ? `#${m.member_number}` : ''}</small>
            </button>
          ))}
        </span>
      )}
      {ask && (
        <Sheet title={memberName(ask)} onClose={() => setAsk(null)}
          footer={<>
            <button className="btn" onClick={() => { onPick(ask, false); setAsk(null) }}>Add manually</button>
            <button className="btn primary" onClick={() => { onPick(ask, true); setAsk(null) }}>Autofill email and phone</button>
          </>} />
      )}
    </span>
  )
}
// onHeadMany (sheet editor only) turns Member Sponsor into a member search; onDate lets a single-day event change its date.
export function Paper({ ro, st, day, data, head, onHead, onHeadMany, onDate, roomNames = '', setData, onOpenCharge, onAddCharge, invoice, onRow }) {
  const pickSponsor = (m, fill) => onHeadMany({ sponsor: memberName(m), member_id: m.id, ...(fill ? { email: m.email || '', phone: memberPhone(m) } : {}) })
  return (
    <article className={'paper' + (ro ? ' ro' : '') + (invoice ? ' inv' : '')} style={{ '--pf': FONTS[st.font] || FONTS.Garamond }}>
      {invoice && <h1 className="invtitle">INVOICE</h1>}
      {data.kind === 'stay' ? (
        // Guest room stay invoice: guest, dates, sponsor, and the room charges.
        <table className="fhead">
          <tbody>
            <tr>
              <td colSpan={2}><span>Guest:</span> <Cell ro={ro} bold value={head.title} onChange={v => onHead('title', v)} /></td>
              <td><span>Stay:</span> <Cell ro={ro} value={data.timing} onChange={v => setData(x => ({ ...x, timing: v }))} /></td>
            </tr>
            <tr>
              <td colSpan={2}><span>Member Sponsor:</span> <Cell ro={ro} value={head.sponsor} onChange={v => onHead('sponsor', v)} /></td>
              <td><span>Email:</span> <Cell ro={ro} value={head.email} onChange={v => onHead('email', v)} /></td>
            </tr>
          </tbody>
        </table>
      ) : <>
      <table className="fhead">
        <tbody>
          <tr>
            <td><span>Event:</span> <Cell ro={ro} bold value={head.title} onChange={v => onHead('title', v)} /></td>
            <td><span>Date:</span> {!ro && onDate ? <input className="cell datecell" type="date" aria-label="Date" value={day} onChange={e => onDate(e.target.value)} /> : day ? ordinalDate(day) : ''}</td>
            <td><span>Timing:</span> <Cell ro={ro} value={data.timing} onChange={v => setData(x => ({ ...x, timing: v }))} multi /></td>
          </tr>
          <tr>
            <td colSpan={2}><span>Location:</span> <Cell ro={ro} value={data.location} ph={roomNames} onChange={v => setData(x => ({ ...x, location: v }))} multi /></td>
            <td><span>Guest Count:</span> <Cell ro={ro} bold value={data.guests} ph={head.guest_count} onChange={v => setData(x => ({ ...x, guests: v }))} multi /></td>
          </tr>
          <tr>
            <td colSpan={2}><span>Contact:</span> <Cell ro={ro} value={head.contact} onChange={v => onHead('contact', v)} /></td>
            <td><span>Member Sponsor:</span> {!ro && onHeadMany
              ? <SponsorCell value={head.sponsor} onPick={pickSponsor} onText={v => onHeadMany({ sponsor: v, member_id: null })} />
              : <Cell ro={ro} value={head.sponsor} onChange={v => onHead('sponsor', v)} multi />}</td>
          </tr>
          <tr>
            <td colSpan={2}><span>Phone:</span> <Cell ro={ro} value={head.phone} onChange={v => onHead('phone', v)} /></td>
            <td><span>Email:</span> <Cell ro={ro} value={head.email} onChange={v => onHead('email', v)} /></td>
          </tr>
        </tbody>
      </table>

      <MenuTable ro={ro} st={st} head="FOOD MENU" timeCol which="food" onRow={onRow} blocks={data.blocks} onBlocks={fn => setData(x => ({ ...x, blocks: fn(x.blocks) }))} />
      <MenuTable ro={ro} st={st} head="BEVERAGE MENU" which="bev" onRow={onRow} blocks={[{ id: 'bev', lines: data.bev }]} onBlocks={fn => setData(x => ({ ...x, bev: fn([{ id: 'bev', lines: x.bev }])[0].lines }))} />

      <table className="fbox">
        <thead><tr><th>SETUP NOTES</th></tr></thead>
        <tbody>
          <tr><td><Cell ro={ro} multi center bold value={data.setup} onChange={v => setData(x => ({ ...x, setup: v }))} /></td></tr>
          <tr><td className="mtr"><span>Menu to Read:</span> <Cell ro={ro} value={data.menuToRead} onChange={v => setData(x => ({ ...x, menuToRead: v }))} /></td></tr>
        </tbody>
      </table>

      </>}

      <Charges ro={ro} st={st} data={data} onCharges={cs => setData(x => ({ ...x, charges: cs }))} onOpen={onOpenCharge} onAdd={onAddCharge} />
    </article>
  )
}

export function Frame({ go, onBack, title, right, children }) {
  return (
    <div className="shell fsx">
      <header className="shellbar">
        <ExitApp />
        <button className="hbtn" onClick={onBack || (() => go('/function-sheets'))}>‹ Function Sheets</button>
        <span className="barttl ellip">{title}</span>
        <span className="grow" />
        {right}
      </header>
      {children}
    </div>
  )
}

// Click-to-edit text. Looks like the printed sheet until focused.
function Cell({ value, onChange, ro, multi, center, bold, italic, ph, list, className = '', ...more }) {
  const ref = useRef(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (el && multi) { el.style.height = '0px'; el.style.height = el.scrollHeight + 'px' }
  })
  const cls = 'cell' + (center ? ' c' : '') + (bold ? ' b' : '') + (italic ? ' i' : '') + (className ? ' ' + className : '')
  if (ro) return <span className={cls + ' rov'}>{value || ph || ''}</span>
  const p = { ref, className: cls, value: value || '', placeholder: ph || '', onChange: e => onChange(e.target.value), spellCheck: true, ...more }
  return multi ? <textarea rows={1} {...p} /> : <input {...p} list={list} />
}

// TIME | FOOD MENU | PRICE | QTY | TOTAL, or the beverage version without a time column.
// Works like a table in Word: one empty dish row always waits at the bottom, Enter adds a row below, Tab runs across.
// A time on any row starts a new time block there (stored as blocks); clearing it joins the row to the block above.
// Focus moves right after the next render (in the same key press), so the following keys land in the new row.
let wantFocus = null
const takeFocus = () => {
  if (!wantFocus) return
  const r = document.querySelector(`[data-row="${wantFocus.id}"]`)
  const el = r && (r.querySelector(`[data-f="${wantFocus.f}"]`) || r.querySelector('[data-f="name"]'))
  if (!el) return
  wantFocus = null
  el.focus(); if (el.setSelectionRange) { const n = el.value.length; el.setSelectionRange(n, n) }
}
const focusRow = (id, f = 'name') => { wantFocus = { id, f }; takeFocus(); if (wantFocus) setTimeout(takeFocus, 0) }
const lineOf = (d, c) => c && (c.which === 'bev' ? d.bev : d.blocks.flatMap(b => b.lines)).find(l => l.id === c.id)
const emptyLine = l => !l.name && !l.desc && !l.price && !l.hi && !l.qty

function MenuTable({ head, blocks, onBlocks, timeCol, ro, st, which, onRow }) {
  const [drag, setDrag] = useState(null) // { b, i }
  const ph = useRef(uid()) // the waiting empty row
  if (blocks.some(b => b.lines.some(l => l.id === ph.current))) ph.current = uid()
  const clone = bs => bs.map(b => ({ ...b, lines: [...b.lines] }))
  const tidy = bs => { const k = bs.filter(b => b.lines.length); return k.length ? k : [{ ...bs[0], time: '', place: '', lines: [] }] }
  const at = (bs, id) => { for (let bi = 0; bi < bs.length; bi++) { const li = bs[bi].lines.findIndex(l => l.id === id); if (li >= 0) return { bi, li } } return null }
  // Every change works on the newest blocks and finds its row by id, so quick typing never drops a key.
  const edit = fn => onBlocks(bs => fn(clone(bs)))

  const rows = []
  blocks.forEach((b, bi) => b.lines.forEach((l, li) => rows.push({ l, bi, li, first: li === 0 })))
  const lastB = blocks.length - 1
  if (!ro) rows.push({ l: newLine('item', { id: ph.current }), bi: lastB, li: blocks[lastB].lines.length, first: !blocks[lastB].lines.length, ph: true })

  const setLine = (r, patch) => edit(bs => {
    const p = at(bs, r.l.id)
    if (p) bs[p.bi].lines[p.li] = { ...bs[p.bi].lines[p.li], ...patch }
    else bs[bs.length - 1].lines.push({ ...r.l, ...patch })
    return bs
  })
  const setTime = (r, v) => edit(bs => {
    let p = at(bs, r.l.id)
    if (!p) {
      if (!v) return bs
      const last = bs[bs.length - 1]
      if (!last.lines.length) { bs[bs.length - 1] = { ...last, time: v, lines: [r.l] }; return bs }
      bs.push(newBlock({ time: v, lines: [r.l] })); return bs
    }
    const b = bs[p.bi]
    if (p.li === 0) {
      bs[p.bi] = { ...b, time: v }
      if (!v && p.bi > 0 && !b.place) { bs[p.bi - 1].lines.push(...b.lines); bs.splice(p.bi, 1) }
    } else if (v) {
      bs.splice(p.bi + 1, 0, newBlock({ time: v, lines: b.lines.slice(p.li) }))
      bs[p.bi] = { ...b, lines: b.lines.slice(0, p.li) }
    }
    return tidy(bs)
  })
  const addBelow = r => {
    const n = newLine('item')
    let added = false
    edit(bs => {
      const p = at(bs, r.l.id)
      if (p) bs[p.bi].lines.splice(p.li + 1, 0, n)
      else if (!emptyLine(r.l)) bs[bs.length - 1].lines.push(r.l, n)
      else return bs
      added = true
      return bs
    })
    if (added) focusRow(n.id)
  }
  const del = (r, refocus) => {
    if (r.ph) return
    const i = rows.indexOf(r); const prev = rows[i - 1]
    edit(bs => { const p = at(bs, r.l.id); if (p) bs[p.bi].lines.splice(p.li, 1); return tidy(bs) })
    if (refocus && prev) focusRow(prev.l.id, prev.l.kind === 'item' ? 'desc' : 'name')
  }
  const keys = (r, f) => e => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (f === 'time') focusRow(r.l.id, 'name'); else addBelow(r) }
    else if (e.key === 'Backspace' && f === 'name' && !e.target.value && emptyLine(r.l) && !(r.first && (blocks[r.bi].time || blocks[r.bi].place))) { e.preventDefault(); del(r, true) }
  }
  const drop = (bi, li) => {
    if (!drag) return
    const d = drag
    setDrag(null)
    edit(next => {
      const [moved] = next[d.b].lines.splice(d.i, 1)
      next[bi].lines.splice(d.b === bi && d.i < li ? li - 1 : li, 0, moved)
      return tidy(next)
    })
  }
  useLayoutEffect(takeFocus)
  const report = e => { const el = e.target.closest('[data-row]'); if (el && onRow) onRow({ which, id: el.dataset.row }) }

  return (
    <table className={'fmenu' + (ro ? '' : ' ed')} onFocus={report}>
      <colgroup>{timeCol && <col style={{ width: '13%' }} />}<col /><col style={{ width: '11.5%' }} /><col style={{ width: '7%' }} /><col style={{ width: '12%' }} /></colgroup>
      <thead><tr>{timeCol && <th>TIME</th>}<th>{head}</th><th>PRICE</th><th>QTY</th><th>TOTAL</th></tr></thead>
      <tbody>
        {rows.map(r => {
          const { l } = r
          const b = blocks[r.bi]
          const lr = lineRange(l)
          const isHead = l.kind === 'head'
          const tools = !ro && !r.ph && (
            <span className="ltools">
              <span className="grip" draggable onDragStart={e => { e.dataTransfer.effectAllowed = 'move'; setDrag({ b: r.bi, i: r.li }) }} onDragEnd={() => setDrag(null)} aria-label="Drag">⋮⋮</span>
              <button className="mini del" tabIndex={-1} aria-label="Remove line" onClick={() => del(r)}>×</button>
            </span>
          )
          return (
            <tr key={l.id} data-row={l.id} className={'fline ' + l.kind + (r.first ? ' bstart' : '') + (r.ph ? ' ph' : '') + (drag && drag.b === r.bi && drag.i === r.li ? ' dragging' : '')}
              onDragOver={e => { if (drag) e.preventDefault() }} onDrop={() => drop(r.bi, r.li)}>
              {timeCol && (
                <td className="ftime">
                  {tools}
                  <Cell ro={ro} multi value={r.first ? b.time : ''} data-f="time" tabIndex={isHead ? 0 : -1} aria-label="Time" onChange={v => setTime(r, v)} onKeyDown={keys(r, 'time')} />
                  {r.first && (b.time || b.place) && <Cell ro={ro} list="fsplaces" value={b.place} tabIndex={-1} aria-label="Place" onChange={v => edit(bs => { const p = at(bs, r.l.id); if (p) bs[p.bi] = { ...bs[p.bi], place: v }; return bs })} className="i" />}
                </td>
              )}
              <td className="fitem">
                {!timeCol && tools}
                <span className="lab" data-lab={!ro && l.kind === 'item' ? 'Item' : undefined}>
                  <Cell ro={ro} center bold={l.kind !== 'sub'} italic={l.kind === 'sub'} multi value={l.name} data-f="name" aria-label={isHead ? 'Heading' : 'Item'} onChange={v => setLine(r, { name: v })} onKeyDown={keys(r, 'name')} />
                </span>
                {(l.kind === 'item' && (!ro || l.desc)) && (
                  <span className="lab" data-lab={ro ? undefined : 'Description'}>
                    <Cell ro={ro} center italic multi value={l.desc} data-f="desc" aria-label="Description" onChange={v => setLine(r, { desc: v })} onKeyDown={keys(r, 'desc')} className="desc" />
                  </span>
                )}
              </td>
              <td className="fnum">
                <Cell ro={ro} value={l.price} aria-label="Price" onChange={v => setLine(r, { price: v })} onKeyDown={keys(r, 'price')} />
                {num(l.hi) != null && <span className="hito">to<Cell ro={ro} value={l.hi} onChange={v => setLine(r, { hi: v })} onKeyDown={keys(r, 'hi')} /></span>}
              </td>
              <td className="fnum"><Cell ro={ro} value={l.qty} aria-label="Quantity" onChange={v => setLine(r, { qty: v })} onKeyDown={keys(r, 'qty')} /></td>
              <td className={'fnum tot' + (lr && lr[1] > lr[0] ? ' est' : '')}>{lr ? showRange(lr[0], lr[1], st.estimate) : ''}</td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

// Editing toolbar over the sheet: Heading flips the current row; Menus opens the package dishes on the side.
function Toolbar({ cur, isHead, onHeading, menus, onMenus, shift }) {
  return (
    <div className={'ftools' + (shift ? ' shift' : '')}>
      <button className={'tbtn' + (isHead ? ' on' : '')} aria-pressed={isHead} disabled={!cur} onMouseDown={e => e.preventDefault()} onClick={onHeading}>Heading</button>
      <span className="grow" />
      <button className={'tbtn' + (menus ? ' on' : '')} aria-pressed={menus} onClick={onMenus}>Menus</button>
    </div>
  )
}

// Package dishes on the side: click a dish to drop it in under the current row.
function MenuPanel({ onAdd, onClose }) {
  const [pkgs, setPkgs] = useState(null)
  const [open, setOpen] = useState(null)
  const [err, setErr] = useState('')
  useEffect(() => { listPackages().then(setPkgs).catch(e => { setErr(e.message); setPkgs([]) }) }, [])
  const food = (pkgs || []).filter(p => p.kind === 'food')
  const bev = (pkgs || []).filter(p => p.kind === 'bev')
  const pp = v => (num(v) != null ? money(num(v)) : '')
  return (
    <aside className="fmenus" aria-label="Menus">
      <div className="fmhead"><b>Menus</b><button className="x" aria-label="Close" onClick={onClose}>×</button></div>
      {err && <div className="formerr">{err}</div>}
      <div className="fmbody">
        {food.map(p => (
          <section key={p.id} className={'fmpkg' + (open === p.id ? ' open' : '')}>
            <button className="fmname" aria-expanded={open === p.id} onClick={() => setOpen(open === p.id ? null : p.id)}><b>{p.name}</b><small>{num(p.price) != null ? `${pp(p.price)}pp` : ''}</small></button>
            {open === p.id && <>
              <button className="fmitem fmwhole" onClick={() => onAdd('food', [newLine('head', { name: p.name, price: num(p.price) != null ? String(p.price) : '' })])}><b>{p.name}</b><small>Heading</small></button>
              {(p.courses || []).map((c, ci) => (
                <div key={ci} className="fmcourse">
                  {(p.courses.length > 1 || c.name !== p.name) && <h4>{c.name}</h4>}
                  {c.items.map((it, ii) => (
                    <button key={ii} className="fmitem" onClick={() => onAdd('food', [newLine('item', { name: it.name, desc: it.desc || '', price: num(it.price) != null ? String(it.price) : '' })])}>
                      <b>{it.name}</b>{it.desc && <small>{it.desc}</small>}{num(it.price) != null && <em>{pp(it.price)}</em>}
                    </button>
                  ))}
                </div>
              ))}
            </>}
          </section>
        ))}
        {!!bev.length && <h3>Bar</h3>}
        {bev.map(p => (
          <button key={p.id} className="fmitem" onClick={() => onAdd('bev', [barLine(p, 1, '')])}><b>{p.name}</b>{p.includes && <small>{p.includes}</small>}{num(p.price) != null && <em>{pp(p.price)}</em>}</button>
        ))}
      </div>
    </aside>
  )
}

// Clean charges table. Double-click a row for its options; rows drag into any order.
function Charges({ data, st, ro, onCharges, onOpen, onAdd }) {
  const c = useMemo(() => charges(data, st), [data, st])
  const [drag, setDrag] = useState(null)
  const m = st.estimate
  const cell = (r, k) => (r.lo[k] || r.hi[k] ? showRange(r.lo[k], r.hi[k], m) : '')
  const drop = i => {
    if (drag == null || drag === i) return setDrag(null)
    const next = [...data.charges]
    const [moved] = next.splice(drag, 1)
    next.splice(i, 0, moved)
    setDrag(null); onCharges(next)
  }
  return (
    <>
      <table className="fcharges">
        <thead><tr><th colSpan={2}>Charges</th><th>House/Service ({Math.round(st.house * 100)}%)</th><th>Subtotal</th><th>Tax Rate</th><th>Tax</th><th>Total</th></tr></thead>
        <tbody>
          {c.rows.map((r, i) => (
            <tr key={r.id} className={'crow' + (ro ? '' : ' ed') + (drag === i ? ' dragging' : '')} draggable={!ro}
              onDragStart={() => setDrag(i)} onDragEnd={() => setDrag(null)} onDragOver={e => { if (drag != null) e.preventDefault() }} onDrop={() => drop(i)}
              onDoubleClick={ro ? undefined : () => onOpen(data.charges[i])}>
              <td>{r.label}</td>
              <td>{cell(r, 'base')}</td>
              <td>{r.houseRate ? cell(r, 'house') : ''}</td>
              <td>{cell(r, 'sub')}</td>
              <td>{(r.rate * 100).toFixed(2)}%</td>
              <td>{r.lo.tax || r.hi.tax ? cell(r, 'tax') : ''}</td>
              <td>{cell(r, 'total')}</td>
            </tr>
          ))}
          <tr className="grand"><td>Grand Total</td><td /><td /><td /><td>{data.exempt ? 'Exempt' : ''}</td><td /><td>{c.grand[1] ? showRange(c.grand[0], c.grand[1], m) : ''}</td></tr>
        </tbody>
      </table>
      {c.ranged && <p className="estimate">Estimate</p>}
      {!ro && <button className="addln addcharge" onClick={onAdd || (() => onOpen({ id: uid(), label: '', src: 'fixed', amount: '', house: false, tax: 0, isNew: true }))}>+ Additional charges</button>}
    </>
  )
}

export function ChargeSheet({ row, calc, st, onClose, onSave, onRemove }) {
  const [f, setF] = useState(() => ({ ...row, taxPct: String(Math.round((Number(row.tax) || 0) * 10000) / 100) }))
  const set = (k, v) => setF(x => ({ ...x, [k]: v }))
  const presets = st.presets || []
  const fixed = f.src === 'fixed'
  const save = () => {
    const { taxPct, isNew, ...r } = f
    onSave({ ...r, label: r.label.trim() || 'Charge', tax: (num(taxPct) || 0) / 100 })
  }
  return (
    <Sheet title={row.isNew ? row.label || 'New charge' : row.label} onClose={onClose}
      footer={<>
        {!row.isNew && fixed && <button className="btn danger" style={{ marginRight: 'auto' }} onClick={onRemove}>Remove</button>}
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn primary" disabled={fixed && num(f.amount) == null} onClick={save}>{row.isNew ? 'Add' : 'Save'}</button>
      </>}>
      <div className="stack">
        {row.isNew && !row.label && presets.length > 0 && (
          <select className="in" value="" aria-label="Saved charges" onChange={e => { const p = presets[Number(e.target.value)]; if (p) setF(x => ({ ...x, label: p.label, amount: p.amount == null ? '' : String(p.amount), house: !!p.house, taxPct: String((p.tax || 0) * 100) })) }}>
            <option value="">Saved charges</option>
            {presets.map((p, i) => <option key={i} value={i}>{p.label}{p.amount != null ? ` (${money(p.amount)})` : ''}</option>)}
          </select>
        )}
        <label><span className="lbl">Label</span><input className="in" value={f.label} onChange={e => set('label', e.target.value)} autoFocus={row.isNew} /></label>
        <div className="two">
          <label><span className="lbl">Amount</span><input className="in" inputMode="decimal" value={f.amount} placeholder={!fixed && calc ? money(calc.lo.base) : ''} onChange={e => set('amount', e.target.value)} /></label>
          <label><span className="lbl">Tax rate %</span><input className="in" inputMode="decimal" value={f.taxPct} onChange={e => set('taxPct', e.target.value)} /></label>
        </div>
        <div className="swrow"><span>House charge ({Math.round(st.house * 100)}%)</span><Switch on={!!f.house} onChange={v => set('house', v)} label="House charge" /></div>
      </div>
    </Sheet>
  )
}
