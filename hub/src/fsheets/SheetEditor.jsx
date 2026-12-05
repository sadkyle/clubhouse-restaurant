import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { getEvent, sheetsFor, saveSheet, saveEvent, diningRooms, daysOf } from '../lib/club.js'
import { fmtDate } from '../lib/time.js'
import { canEdit } from '../lib/access.js'
import { EventSheet } from '../shell/EventSheet.jsx'
import { normalize, blankSheet, newLine, newBlock, lineTotal, money, charges } from './model.js'

const ordinalDate = d => {
  const dt = new Date(d + 'T12:00:00')
  const n = dt.getDate(), s = n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th'
  return `${dt.toLocaleDateString('en-US', { weekday: 'long' })}, ${dt.toLocaleDateString('en-US', { month: 'long' })} ${n}${s}, ${dt.getFullYear()}`
}

// One event, one sheet per day. The sheet is a fillable copy of T's Word layout.
export function SheetEditor({ acc, go, eventId }) {
  const ro = !canEdit(acc.me, acc.tools, 'function-sheets')
  const [ev, setEv] = useState(null)
  const [rooms, setRooms] = useState([])
  const [sheets, setSheets] = useState({})
  const [day, setDay] = useState(() => new URLSearchParams(window.location.search).get('day') || '')
  const [state, setState] = useState('')  // '', 'saving', 'saved', error text
  const [editEv, setEditEv] = useState(false)
  const [err, setErr] = useState('')
  const timers = useRef({})

  useEffect(() => {
    let live = true
    Promise.all([getEvent(eventId), sheetsFor(eventId), diningRooms().catch(() => [])]).then(([e, ss, rs]) => {
      if (!live) return
      if (!e) { setErr('This event is gone.'); return }
      setEv(e); setRooms(rs)
      setSheets(Object.fromEntries(ss.map(s => [s.day, normalize(s.data)])))
      const days = daysOf(e)
      setDay(d => (days.includes(d) ? d : days[0]))
    }).catch(x => setErr(x.message))
    return () => { live = false }
  }, [eventId])

  useEffect(() => () => Object.values(timers.current).forEach(clearTimeout), [])
  const later = (key, fn) => {
    clearTimeout(timers.current[key])
    setState('saving')
    timers.current[key] = setTimeout(async () => {
      try { await fn(); setState('saved') } catch (e) { setState(e.message) }
    }, 700)
  }

  if (err) return <Frame go={go}><div className="formerr" style={{ margin: 24 }}>{err}</div></Frame>
  if (!ev) return <Frame go={go} />

  const days = daysOf(ev)
  const data = sheets[day] || blankSheet()
  const roomNames = ev.rooms.map(k => rooms.find(r => r.key === k)?.name || k).join(', ')
  const setData = fn => {
    const next = fn(data)
    setSheets(s => ({ ...s, [day]: next }))
    const d = day
    later('sheet-' + d, () => saveSheet(ev.id, d, next))
  }
  const setEvField = (k, v) => {
    const next = { ...ev, [k]: v }
    setEv(next)
    later('event', () => saveEvent(next))
  }

  return (
    <Frame go={go} title={ev.title} right={<>
      {state && <span className="savest">{state === 'saving' ? 'Saving…' : state === 'saved' ? 'Saved' : state}</span>}
      {!ro && <button className="hbtn" onClick={() => setEditEv(true)}>Event</button>}
    </>}>
      {days.length > 1 && (
        <nav className="daytabs" role="tablist">
          {days.map(d => (
            <button key={d} role="tab" aria-selected={d === day} className={d === day ? 'on' : ''} onClick={() => { setDay(d); window.history.replaceState(null, '', `?day=${d}`) }}>
              {fmtDate(d)}
            </button>
          ))}
        </nav>
      )}
      <div className="paperwrap">
        <article className={'paper' + (ro ? ' ro' : '')}>
          <table className="fhead">
            <tbody>
              <tr>
                <td><span>Event:</span> <Cell ro={ro} bold value={ev.title} onChange={v => setEvField('title', v)} /></td>
                <td><span>Date:</span> {ordinalDate(day)}</td>
                <td><span>Timing:</span> <Cell ro={ro} value={data.timing} onChange={v => setData(x => ({ ...x, timing: v }))} multi /></td>
              </tr>
              <tr>
                <td colSpan={2}><span>Location:</span> <Cell ro={ro} value={data.location} ph={roomNames} onChange={v => setData(x => ({ ...x, location: v }))} multi /></td>
                <td><span>Guest Count:</span> <Cell ro={ro} bold value={data.guests} ph={ev.guest_count} onChange={v => setData(x => ({ ...x, guests: v }))} multi /></td>
              </tr>
              <tr>
                <td colSpan={2}><span>Contact:</span> <Cell ro={ro} value={ev.contact} onChange={v => setEvField('contact', v)} /></td>
                <td><span>Member Sponsor:</span> <Cell ro={ro} value={ev.sponsor} onChange={v => setEvField('sponsor', v)} multi /></td>
              </tr>
              <tr>
                <td colSpan={2}><span>Phone:</span> <Cell ro={ro} value={ev.phone} onChange={v => setEvField('phone', v)} /></td>
                <td><span>Email:</span> <Cell ro={ro} value={ev.email} onChange={v => setEvField('email', v)} /></td>
              </tr>
            </tbody>
          </table>

          <MenuTable ro={ro} head="FOOD MENU" timeCol blocks={data.blocks} onBlocks={blocks => setData(x => ({ ...x, blocks }))} />
          <MenuTable ro={ro} head="BEVERAGE MENU" blocks={[{ id: 'bev', lines: data.bev }]} onBlocks={b => setData(x => ({ ...x, bev: b[0].lines }))} />

          <table className="fbox">
            <thead><tr><th>SETUP NOTES</th></tr></thead>
            <tbody>
              <tr><td><Cell ro={ro} multi center bold value={data.setup} onChange={v => setData(x => ({ ...x, setup: v }))} /></td></tr>
              <tr><td className="mtr"><span>Menu to Read:</span> <Cell ro={ro} value={data.menuToRead} onChange={v => setData(x => ({ ...x, menuToRead: v }))} /></td></tr>
            </tbody>
          </table>

          <Charges data={data} />
        </article>
      </div>
      {editEv && <EventSheet event={ev} rooms={rooms} date={ev.start_date} onClose={() => setEditEv(false)}
        onSaved={e => { setEv(e); setEditEv(false); if (!daysOf(e).includes(day)) setDay(daysOf(e)[0]) }}
        onDeleted={() => go('/function-sheets')} />}
    </Frame>
  )
}

