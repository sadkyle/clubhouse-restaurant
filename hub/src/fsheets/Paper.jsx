import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { searchMembers, memberName, memberPhone } from '../lib/club.js'
import { Sheet, useLocal } from '../ui.jsx'
import { newLine, newBlock, lineRange, charges, showRange, uid, num, FONTS } from './model.js'
import { activeLayout, sheetLayout, gridColumns, pageSize, px, SPACING, FIELDS } from './layout.js'

export const ordinalDate = d => {
  const dt = new Date(d + 'T12:00:00')
  const n = dt.getDate(), s = n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th'
  return `${dt.toLocaleDateString('en-US', { weekday: 'long' })}, ${dt.toLocaleDateString('en-US', { month: 'long' })} ${n}${s}, ${dt.getFullYear()}`
}

// Where each field's value lives: on the event (head) or on the day's sheet (data).
const onData = k => ({ get: c => c.data[k], set: (c, v) => c.setData(x => ({ ...x, [k]: v })) })
const onHead = k => ({ get: c => c.head[k], set: (c, v) => c.onHead(k, v) })
export const FIELD_IO = {
  title: { ...onHead('title'), multi: true },
  date: { get: c => (c.day ? ordinalDate(c.day) : '') },
  timing: { ...onData('timing'), multi: true },
  location: { ...onData('location'), multi: true, ph: c => c.roomNames },
  guests: { ...onData('guests'), multi: true, ph: c => c.head.guest_count },
  contact: { ...onHead('contact'), multi: true },
  sponsor: { ...onHead('sponsor'), multi: true },
  phone: { ...onHead('phone'), multi: true },
  email: { ...onHead('email'), multi: true },
  host: { ...onHead('host'), multi: true },
  setup: { ...onData('setup'), multi: true },
  menuToRead: { ...onData('menuToRead'), multi: true },
  notes: { ...onHead('notes'), multi: true },
}
// The printed value of a cell (Word export and read-only views).
export function cellValue(cl, ctx) {
  if (cl.kind === 'text') return cl.text || ''
  if (cl.kind === 'fill') return ctx.data.fill?.[cl.id] || ''
  const io = FIELD_IO[cl.field]
  if (!io) return ''
  return io.get(ctx) || (io.ph ? io.ph(ctx) || '' : '')
}

// Paper style from the template: page size and margins, font, size, spacing, header shade.
export function paperStyle(layout) {
  const p = pageSize(layout), m = layout.page.margins, sp = SPACING[layout.spacing] || SPACING.normal
  return {
    '--pf': FONTS[layout.font] || FONTS.Garamond, '--fs': px(layout.size) + 'px', '--fs2': px(layout.size - 2) + 'px', '--fs3': px(layout.size - 3) + 'px',
    '--lh': sp.lh, '--pad': sp.pad + 'px', '--shade': layout.shade || '#B3B3B3',
    width: p.w + 'in', minHeight: p.h + 'in', padding: `${m.t}in ${m.r}in ${m.b}in ${m.l}in`,
  }
}
export function PrintPage({ layout }) {
  const p = pageSize(layout), m = layout.page.margins
  return <style>{`@media print { @page { size: ${p.w}in ${p.h}in; margin: ${m.t}in ${m.r}in ${m.b}in ${m.l}in; } }`}</style>
}

// Sheet zoom, bottom right: screen only, remembered on this device. Tapping the percent goes back to 80%.
const ZOOM_DEFAULT = 0.8
export function ZoomControl() {
  const [z, setZ] = useLocal('fs.zoom', ZOOM_DEFAULT)
  const at = Math.min(2, Math.max(0.5, Number(z) || ZOOM_DEFAULT))
  useEffect(() => { document.documentElement.style.setProperty('--sz', String(at)) }, [at])
  const step = d => setZ(Math.round(Math.min(2, Math.max(0.5, at + d)) * 10) / 10)
  return (
    <div className="fzoom" role="group" aria-label="Zoom">
      <button type="button" aria-label="Zoom out" disabled={at <= 0.5} onClick={() => step(-0.1)}>−</button>
      <button type="button" className="pct" aria-label="Reset zoom" onClick={() => setZ(ZOOM_DEFAULT)}>{Math.round(at * 100)}%</button>
      <button type="button" aria-label="Zoom in" disabled={at >= 2} onClick={() => step(0.1)}>+</button>
    </div>
  )
}

