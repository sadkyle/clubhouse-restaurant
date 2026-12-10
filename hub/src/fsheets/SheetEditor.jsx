import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { getEvent, sheetsFor, saveSheet, saveEvent, diningRooms, daysOf, createInvoice } from '../lib/club.js'
import { buildDocx, download, fileName } from './docx.js'
import { fmtDate } from '../lib/time.js'
import { canEdit } from '../lib/access.js'
import { useUnsaved, registerResolver, dropLeft } from '../lib/unsaved.js'
import { Sheet, Switch, ExitApp } from '../ui.jsx'
import { EventSheet } from '../shell/EventSheet.jsx'
import { normalize, blankSheet, newLine, newBlock, lineRange, money, charges, showRange, uid, num, FONTS, KINDS } from './model.js'
import { useFsSettings, usePlaces } from './settings.js'
import { Builder } from './Builder.jsx'

const ordinalDate = d => {
  const dt = new Date(d + 'T12:00:00')
  const n = dt.getDate(), s = n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th'
  return `${dt.toLocaleDateString('en-US', { weekday: 'long' })}, ${dt.toLocaleDateString('en-US', { month: 'long' })} ${n}${s}, ${dt.getFullYear()}`
}
const KIND_LABEL = { head: 'H', sub: 'C', item: 'D' }
const KIND_NAME = { head: 'Heading', sub: 'Course', item: 'Dish' }
const params = () => new URLSearchParams(window.location.search)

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
export function SheetEditor({ acc, go, eventId }) {
  const ro = !canEdit(acc.me, acc.tools, 'function-sheets')
  const st = useFsSettings()
  const places = usePlaces()
  const [ev, setEv] = useState(null)
  const [rooms, setRooms] = useState([])
  const [sheets, setSheets] = useState({})
  const [day, setDay] = useState(() => params().get('day') || '')
  const [state, setState] = useState('')  // '', 'saving', 'saved', error text
  const [modal, setModal] = useState(() => (params().get('build') && !ro ? 'build' : null)) // 'event' | 'build' | 'more' | { charge }
  const [err, setErr] = useState('')
  const timers = useRef({})
  const norm = useRef({}) // day -> { src, st, data }, so unsaved defaults keep stable ids between renders

  useEffect(() => {
    let live = true
    Promise.all([getEvent(eventId), sheetsFor(eventId), diningRooms().catch(() => [])]).then(([e, ss, rs]) => {
      if (!live) return
      if (!e) { setErr('This event is gone.'); return }
      setEv(e); setRooms(rs)
      setSheets(Object.fromEntries(ss.map(s => [s.day, s.data])))
      savedCopy.current = { sheets: Object.fromEntries(ss.map(s => [s.day, s.data])), event: e }
      const days = daysOf(e)
      setDay(d => (days.includes(d) ? d : days[0]))
    }).catch(x => setErr(x.message))
    return () => { live = false }
  }, [eventId])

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
  // Leaving the editor (Back, another page) saves what's pending instead of dropping it.
  useEffect(() => () => { Object.values(timers.current).forEach(clearTimeout); flush().catch(() => {}) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const later = (key, fn, kind, value, d) => {
    clearTimeout(timers.current[key])
    setState('saving')
    pend.current.set(key, { fn, kind, value, day: d })
    timers.current[key] = setTimeout(() => { run(key).catch(() => {}) }, 700)
  }
  useUnsaved('fsheet-' + eventId, {
    autosave: true,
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

  if (err) return <Frame go={go}><div className="formerr" style={{ margin: 24 }}>{err}</div></Frame>
  if (!ev) return <Frame go={go} />

  const days = daysOf(ev)
  const cached = norm.current[day]
  const data = cached && cached.src === sheets[day] && cached.st === st ? cached.data : (norm.current[day] = { src: sheets[day], st, data: sheets[day] ? normalize(sheets[day], st) : blankSheet(st) }).data
  const roomNames = ev.rooms.map(k => rooms.find(r => r.key === k)?.name || k).join(', ')
  const setData = fn => {
    const next = fn(data)
    norm.current[day] = { src: next, st, data: next }
    setSheets(s => ({ ...s, [day]: next }))
    const d = day
    later('sheet-' + d, () => saveSheet(ev.id, d, next), 'sheet', next, d)
  }
  const setEvField = (k, v) => {
    const next = { ...ev, [k]: v }
    setEv(next)
    later('event', () => saveEvent(next), 'event', next)
  }
  const pickDay = d => { setDay(d); window.history.replaceState(null, '', `?day=${d}`) }
  const close = () => { setModal(null); window.history.replaceState(null, '', `?day=${day}`) }

  return (
    <Frame go={go} title={ev.title} right={<>
      {state && <span className="savest">{state === 'saving' ? 'Saving…' : state === 'saved' ? 'Saved' : state}</span>}
      {!ro && <button className="hbtn" onClick={() => setModal('build')}>Builder</button>}
      {!ro && <button className="hbtn" onClick={() => setModal('more')}>More</button>}
    </>}>
      {days.length > 1 && (
        <nav className="daytabs" role="tablist">
          {days.map(d => <button key={d} role="tab" aria-selected={d === day} className={d === day ? 'on' : ''} onClick={() => pickDay(d)}>{fmtDate(d)}</button>)}
        </nav>
      )}
      <datalist id="fsplaces">{places.map(p => <option key={p} value={p} />)}</datalist>
      <div className="paperwrap">
        <Paper ro={ro} st={st} day={day} data={data} head={ev} onHead={setEvField} roomNames={roomNames} setData={setData} onOpenCharge={c => setModal({ charge: c })} />
      </div>

      {modal === 'event' && <EventSheet event={ev} rooms={rooms} date={ev.start_date} onClose={close}
        onSaved={e => { setEv(e); close(); if (!daysOf(e).includes(day)) pickDay(daysOf(e)[0]) }}
        onDeleted={() => go('/function-sheets')} />}
      {modal === 'more' && (
        <Sheet title="More" onClose={close}>
          <div className="stack">
            {ev.source !== 'outlook' && <button className="btn big" onClick={() => setModal('event')}>Event details</button>}
            <div className="swrow"><span>Tax exempt</span><Switch on={!!data.exempt} onChange={v => setData(x => ({ ...x, exempt: v }))} label="Tax exempt" /></div>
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
      {modal === 'build' && <Builder ev={ev} data={data} roomNames={roomNames} places={places} onClose={close}
        onDone={next => { setData(() => next); close() }} />}
      {modal?.charge && <ChargeSheet row={modal.charge} st={st} calc={charges(data, st).rows.find(r => r.id === modal.charge.id)} onClose={close}
        onSave={row => { setData(x => ({ ...x, charges: x.charges.some(c => c.id === row.id) ? x.charges.map(c => (c.id === row.id ? row : c)) : [...x.charges, row] })); close() }}
        onRemove={() => { setData(x => ({ ...x, charges: x.charges.filter(c => c.id !== modal.charge.id) })); close() }} />}
    </Frame>
  )
}

// The printed sheet. head holds the event fields (title, contact, phone, email, sponsor, guest_count); onHead edits them.
export function Paper({ ro, st, day, data, head, onHead, roomNames = '', setData, onOpenCharge, invoice }) {
  return (
    <article className={'paper' + (ro ? ' ro' : '') + (invoice ? ' inv' : '')} style={{ '--pf': FONTS[st.font] || FONTS.Garamond }}>
      {invoice && <h1 className="invtitle">INVOICE</h1>}
      <table className="fhead">
        <tbody>
          <tr>
            <td><span>Event:</span> <Cell ro={ro} bold value={head.title} onChange={v => onHead('title', v)} /></td>
            <td><span>Date:</span> {day ? ordinalDate(day) : ''}</td>
            <td><span>Timing:</span> <Cell ro={ro} value={data.timing} onChange={v => setData(x => ({ ...x, timing: v }))} multi /></td>
          </tr>
          <tr>
            <td colSpan={2}><span>Location:</span> <Cell ro={ro} value={data.location} ph={roomNames} onChange={v => setData(x => ({ ...x, location: v }))} multi /></td>
            <td><span>Guest Count:</span> <Cell ro={ro} bold value={data.guests} ph={head.guest_count} onChange={v => setData(x => ({ ...x, guests: v }))} multi /></td>
          </tr>
          <tr>
            <td colSpan={2}><span>Contact:</span> <Cell ro={ro} value={head.contact} onChange={v => onHead('contact', v)} /></td>
            <td><span>Member Sponsor:</span> <Cell ro={ro} value={head.sponsor} onChange={v => onHead('sponsor', v)} multi /></td>
          </tr>
          <tr>
            <td colSpan={2}><span>Phone:</span> <Cell ro={ro} value={head.phone} onChange={v => onHead('phone', v)} /></td>
            <td><span>Email:</span> <Cell ro={ro} value={head.email} onChange={v => onHead('email', v)} /></td>
          </tr>
        </tbody>
      </table>

      <MenuTable ro={ro} st={st} head="FOOD MENU" timeCol blocks={data.blocks} onBlocks={blocks => setData(x => ({ ...x, blocks }))} />
      <MenuTable ro={ro} st={st} head="BEVERAGE MENU" blocks={[{ id: 'bev', lines: data.bev }]} onBlocks={b => setData(x => ({ ...x, bev: b[0].lines }))} />

      <table className="fbox">
        <thead><tr><th>SETUP NOTES</th></tr></thead>
        <tbody>
          <tr><td><Cell ro={ro} multi center bold value={data.setup} onChange={v => setData(x => ({ ...x, setup: v }))} /></td></tr>
          <tr><td className="mtr"><span>Menu to Read:</span> <Cell ro={ro} value={data.menuToRead} onChange={v => setData(x => ({ ...x, menuToRead: v }))} /></td></tr>
        </tbody>
      </table>

      <Charges ro={ro} st={st} data={data} onCharges={cs => setData(x => ({ ...x, charges: cs }))} onOpen={onOpenCharge} />
    </article>
  )
}

export function Frame({ go, title, right, children }) {
  return (
    <div className="shell fsx">
      <header className="shellbar">
        <ExitApp />
        <button className="hbtn" onClick={() => go('/function-sheets')}>‹ Function Sheets</button>
        <span className="barttl ellip">{title}</span>
        <span className="grow" />
        {right}
      </header>
      {children}
    </div>
  )
}

// Click-to-edit text. Looks like the printed sheet until focused.
function Cell({ value, onChange, ro, multi, center, bold, italic, ph, list, className = '' }) {
  const ref = useRef(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (el && multi) { el.style.height = '0px'; el.style.height = el.scrollHeight + 'px' }
  })
  const cls = 'cell' + (center ? ' c' : '') + (bold ? ' b' : '') + (italic ? ' i' : '') + (className ? ' ' + className : '')
  if (ro) return <span className={cls + ' rov'}>{value || ph || ''}</span>
  const p = { ref, className: cls, value: value || '', placeholder: ph || '', onChange: e => onChange(e.target.value), spellCheck: true }
  return multi ? <textarea rows={1} {...p} /> : <input {...p} list={list} />
}

// TIME | FOOD MENU | PRICE | QTY | TOTAL, or the beverage version without a time column.
function MenuTable({ head, blocks, onBlocks, timeCol, ro, st }) {
  const [drag, setDrag] = useState(null) // { b, i }
  const setBlock = (bi, fn) => onBlocks(blocks.map((b, i) => (i === bi ? fn(b) : b)))
  const setLine = (bi, li, patch) => setBlock(bi, b => ({ ...b, lines: b.lines.map((l, i) => (i === li ? { ...l, ...patch } : l)) }))
  const addLine = (bi, at, kind) => setBlock(bi, b => { const ls = [...b.lines]; ls.splice(at, 0, newLine(kind)); return { ...b, lines: ls } })
  const delLine = (bi, li) => setBlock(bi, b => ({ ...b, lines: b.lines.filter((_, i) => i !== li) }))
  const nextKind = k => KINDS[(KINDS.indexOf(k) + 1) % KINDS.length]
  const drop = (bi, li) => {
    if (!drag) return
    const next = blocks.map(b => ({ ...b, lines: [...b.lines] }))
    const [moved] = next[drag.b].lines.splice(drag.i, 1)
    const at = drag.b === bi && drag.i < li ? li - 1 : li
    next[bi].lines.splice(at, 0, moved)
    setDrag(null)
    onBlocks(next)
  }
  const cols = timeCol ? 5 : 4
  return (
    <table className="fmenu">
      <colgroup>{timeCol && <col style={{ width: '13%' }} />}<col /><col style={{ width: '11.5%' }} /><col style={{ width: '7%' }} /><col style={{ width: '12%' }} /></colgroup>
      <thead><tr>{timeCol && <th>TIME</th>}<th>{head}</th><th>PRICE</th><th>QTY</th><th>TOTAL</th></tr></thead>
      {blocks.map((b, bi) => (
        <tbody key={b.id} className="fblock">
          {b.lines.map((l, li) => {
            const r = lineRange(l)
            return (
              <tr key={l.id} className={'fline ' + l.kind + (drag && drag.b === bi && drag.i === li ? ' dragging' : '')}
                onDragOver={e => { if (drag) e.preventDefault() }} onDrop={() => drop(bi, li)}>
                {timeCol && li === 0 && (
                  <td className="ftime" rowSpan={b.lines.length + (ro ? 0 : 1)}>
                    <Cell ro={ro} multi value={b.time} onChange={v => setBlock(bi, x => ({ ...x, time: v }))} />
                    <Cell ro={ro} list="fsplaces" value={b.place} onChange={v => setBlock(bi, x => ({ ...x, place: v }))} className="i" />
                    {!ro && blocks.length > 1 && <button className="mini del" aria-label="Remove time block" onClick={() => onBlocks(blocks.filter((_, i) => i !== bi))}>×</button>}
                  </td>
                )}
                <td className="fitem">
                  {!ro && (
                    <span className="ltools">
                      <span className="grip" draggable onDragStart={e => { e.dataTransfer.effectAllowed = 'move'; setDrag({ b: bi, i: li }) }} onDragEnd={() => setDrag(null)} aria-label="Drag">⋮⋮</span>
                      <button className="mini" aria-label={KIND_NAME[l.kind]} onClick={() => setLine(bi, li, { kind: nextKind(l.kind) })}>{KIND_LABEL[l.kind]}</button>
                      <button className="mini" aria-label="Add line below" onClick={() => addLine(bi, li + 1, 'item')}>+</button>
                      <button className="mini del" aria-label="Remove line" onClick={() => delLine(bi, li)}>×</button>
                    </span>
                  )}
                  <Cell ro={ro} center bold={l.kind !== 'sub'} italic={l.kind === 'sub'} multi value={l.name} onChange={v => setLine(bi, li, { name: v })} className={l.kind === 'head' ? 'u' : ''} />
                  {(l.kind === 'item' && (!ro || l.desc)) && <Cell ro={ro} center italic multi value={l.desc} onChange={v => setLine(bi, li, { desc: v })} className="desc" />}
                </td>
                <td className="fnum">
                  <Cell ro={ro} value={l.price} onChange={v => setLine(bi, li, { price: v })} />
                  {num(l.hi) != null && <span className="hito">to<Cell ro={ro} value={l.hi} onChange={v => setLine(bi, li, { hi: v })} /></span>}
                </td>
                <td className="fnum"><Cell ro={ro} value={l.qty} onChange={v => setLine(bi, li, { qty: v })} /></td>
                <td className={'fnum tot' + (r && r[1] > r[0] ? ' est' : '')}>{r ? showRange(r[0], r[1], st.estimate) : ''}</td>
              </tr>
            )
          })}
          {!ro && (
            <tr className="faddrow"><td colSpan={cols - (timeCol ? 1 : 0)}>
              <button className="addln" onClick={() => addLine(bi, b.lines.length, 'item')}>+ Dish</button>
              <button className="addln" onClick={() => addLine(bi, b.lines.length, 'sub')}>+ Course</button>
              <button className="addln" onClick={() => addLine(bi, b.lines.length, 'head')}>+ Heading</button>
              {timeCol && bi === blocks.length - 1 && <button className="addln" onClick={() => onBlocks([...blocks, newBlock()])}>+ Time block</button>}
            </td></tr>
          )}
        </tbody>
      ))}
    </table>
  )
}

// Clean charges table. Double-click a row for its options; rows drag into any order.
function Charges({ data, st, ro, onCharges, onOpen }) {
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
      {!ro && <button className="addln addcharge" onClick={() => onOpen({ id: uid(), label: '', src: 'fixed', amount: '', house: false, tax: 0, isNew: true })}>+ Charge</button>}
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
    <Sheet title={row.isNew ? 'New charge' : row.label} onClose={onClose}
      footer={<>
        {!row.isNew && fixed && <button className="btn danger" style={{ marginRight: 'auto' }} onClick={onRemove}>Remove</button>}
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn primary" disabled={fixed && num(f.amount) == null} onClick={save}>{row.isNew ? 'Add' : 'Save'}</button>
      </>}>
      <div className="stack">
        {row.isNew && presets.length > 0 && (
          <select className="in" value="" aria-label="Saved charges" onChange={e => { const p = presets[Number(e.target.value)]; if (p) setF(x => ({ ...x, label: p.label, amount: String(p.amount), house: !!p.house, taxPct: String((p.tax || 0) * 100) })) }}>
            <option value="">Saved charges</option>
            {presets.map((p, i) => <option key={i} value={i}>{p.label} ({money(p.amount)})</option>)}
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