function Frame({ go, title, right, children }) {
  return (
    <div className="shell fsx">
      <header className="shellbar">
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
function Cell({ value, onChange, ro, multi, center, bold, italic, ph, className = '' }) {
  const ref = useRef(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (el && multi) { el.style.height = '0px'; el.style.height = el.scrollHeight + 'px' }
  })
  const cls = 'cell' + (center ? ' c' : '') + (bold ? ' b' : '') + (italic ? ' i' : '') + (className ? ' ' + className : '')
  if (ro) return <span className={cls + ' rov'}>{value || ph || ''}</span>
  const p = { ref, className: cls, value: value || '', placeholder: ph || '', onChange: e => onChange(e.target.value), spellCheck: true }
  return multi ? <textarea rows={1} {...p} /> : <input {...p} />
}

// TIME | FOOD MENU | PRICE | QTY | TOTAL, or the beverage version without a time column.
function MenuTable({ head, blocks, onBlocks, timeCol, ro }) {
  const [drag, setDrag] = useState(null) // { b, i }
  const setBlock = (bi, fn) => onBlocks(blocks.map((b, i) => (i === bi ? fn(b) : b)))
  const setLine = (bi, li, patch) => setBlock(bi, b => ({ ...b, lines: b.lines.map((l, i) => (i === li ? { ...l, ...patch } : l)) }))
  const addLine = (bi, at, kind) => setBlock(bi, b => { const ls = [...b.lines]; ls.splice(at, 0, newLine(kind)); return { ...b, lines: ls } })
  const delLine = (bi, li) => setBlock(bi, b => ({ ...b, lines: b.lines.filter((_, i) => i !== li) }))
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
      <colgroup>{timeCol && <col style={{ width: '13%' }} />}<col /><col style={{ width: '10%' }} /><col style={{ width: '8%' }} /><col style={{ width: '11%' }} /></colgroup>
      <thead><tr>{timeCol && <th>TIME</th>}<th>{head}</th><th>PRICE</th><th>QTY</th><th>TOTAL</th></tr></thead>
      {blocks.map((b, bi) => (
        <tbody key={b.id} className="fblock">
          {b.lines.map((l, li) => {
            const t = lineTotal(l)
            return (
              <tr key={l.id} className={'fline ' + l.kind + (drag && drag.b === bi && drag.i === li ? ' dragging' : '')}
                onDragOver={e => { if (drag) e.preventDefault() }} onDrop={() => drop(bi, li)}>
                {timeCol && li === 0 && (
                  <td className="ftime" rowSpan={b.lines.length + (ro ? 0 : 1)}>
                    <Cell ro={ro} multi value={b.time} onChange={v => setBlock(bi, x => ({ ...x, time: v }))} />
                    <Cell ro={ro} multi value={b.place} onChange={v => setBlock(bi, x => ({ ...x, place: v }))} />
                    {!ro && blocks.length > 1 && <button className="mini del" title="Remove time block" onClick={() => onBlocks(blocks.filter((_, i) => i !== bi))}>×</button>}
                  </td>
                )}
                <td className="fitem">
                  {!ro && (
                    <span className="ltools">
                      <span className="grip" draggable onDragStart={e => { e.dataTransfer.effectAllowed = 'move'; setDrag({ b: bi, i: li }) }} onDragEnd={() => setDrag(null)} title="Drag">⋮⋮</span>
                      <button className="mini" title={l.kind === 'head' ? 'Make it a dish' : 'Make it a heading'} onClick={() => setLine(bi, li, { kind: l.kind === 'head' ? 'item' : 'head' })}>{l.kind === 'head' ? 'H' : 'D'}</button>
                      <button className="mini" title="Add line below" onClick={() => addLine(bi, li + 1, 'item')}>+</button>
                      <button className="mini del" title="Remove line" onClick={() => delLine(bi, li)}>×</button>
                    </span>
                  )}
                  <Cell ro={ro} center bold multi value={l.name} onChange={v => setLine(bi, li, { name: v })} className={l.kind === 'head' ? 'u' : ''} />
                  {(l.kind === 'item' && (!ro || l.desc)) && <Cell ro={ro} center italic multi value={l.desc} onChange={v => setLine(bi, li, { desc: v })} className="desc" />}
                </td>
                <td className="fnum"><Cell ro={ro} value={l.price} onChange={v => setLine(bi, li, { price: v })} /></td>
                <td className="fnum"><Cell ro={ro} value={l.qty} onChange={v => setLine(bi, li, { qty: v })} /></td>
                <td className="fnum tot">{t != null ? money(t) : ''}</td>
              </tr>
            )
          })}
          {!ro && (
            <tr className="faddrow"><td colSpan={cols - (timeCol ? 1 : 0)}>
              <button className="addln" onClick={() => addLine(bi, b.lines.length, 'item')}>+ Dish</button>
              <button className="addln" onClick={() => addLine(bi, b.lines.length, 'head')}>+ Heading</button>
              {timeCol && bi === blocks.length - 1 && <button className="addln" onClick={() => onBlocks([...blocks, newBlock()])}>+ Time block</button>}
            </td></tr>
          )}
          {!b.lines.length && !ro && timeCol && <tr><td className="ftime"><Cell value={b.time} onChange={v => setBlock(bi, x => ({ ...x, time: v }))} /></td><td colSpan={4} /></tr>}
        </tbody>
      ))}
    </table>
  )
}

function Charges({ data }) {
  const c = useMemo(() => charges(data), [data])
  const row = (label, r) => (
    <tr><td>{label}</td><td>{r.base ? money(r.base) : ''}</td><td>{r.base ? money(r.house) : ''}</td><td>{r.base ? money(r.sub) : ''}</td>
      <td>{(r.taxRate * 100).toFixed(2)}%</td><td>{r.base && r.tax ? money(r.tax) : ''}</td><td>{r.base ? money(r.total) : ''}</td></tr>
  )
  return (
    <table className="fcharges">
      <thead><tr><th colSpan={2}>Charges</th><th>House/Service (20%)</th><th>Subtotal</th><th>Tax Rate</th><th>Tax</th><th>Total</th></tr></thead>
      <tbody>
        {row('Food', c.food)}
        {row('Beverage', c.bev)}
        <tr className="grand"><td>Grand Total</td><td /><td /><td /><td /><td /><td>{c.grand ? money(c.grand) : ''}</td></tr>
      </tbody>
    </table>
  )
}