// Member Sponsor: type to search the member list; picking a member asks whether to fill in their email and phone.
function SponsorCell({ value, onPick, onText, style }) {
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
      <Cell multi value={shown} aria-label="Member sponsor" spellCheck={false} style={style}
        onFocus={() => setQ(value || '')} onChange={v => { setQ(v); onText(v) }}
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

// The sheet, laid out by the template. onHeadMany (sheet editor only) turns Member Sponsor into a member search;
// onDate lets a single-day event change its date. design: the template designer's selection, drag and resize hooks.
export function Paper({ ro, timesOnly, st, day, data, head, onHead, onHeadMany, onDate, roomNames = '', setData, onOpenCharge, onAddCharge, invoice, onRow, layout: given, design, flagBlank }) {
  const base = useMemo(() => given || activeLayout(st), [given, st])
  const layout = useMemo(() => sheetLayout(base, data), [base, data])
  const ctx = { ro: ro || !!design, head, data, day, roomNames, onHead, onHeadMany, onDate, setData, flag: !!flagBlank && !design }
  return (
    <article className={'paper' + (ctx.ro ? ' ro' : '') + (invoice ? ' inv' : '') + (design ? ' design' : '')} style={paperStyle(layout)}>
      <PrintPage layout={layout} />
      {design && <PageBreaks layout={layout} />}
      {invoice && <h1 className="invtitle">INVOICE</h1>}
      {data.kind === 'stay' ? <StayHead ro={ro} head={head} data={data} onHead={onHead} setData={setData} /> : layout.sections.map(sec => {
        const sel = design && design.sel?.sec === sec.id && !design.sel.cell
        const wrap = body => (
          <div key={sec.id} className={'fsec' + (sel ? ' dsel' : '')} data-sec={sec.id}
            onClick={design ? e => { if (!e.target.closest('[data-cell], .rz')) design.select({ sec: sec.id }) } : undefined}>
            {body}
            {design?.guide?.sec === sec.id && <i className="dguide" style={{ left: design.guide.x + '%' }} />}
          </div>
        )
        if (sec.type === 'grid') return wrap(<Grid sec={sec} ctx={ctx} design={design} />)
        if (sec.type === 'menu') {
          const food = sec.which === 'food'
          return wrap(<MenuTable ro={ctx.ro} timesOnly={timesOnly} st={st} cols={sec.cols} which={sec.which} onRow={onRow} design={design} secId={sec.id}
            blocks={food ? data.blocks : [{ id: 'bev', lines: data.bev }]}
            onBlocks={food ? fn => setData(x => ({ ...x, blocks: fn(x.blocks) })) : fn => setData(x => ({ ...x, bev: fn([{ id: 'bev', lines: x.bev }])[0].lines }))} />)
        }
        if (sec.type === 'charges') return wrap(<Charges ro={ctx.ro} st={st} sec={sec} data={data} onCharges={cs => setData(x => ({ ...x, charges: cs }))} onOpen={onOpenCharge} onAdd={onAddCharge} />)
        return null
      })}
      {data.kind === 'stay' && <Charges ro={ro} st={st} sec={layout.sections.find(s => s.type === 'charges')} data={data} onCharges={cs => setData(x => ({ ...x, charges: cs }))} onOpen={onOpenCharge} onAdd={onAddCharge} />}
    </article>
  )
}

// Guest room stay invoice: guest, dates, sponsor (its own fixed header).
function StayHead({ ro, head, data, onHead, setData }) {
  return (
    <table className="fgrid">
      <tbody>
        <tr>
          <td><div className="fcell il"><span className="flab">Guest:</span><span className="fval"><Cell ro={ro} bold value={head.title} onChange={v => onHead('title', v)} /></span></div></td>
          <td><div className="fcell il"><span className="flab">Stay:</span><span className="fval"><Cell ro={ro} value={data.timing} onChange={v => setData(x => ({ ...x, timing: v }))} /></span></div></td>
        </tr>
        <tr>
          <td><div className="fcell il"><span className="flab">Member Sponsor:</span><span className="fval"><Cell ro={ro} value={head.sponsor} onChange={v => onHead('sponsor', v)} /></span></div></td>
          <td><div className="fcell il"><span className="flab">Email:</span><span className="fval"><Cell ro={ro} value={head.email} onChange={v => onHead('email', v)} /></span></div></td>
        </tr>
      </tbody>
    </table>
  )
}

// Dashed lines where each printed page ends (designer only).
function PageBreaks({ layout }) {
  const p = pageSize(layout), m = layout.page.margins, step = p.h - m.t - m.b
  if (step <= 0) return null
  return [1, 2, 3, 4].map(n => <i key={n} className="pbreak" style={{ top: `${m.t + n * step}in` }}><span>Page {n + 1}</span></i>)
}

// Header-style boxes: rows of cells on one shared set of columns.
function Grid({ sec, ctx, design }) {
  const { edges, spans } = gridColumns(sec.rows)
  const n = edges.length - 1
  return (
    <table className="fgrid">
      <colgroup>{edges.slice(1).map((e, i) => <col key={i} style={{ width: (e - edges[i]) + '%' }} />)}</colgroup>
      {sec.title && <thead><tr><th colSpan={n}>{sec.title}</th></tr></thead>}
      <tbody>
        {sec.rows.map((r, ri) => (
          <tr key={r.id}>
            {r.cells.map((cl, ci) => {
              const sel = design?.sel?.cell === cl.id
              const drop = design?.drop?.cell === cl.id ? ' drop-' + design.drop.side : ''
              return (
                <td key={cl.id} colSpan={spans[ri][ci][1]} data-cell={design ? cl.id : undefined} className={design ? 'dcell' + (sel ? ' dsel' : '') + drop : undefined}
                  onPointerDown={design ? e => design.cellDown(e, sec.id, cl.id) : undefined}>
                  <GridCell cl={cl} ctx={ctx} design={design} />
                  {design && ci < r.cells.length - 1 && <span className="rz" onPointerDown={e => design.edgeDown(e, sec.id, ri, ci)} aria-label="Resize" />}
                </td>
              )
            })}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function GridCell({ cl, ctx, design }) {
  const vs = { textAlign: cl.align || 'left', fontWeight: cl.bold ? 700 : undefined, fontSize: cl.size ? px(cl.size) + 'px' : undefined }
  if (cl.kind === 'text') return <div className="ftext" style={vs}>{cl.text || (design ? <span className="dph">Text</span> : '')}</div>
  const label = cl.labelAt !== 'none' && cl.label ? <span className="flab" style={cl.size ? { fontSize: px(cl.size) + 'px' } : undefined}>{cl.label}</span> : null
  let value
  if (design) {
    const v = cellValue(cl, ctx)
    value = v ? <span className="cell rov" style={vs}>{v}</span> : <span className="cell rov dph" style={vs}>{cl.kind === 'fill' ? 'Fill-in' : FIELDS[cl.field] || 'Field'}</span>
  } else if (cl.kind === 'fill') {
    value = <Cell ro={ctx.ro} multi value={ctx.data.fill?.[cl.id]} style={vs} aria-label={cl.label || 'Fill-in'} onChange={v => ctx.setData(x => ({ ...x, fill: { ...(x.fill || {}), [cl.id]: v } }))} />
  } else if (cl.field === 'date') {
    value = !ctx.ro && ctx.onDate ? <input className="cell datecell" type="date" aria-label="Date" value={ctx.day} style={vs} onChange={e => ctx.onDate(e.target.value)} /> : <span className="cell rov" style={vs}>{ctx.day ? ordinalDate(ctx.day) : ''}</span>
  } else if (cl.field === 'sponsor' && !ctx.ro && ctx.onHeadMany) {
    const pick = (m, fill) => ctx.onHeadMany({ sponsor: memberName(m), member_id: m.id, ...(fill ? { email: m.email || '', phone: memberPhone(m) } : {}) })
    value = <SponsorCell value={ctx.head.sponsor} style={vs} onPick={pick} onText={v => ctx.onHeadMany({ sponsor: v, member_id: null })} />
  } else {
    const io = FIELD_IO[cl.field]
    value = io ? <Cell ro={ctx.ro} multi={io.multi} value={io.get(ctx)} ph={io.ph ? io.ph(ctx) : ''} style={vs} aria-label={FIELDS[cl.field]} onChange={v => io.set && io.set(ctx, v)} /> : null
  }
  const blank = ctx.flag && cl.kind === 'field' && MUST.includes(cl.field) && !String(cellValue(cl, ctx) || '').trim()
  return <div className={'fcell ' + (cl.labelAt === 'above' ? 'ab' : 'il') + (blank ? ' blank' : '')}>{label}<span className="fval">{value}</span></div>
}
// Header fields the review screen flags when they're empty.
const MUST = ['title', 'date', 'timing', 'location', 'guests', 'contact', 'phone', 'email']

// Click-to-edit text. Looks like the printed sheet until focused.
export function Cell({ value, onChange, ro, multi, center, bold, italic, ph, list, className = '', style, ...more }) {
  const ref = useRef(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (el && multi) { el.style.height = '0px'; el.style.height = el.scrollHeight + 'px' }
  })
  const cls = 'cell' + (center ? ' c' : '') + (bold ? ' b' : '') + (italic ? ' i' : '') + (className ? ' ' + className : '')
  if (ro) return <span className={cls + ' rov'} style={style}>{value || ph || ''}</span>
  const p = { ref, className: cls, style, value: value || '', placeholder: ph || '', onChange: e => onChange(e.target.value), spellCheck: true, ...more }
  return multi ? <textarea rows={1} {...p} /> : <input {...p} list={list} />
}

// TIME | FOOD MENU | PRICE | QTY | TOTAL, or the beverage version without a time column.
// One line shows when the table is empty. Enter on a dish goes to its description; Enter on the description starts the next dish.
// Shift+Enter is a line break inside a box. Backspace on an empty line removes it. Tab on the last box of the last line adds a line.
// A time on any row starts a new time block there (stored as blocks); clearing it joins the row to the block above.
// While editing, a thin column between the time and the menu holds each line's drag handle and remove button; print drops it.
// Drag to reorder: the grabbed row lifts and follows the pointer, the others slide aside to show where it lands,
// and on release it settles into place. Rows taking part carry data-drag; onMove(from, to) gets indexes among them.
export function startRowDrag(e, from, onMove) {
  if (e.button !== 0) return
  const body = e.currentTarget.closest('tbody')
  const rows = [...body.querySelectorAll(':scope > tr[data-drag]')]
  if (rows.length < 2 || !rows[from]) return
  const rects = rows.map(r => r.getBoundingClientRect())
  const me = rows[from], h = rects[from].height, y0 = e.clientY
  const k = h / (me.offsetHeight || h) || 1 // sheet zoom: pointer and rects are on screen, transforms are inside the zoom
  const ty = px => `translateY(${px / k}px)`
  let moved = false, to = from
  const minD = rects[0].top - rects[from].top, maxD = rects[rows.length - 1].bottom - rects[from].bottom
  const move = ev => {
    const dy = ev.clientY - y0
    if (!moved && Math.abs(dy) < 4) return
    if (!moved) { moved = true; body.classList.add('rowdrag'); me.classList.add('lifted'); document.body.classList.add('nosel') }
    ev.preventDefault()
    const d = Math.max(minD, Math.min(maxD, dy))
    me.style.transform = ty(d)
    const mid = rects[from].top + h / 2 + d
    to = rows.reduce((n, r, j) => (j !== from && rects[j].top + rects[j].height / 2 <= mid ? n + 1 : n), 0)
    rows.forEach((r, j) => {
      if (j === from) return
      const shift = j > from && j <= to ? -h : j < from && j >= to ? h : 0
      r.style.transform = shift ? ty(shift) : ''
    })
  }
  const up = () => {
    window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up)
    if (!moved) return
    const end = to > from ? rects[to].bottom - rects[from].bottom : to < from ? rects[to].top - rects[from].top : 0
    me.classList.add('settle'); me.style.transform = ty(end)
    setTimeout(() => {
      rows.forEach(r => { r.style.transform = ''; r.classList.remove('lifted', 'settle') })
      body.classList.remove('rowdrag'); document.body.classList.remove('nosel')
      if (to !== from) flushSync(() => onMove(from, to))
    }, 170)
  }
  window.addEventListener('pointermove', move); window.addEventListener('pointerup', up)
}

let wantFocus = null
const takeFocus = () => {
  if (!wantFocus) return
  const r = document.querySelector(`[data-row="${wantFocus.id}"]`)
  const el = r && (r.querySelector(`[data-f="${wantFocus.f}"]`) || r.querySelector('[data-f="name"]'))
  if (!el) return
  wantFocus = null
  el.focus(); if (el.setSelectionRange) { const n = el.value.length; el.setSelectionRange(n, n) }
}
export const focusRow = (id, f = 'name') => { wantFocus = { id, f }; takeFocus(); if (wantFocus) setTimeout(takeFocus, 0) }
export const lineOf = (d, c) => c && (c.which === 'bev' ? d.bev : d.blocks.flatMap(b => b.lines)).find(l => l.id === c.id)
const emptyLine = l => !l.name && !l.desc && !l.price && !l.hi && !l.qty
// 30 -> 30.00, 1500 -> 1,500.00; anything that isn't a plain number stays as typed.
export const fmtPrice = v => (/^\s*\$?\s*(\d{1,3}(,\d{3})+|\d+)?(\.\d+)?\s*$/.test(v || '') && /\d/.test(v) ? num(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : v)

function MenuTable({ blocks, onBlocks, cols, ro, timesOnly, st, which, onRow, design, secId }) {
  const ph = useRef(uid()) // the one line shown on an empty table
  if (blocks.some(b => b.lines.some(l => l.id === ph.current))) ph.current = uid()
  const clone = bs => bs.map(b => ({ ...b, lines: [...b.lines] }))
  const tidy = bs => { const k = bs.filter(b => b.lines.length); return k.length ? k : [{ ...bs[0], time: '', place: '', lines: [] }] }
  const at = (bs, id) => { for (let bi = 0; bi < bs.length; bi++) { const li = bs[bi].lines.findIndex(l => l.id === id); if (li >= 0) return { bi, li } } return null }
  // Every change works on the newest blocks and finds its row by id, so quick typing never drops a key.
  const edit = fn => onBlocks(bs => fn(clone(bs)))

  const rows = []
  blocks.forEach((b, bi) => b.lines.forEach((l, li) => rows.push({ l, bi, li, first: li === 0 })))
  const empty = !rows.length
  if (empty && !ro) rows.push({ l: newLine('item', { id: ph.current }), bi: 0, li: 0, first: true, ph: true })

  const setLine = (r, patch) => edit(bs => {
    const p = at(bs, r.l.id)
    if (p) bs[p.bi].lines[p.li] = { ...bs[p.bi].lines[p.li], ...patch }
    else bs[bs.length - 1].lines.push({ ...r.l, ...patch })
    return bs
  })
  const setTime = (r, v) => edit(bs => {
    const p = at(bs, r.l.id)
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
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      if (f === 'time') focusRow(r.l.id, 'name')
      else if (f === 'name' && r.l.kind === 'item') focusRow(r.l.id, 'desc')
      else addBelow(r)
    } else if (e.key === 'Backspace' && !e.target.value && (f === 'name' || f === 'desc')) {
      if (emptyLine(r.l) && !(r.first && (blocks[r.bi]?.time || blocks[r.bi]?.place))) { e.preventDefault(); del(r, true) }
      else if (f === 'desc') { e.preventDefault(); focusRow(r.l.id, 'name') }
    } else if (e.key === 'Tab' && !e.shiftKey && f === 'qty' && rows[rows.length - 1] === r) { e.preventDefault(); addBelow(r) }
  }
  // A moved line joins the time block of the line above where it lands (the top slot is the first block),
  // so time labels stay with their lines.
  const reorder = (from, to) => edit(bs => {
    const flat = bs.flatMap((b, bi) => b.lines.map(l => ({ l, bi })))
    const [m] = flat.splice(from, 1)
    flat.splice(to, 0, { l: m.l, bi: to > 0 ? flat[to - 1].bi : flat[0]?.bi ?? m.bi })
    bs.forEach(b => { b.lines = [] })
    flat.forEach(x => bs[x.bi].lines.push(x.l))
    return tidy(bs)
  })
  useLayoutEffect(takeFocus)
  const report = e => { const el = e.target.closest('[data-row]'); if (el && onRow) onRow({ which, id: el.dataset.row }) }
  const grip = !ro // the editing column

  return (
    <table className={'fmenu' + (ro ? '' : ' ed')} onFocus={report}>
      <colgroup>{cols.map(c => (c.key === 'menu' && grip ? [<col key="g" className="gcol" />, <col key="m" style={{ width: c.w + '%' }} />] : <col key={c.key} style={{ width: c.w + '%' }} />))}</colgroup>
      <thead>
        <tr>{cols.map((c, ci) => (
          <th key={c.key} colSpan={c.key === 'menu' && grip ? 2 : 1} className={design ? 'dth' : undefined}>
            {c.label}
            {design && ci < cols.length - 1 && <span className="rz" onPointerDown={e => design.edgeDown(e, secId, null, ci)} aria-label="Resize" />}
          </th>
        ))}</tr>
      </thead>
      <tbody>
        {empty && ro && <tr className="fline">{cols.map(c => <td key={c.key}>&nbsp;</td>)}</tr>}
        {rows.map(r => {
          const { l } = r
          const b = blocks[r.bi]
          const lr = lineRange(l)
          const isHead = l.kind === 'head'
          return (
            <tr key={l.id} data-row={l.id} data-drag={r.ph ? undefined : ''} className={'fline ' + l.kind + (r.first ? ' bstart' : '') + (r.ph ? ' ph' : '') + (emptyLine(l) && !r.ph ? ' blank' : '')}>
              {cols.map(c => {
                if (c.key === 'time') return (
                  <td key="time" className="ftime">
                    <Cell ro={ro && !timesOnly} multi value={r.first ? b.time : ''} data-f="time" tabIndex={isHead || timesOnly ? 0 : -1} aria-label="Time" onChange={v => setTime(r, v)} onKeyDown={timesOnly ? undefined : keys(r, 'time')} />
                    {r.first && (b.time || b.place) && <Cell ro={ro && !timesOnly} list="fsplaces" value={b.place} tabIndex={-1} aria-label="Place" onChange={v => edit(bs => { const p = at(bs, r.l.id); if (p) bs[p.bi] = { ...bs[p.bi], place: v }; return bs })} className="i" />}
                  </td>
                )
                if (c.key === 'menu') return [
                  grip && (
                    <td key="g" className="fgrip">
                      {!r.ph && <span className="ltools">
                        <span className="grip" onPointerDown={e => { e.preventDefault(); startRowDrag(e, rows.filter(x => !x.ph).indexOf(r), reorder) }} aria-label="Drag">⋮⋮</span>
                        <button className="mini del" tabIndex={-1} aria-label="Remove line" onClick={() => del(r)}>×</button>
                      </span>}
                    </td>
                  ),
                  <td key="m" className="fitem">
                    <span className="lab" data-lab={!ro && l.kind === 'item' ? 'Item' : undefined}>
                      <Cell ro={ro} center bold={l.kind !== 'sub'} italic={l.kind === 'sub'} multi value={l.name} data-f="name" aria-label={isHead ? 'Heading' : 'Item'} onChange={v => setLine(r, { name: v })} onKeyDown={keys(r, 'name')} />
                    </span>
                    {(l.kind === 'item' && (!ro || l.desc)) && (
                      <span className="lab" data-lab={ro ? undefined : 'Description'}>
                        <Cell ro={ro} center italic multi value={l.desc} data-f="desc" aria-label="Description" onChange={v => setLine(r, { desc: v })} onKeyDown={keys(r, 'desc')} className="desc" />
                      </span>
                    )}
                  </td>,
                ]
                if (c.key === 'price') return (
                  <td key="price" className="fnum">
                    <Cell ro={ro} value={l.price} data-f="price" aria-label="Price" onChange={v => setLine(r, { price: v })} onBlur={e => { const f = fmtPrice(e.target.value); if (f !== e.target.value) setLine(r, { price: f }) }} onKeyDown={keys(r, 'price')} />
                    {num(l.hi) != null && <span className="hito">to<Cell ro={ro} value={l.hi} data-f="hi" onChange={v => setLine(r, { hi: v })} onBlur={e => { const f = fmtPrice(e.target.value); if (f !== e.target.value) setLine(r, { hi: f }) }} onKeyDown={keys(r, 'hi')} /></span>}
                  </td>
                )
                if (c.key === 'qty') return <td key="qty" className="fnum"><Cell ro={ro} value={l.qty} data-f="qty" aria-label="Quantity" onChange={v => setLine(r, { qty: v })} onKeyDown={keys(r, 'qty')} /></td>
                return <td key="total" className={'fnum tot' + (lr && lr[1] > lr[0] ? ' est' : '')}>{lr ? showRange(lr[0], lr[1], st.estimate) : ''}</td>
              })}
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

export const CHARGE_W = [15, 13, 17, 14, 13, 13, 15]
// Clean charges table. Double-click a row for its options; rows drag into any order.
function Charges({ data, st, sec, ro, onCharges, onOpen, onAdd }) {
  const c = useMemo(() => charges(data, st), [data, st])
  const m = st.estimate
  const cell = (r, k) => (r.lo[k] || r.hi[k] ? showRange(r.lo[k], r.hi[k], m) : '')
  const reorder = (from, to) => {
    const next = [...data.charges]
    const [moved] = next.splice(from, 1)
    next.splice(to, 0, moved)
    onCharges(next)
  }
  return (
    <>
      <table className="fcharges">
        <colgroup>{CHARGE_W.map((w, i) => <col key={i} style={{ width: w + '%' }} />)}</colgroup>
        <thead><tr><th colSpan={2}>{sec?.title ?? 'Charges'}</th><th>House/Service ({Math.round(st.house * 100)}%)</th><th>Subtotal</th><th>Tax Rate</th><th>Tax</th><th>Total</th></tr></thead>
        <tbody>
          {c.rows.map((r, i) => (
            <tr key={r.id} className={'crow' + (ro ? '' : ' ed')} data-drag={ro ? undefined : ''}
              onPointerDown={ro ? undefined : e => startRowDrag(e, i, reorder)}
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
          <tr className="grand"><td>{sec?.grand ?? 'Grand Total'}</td><td /><td /><td /><td>{data.exempt ? 'Exempt' : ''}</td><td /><td>{c.grand[1] ? showRange(c.grand[0], c.grand[1], m) : ''}</td></tr>
        </tbody>
      </table>
      {c.ranged && <p className="estimate">Estimate</p>}
      {!ro && <button className="addln addcharge" onClick={onAdd || (() => onOpen({ id: uid(), label: '', src: 'fixed', amount: '', house: false, tax: 0, isNew: true }))}>+ Additional charges</button>}
    </>
  )
}
