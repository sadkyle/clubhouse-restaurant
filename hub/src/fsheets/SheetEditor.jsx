import { useEffect, useRef, useState } from 'react'
import { getEvent, sheetsFor, saveSheet, saveEvent, deleteEvent, diningRooms, daysOf, createInvoice, getWeek, moveSheetDay, readyForCalendar, listPackages, sheetLinks, deleteSheet } from '../lib/club.js'
import { buildDocx, download, fileName } from './docx.js'
import { fmtDate } from '../lib/time.js'
import { canEdit } from '../lib/access.js'
import { useUnsaved, registerResolver, dropLeft } from '../lib/unsaved.js'
import { Sheet, Switch, ExitApp, SaveAsk, Toast, DotMenu } from '../ui.jsx'
import { EventSheet } from '../shell/EventSheet.jsx'
import { normalize, blankSheet, newLine, money, charges, uid, num, barLine, insertLines, toggleHead, FONTS } from './model.js'
import { Paper, focusRow, lineOf, ZoomControl } from './Paper.jsx'
import { activeLayout, SIZES } from './layout.js'
import { useFsSettings, usePlaces } from './settings.js'
import { mondayOf, timesIn } from './hurricane.js'
import { emailPacket } from './send.js'
import { Builder } from './Builder.jsx'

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
  const manager = !!acc.me && (acc.me.role === 'owner' || acc.me.role === 'manager')
  const st = useFsSettings()
  const places = usePlaces()
  const [ev, setEv] = useState(null)
  const [rooms, setRooms] = useState([])
  const [sheets, setSheets] = useState({})
  const [day, setDay] = useState(() => params().get('day') || '')
  const [state, setState] = useState('')  // '', 'saving', 'saved', 'unsaved', error text
  const fromNew = useRef(!!params().get('build')) // wizard opened straight from + New event
  const [modal, setModal] = useState(() => (params().get('build') && editor ? 'build' : null)) // 'event' | 'build' | 'more' | 'unlock' | 'leave' | 'sent' | 'add' | 'del' | { delAsk } | { charge }
  const [published, setPublished] = useState(null) // the week's published_at, once known
  const [unlocked, setUnlocked] = useState(false)
  const [, setTick] = useState(0)
  const [err, setErr] = useState('')
  const [cur, setCur] = useState(null) // the menu row being edited: { which, id }
  const [menus, setMenus] = useState(false)
  const [review, setReview] = useState(false) // after the wizard: the sheet with only its times open
  const [toast, setToast] = useState(null)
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
    setModal(null); setReview(true); window.history.replaceState(null, '', `?day=${d}`)
  }
  const word = async () => download(await buildDocx({ sheets: [{ head: ev, day, data, roomNames }], st, title: ev.title }), fileName(`${ev.title} ${day}`) + '.docx')
  // Share: the Word file through the device's share sheet, where the browser has one.
  const canShare = typeof navigator !== 'undefined' && !!navigator.canShare && navigator.canShare({ files: [new File([''], 'x.docx', { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' })] })
  const share = async () => {
    const blob = await buildDocx({ sheets: [{ head: ev, day, data, roomNames }], st, title: ev.title })
    const file = new File([blob], fileName(`${ev.title} ${day}`) + '.docx', { type: blob.type || 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' })
    try { await navigator.share({ files: [file], title: ev.title }) } catch { /* closed */ }
  }
  const pickDay = d => { setDay(d); setUnlocked(false); window.history.replaceState(null, '', `?day=${d}`) }
  const close = () => { setModal(null); window.history.replaceState(null, '', `?day=${day}`) }
  // Canceling a wizard started from + New event throws the draft event (and its blank sheet) away.
  const discardNew = async () => {
    Object.values(timers.current).forEach(clearTimeout)
    pend.current.clear(); dropLeft(['fsheet-' + eventId])
    await deleteEvent(ev.id).catch(() => {})
    go(`/function-sheets?week=${mondayOf(day)}`)
  }
  const back = () => (pend.current.size && !auto ? setModal('leave') : go('/function-sheets'))
  const save = async () => {
    try {
      await flush()
      if (published && st.emailPackets) setModal('sent')
    } catch { /* state shows the error */ }
  }
  const dirty = pend.current.size > 0
  const h = hist.current
  // Delete: Yes on the first ask looks up what's attached; with nothing attached the sheet goes at once.
  const removeNow = async picked => {
    try {
      Object.values(timers.current).forEach(clearTimeout)
      await deleteSheet(ev.id, day, picked)
      pend.current.clear(); dropLeft(['fsheet-' + eventId])
      go('/function-sheets')
    } catch (e) { setModal({ delErr: e.message }) }
  }
  const askDelete = async () => {
    setModal('delwait')
    try {
      const items = await sheetLinks(ev, day)
      if (!items.length) return removeNow([])
      setModal({ delAsk: items })
    } catch (e) { setModal({ delErr: e.message }) }
  }

  const makeInvoice = async () => {
    const { title, contact, phone, email, sponsor, guest_count } = ev
    const i = await createInvoice({ event_id: ev.id, day, head: { title, contact, phone, email, sponsor, guest_count }, data: JSON.parse(JSON.stringify(data)) })
    go(`/function-sheets/invoices/${i.id}`)
  }

  return (
    <Frame go={go} onBack={back} title={ev.title || 'New event'} right={review && !ro ? <>
      <button className="hbtn" onClick={() => setReview(false)}>Edit</button>
      <button className="hbtn" onClick={async () => { try { await flush(); setToast({ msg: 'Saved' }) } catch (e) { setToast({ msg: e.message, kind: 'err' }) } }}>Save</button>
      {canShare && <button className="hbtn" onClick={share}>Share</button>}
      <button className="hbtn" onClick={() => setTimeout(() => window.print(), 50)}>Print</button>
      <button className="hbtn" onClick={word}>Word</button>
    </> : <>
      {state && <span className="savest">{state === 'saving' ? 'Saving…' : state === 'saved' ? 'Saved' : state === 'unsaved' ? 'Unsaved' : state}</span>}
      {!ro && <button className="hbtn icon" aria-label="Undo" disabled={!h.past.length} onClick={undo}>↶</button>}
      {!ro && <button className="hbtn icon" aria-label="Redo" disabled={!h.future.length} onClick={redo}>↷</button>}
      {editor && locked && <button className="hbtn" onClick={() => setModal('unlock')}>Edit</button>}
      {!ro && <button className={'hbtn' + (dirty && !auto ? ' primary' : '')} disabled={!dirty} onClick={save}>Save</button>}
      {!ro && <button className="hbtn hide-sm" onClick={() => setModal('build')}>Event Wizard</button>}
      {editor && <DotMenu button={{ text: 'More' }} label="More" items={[
        !ro && ev.source !== 'outlook' && { label: 'Event details', onClick: () => setModal('event') },
        !ro && window.innerWidth <= 760 && { label: 'Event Wizard', onClick: () => setModal('build') },
        !ro && { label: 'Tax exempt', check: !!data.exempt, keep: true, onClick: () => setData(x => ({ ...x, exempt: !x.exempt })) },
        { sep: true },
        { label: 'Word', onClick: () => word() },
        { label: 'Print or PDF', onClick: () => setTimeout(() => window.print(), 50) },
        { label: 'Make invoice', onClick: makeInvoice },
        manager && { sep: true },
        manager && { label: 'Delete function sheet', danger: true, onClick: () => setModal('del') },
      ]} />}
    </>}>
      {days.length > 1 && (
        <nav className="daytabs" role="tablist">
          {days.map(d => <button key={d} role="tab" aria-selected={d === day} className={d === day ? 'on' : ''} onClick={() => pickDay(d)}>{fmtDate(d)}</button>)}
        </nav>
      )}
      <datalist id="fsplaces">{places.map(p => <option key={p} value={p} />)}</datalist>
      <Toast msg={toast?.msg} kind={toast?.kind} onDone={() => setToast(null)} />
      {!ro && !review && <Toolbar shift={menus} cur={cur} tpl={activeLayout(st)} style={data.style} onStyle={v => setData(x => { const { style, ...rest } = x; return v ? { ...rest, style: v } : rest })} isHead={!!cur && lineOf(data, cur)?.kind === 'head'} menus={menus} onMenus={() => setMenus(!menus)}
        onHeading={() => {
          const was = lineOf(data, cur)
          setData(x => toggleHead(x, cur.which, cur.id))
          focusRow(cur.id, was?.kind === 'head' ? 'name' : 'time')
        }} />}
      <ZoomControl />
      <div className={'paperwrap' + (menus && !ro ? ' withmenus' : '')}>
        <Paper ro={ro || review} timesOnly={review && !ro} flagBlank={review && !ro} onRow={setCur} st={st} day={day} data={data} head={ev} onHead={setEvField} onHeadMany={setEvFields} onDate={days.length === 1 ? setDate : null} roomNames={roomNames} setData={setData}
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
      {modal === 'del' && (
        <Sheet title="Are you sure you want to delete this function sheet?" onClose={close}
          footer={<><button className="btn" onClick={close}>No</button><button className="btn primary" onClick={askDelete}>Yes</button></>} />
      )}
      {modal === 'delwait' && <Sheet title="Deleting…" onClose={close} />}
      {modal?.delAsk && <DeleteAsk items={modal.delAsk} onClose={close} onDelete={removeNow} />}
      {modal?.delErr && <Sheet title="Could not delete" onClose={close} footer={<button className="btn" onClick={close}>OK</button>}><div className="formerr">{modal.delErr}</div></Sheet>}
      {modal === 'build' && <Builder ev={ev} data={data} st={st} rooms={rooms} onClose={close} onClubhouse={close} onDone={wizardDone}
        isNew={fromNew.current && !!ev.draft} onDiscard={discardNew} />}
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

// Second ask: what else to delete with the sheet. Nothing is deleted until Delete or Delete all.
function DeleteAsk({ items, onClose, onDelete }) {
  const [picked, setPicked] = useState([])
  const [busy, setBusy] = useState(false)
  const go = async keys => { setBusy(true); await onDelete(keys); setBusy(false) }
  return (
    <Sheet title="Would you also like to delete?" onClose={onClose}
      footer={<>
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn" disabled={busy} onClick={() => go(items.map(i => i.key))}>Delete all</button>
        <button className="btn primary" disabled={busy} onClick={() => go(picked)}>Delete</button>
      </>}>
      <div className="delpick">
        {items.map(i => {
          const on = picked.includes(i.key)
          return <label key={i.key} className={on ? 'on' : ''}><input type="checkbox" checked={on} onChange={() => setPicked(on ? picked.filter(k => k !== i.key) : [...picked, i.key])} />{i.label}</label>
        })}
      </div>
    </Sheet>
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

// Editing toolbar over the sheet: Heading flips the current row; Menus opens the package dishes on the side.
// Font and Size here change this sheet only; picking the template's own value puts the sheet back on the template.
function Toolbar({ cur, isHead, onHeading, menus, onMenus, shift, tpl, style, onStyle }) {
  const font = style?.font || tpl.font, size = style?.size || tpl.size
  const pick = (k, v) => {
    const next = { ...(style || {}), [k]: v }
    if (next[k] === tpl[k]) delete next[k]
    onStyle(Object.keys(next).length ? next : null)
  }
  return (
    <div className={'ftools' + (shift ? ' shift' : '')}>
      <button className={'tbtn' + (isHead ? ' on' : '')} aria-pressed={isHead} disabled={!cur} onMouseDown={e => e.preventDefault()} onClick={onHeading}>Heading</button>
      <select className="tsel" value={font} aria-label="Font" onChange={e => pick('font', e.target.value)}>{Object.keys(FONTS).map(k => <option key={k}>{k}</option>)}</select>
      <select className="tsel tsize" value={size} aria-label="Size" onChange={e => pick('size', Number(e.target.value))}>{[...new Set([...SIZES, tpl.size])].sort((a, b) => a - b).map(n => <option key={n} value={n}>{n}</option>)}</select>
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
