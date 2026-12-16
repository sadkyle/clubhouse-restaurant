import { useEffect, useMemo, useRef, useState } from 'react'
import { saveSettings, sheetsInRange, diningRooms } from '../lib/club.js'
import { Sheet, Switch, ExitApp, Toast } from '../ui.jsx'
import { useUnsaved, registerResolver, dropLeft } from '../lib/unsaved.js'
import { today, addDays, fmtDate } from '../lib/time.js'
import { normalize, blankSheet, uid, FONTS } from './model.js'
import { useFsSettings, setFsSettings } from './settings.js'
import { Paper, ZoomControl } from './Paper.jsx'
import {
  defaultLayout, normalizeLayout, PAGES, SPACING, FIELDS, findCell, editCell, editSection, removeCell, moveCell, addBeside,
  setEdge, moveSection, newRow, newBox, snapEdge, sectionEdges, copyLayout,
} from './layout.js'

registerResolver('fs-layout', {
  save: async e => { await saveSettings(e.data); setFsSettings(e.data) },
  discard: async e => { if (e.before) { await saveSettings(e.before); setFsSettings(e.before) } },
})

const strip = st => { const { loaded, ...rest } = st; return rest } // eslint-disable-line no-unused-vars
const SIZES = [8, 9, 10, 11, 12, 13, 14, 15, 16, 18, 20, 22, 24, 28]

// Sheet template designer: the sheet as it prints, with a real event in it. Click a box to change it,
// drag a box to move it, drag an edge to resize. Changes save as you go and every sheet follows the template in use.
export function Designer({ go }) {
  const st = useFsSettings()
  const [tpls, setTpls] = useState(null)
  const [cur, setCur] = useState(null)
  const [inUse, setInUse] = useState(null)
  const [sel, setSel] = useState(null) // { sec, cell? }
  const [drop, setDrop] = useState(null)
  const [guide, setGuide] = useState(null)
  const [dragSec, setDragSec] = useState(null)
  const [modal, setModal] = useState(null) // 'page' | 'style' | 'more' | 'saveas' | 'copy' | 'rename' | 'reset' | 'remove'
  const [state, setState] = useState('')
  const [toast, setToast] = useState(null) // { msg, kind }
  const [, setTick] = useState(0)
  const [previews, setPreviews] = useState([])
  const [pv, setPv] = useState('')
  const [rooms, setRooms] = useState([])
  const hist = useRef({ past: [], future: [], at: 0, sig: '' })
  const pending = useRef(null)
  const timer = useRef(null)
  const savedCopy = useRef(null)
  const live = useRef({})

  // Templates once settings load: the saved ones, or the built-in default as "Standard".
  useEffect(() => {
    if (!st.loaded || tpls) return
    const list = st.templates?.length ? st.templates : [{ id: uid(), name: 'Standard', layout: defaultLayout(st.font || 'Garamond') }]
    const use = list.some(t => t.id === st.template) ? st.template : list[0].id
    setTpls(list); setCur(use); setInUse(use)
    savedCopy.current = strip(st)
  }, [st, tpls])
  useEffect(() => { diningRooms().then(setRooms).catch(() => {}) }, [])
  // Preview: a real sheet, the next one coming up first.
  useEffect(() => {
    const t = today()
    sheetsInRange(addDays(t, -120), addDays(t, 240)).then(({ events, sheets }) => {
      const list = []
      for (const ev of events) for (const [day, data] of Object.entries(sheets[ev.id] || {})) list.push({ key: `${ev.id}:${day}`, ev, day, data })
      list.sort((a, b) => ((a.day >= t) !== (b.day >= t) ? (a.day >= t ? -1 : 1) : a.day >= t ? a.day.localeCompare(b.day) : b.day.localeCompare(a.day)))
      setPreviews(list); setPv(k => k || list[0]?.key || '')
    }).catch(() => {})
  }, [])

  const push = async () => {
    const data = pending.current
    if (!data) return
    clearTimeout(timer.current); pending.current = null
    try { await saveSettings(data); setFsSettings(data); savedCopy.current = data; setState('Saved'); dropLeft(['fs-layout']) } catch (e) { setState(e.message); throw e }
  }
  useEffect(() => () => { clearTimeout(timer.current); push().catch(() => {}) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useUnsaved('fs-layout', {
    autosave: true,
    dirty: () => !!pending.current,
    save: push,
    stash: () => pending.current && { id: 'fs-layout', kind: 'fs-layout', label: 'Sheet template', data: pending.current, before: savedCopy.current },
  })
  // Save as you go.
  const store = (list, use) => {
    setTpls(list); setInUse(use)
    pending.current = { ...strip(st), templates: list, template: use }
    setState('Saving…')
    clearTimeout(timer.current)
    timer.current = setTimeout(() => { push().catch(() => {}) }, 700)
  }

  // Save now: writes everything (pending or not) and says so.
  const saveNow = async () => {
    const { tpls: list, inUse: use } = live.current
    if (!list) return
    pending.current = { ...strip(st), templates: list, template: use }
    try { await push(); setToast({ msg: 'Saved' }) } catch (e) { setToast({ msg: e.message || 'Could not save.', kind: 'err' }) }
  }
  const tpl = tpls?.find(t => t.id === cur)
  const layout = useMemo(() => (tpl ? normalizeLayout(tpl.layout, st.font) : null), [tpl, st.font])
  live.current = { layout, tpls, cur, inUse }

  // Every edit is one undo step; typing in one spot within a second is one step.
  const change = (next, sig = '') => {
    const { layout: now, tpls: list, cur: id, inUse: use } = live.current
    const h = hist.current, t = Date.now()
    if (!(sig && h.sig === sig && t - h.at < 1000)) { h.past.push(now); if (h.past.length > 200) h.past.shift(); h.future = [] }
    h.at = t; h.sig = sig
    store(list.map(x => (x.id === id ? { ...x, layout: next } : x)), use)
    setTick(n => n + 1)
  }
  const restore = (from, to) => {
    const h = hist.current, s = h[from].pop()
    if (!s) return
    h[to].push(live.current.layout); h.sig = ''
    store(live.current.tpls.map(x => (x.id === live.current.cur ? { ...x, layout: s } : x)), live.current.inUse)
    if (sel?.cell && !findCell(s, sel.cell)) setSel(null)
    setTick(n => n + 1)
  }
  const undo = () => restore('past', 'future')
  const redo = () => restore('future', 'past')
  const keyRef = useRef(null)
  keyRef.current = e => {
    if (document.querySelector('.scrim')) return
    const typing = e.target.closest('input, textarea, select, [contenteditable]')
    if ((e.ctrlKey || e.metaKey) && !typing) {
      const k = e.key.toLowerCase()
      if (k === 's') { e.preventDefault(); saveNow() } else if (k === 'z' && !e.shiftKey) { e.preventDefault(); undo() } else if ((k === 'z' && e.shiftKey) || k === 'y') { e.preventDefault(); redo() }
    } else if ((e.key === 'Delete' || e.key === 'Backspace') && !typing && sel?.cell) { e.preventDefault(); change(removeCell(layout, sel.cell)); setSel(null) }
    else if (e.key === 'Escape' && !typing) setSel(null)
  }
  useEffect(() => { const k = e => keyRef.current(e); window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k) }, [])
  const pickTemplate = id => { setCur(id); setSel(null); hist.current = { past: [], future: [], at: 0, sig: '' } }

  if (!tpls || !layout) return <div className="shell fsx" />

  // Drag a box: past a few pixels it moves; dropping on another box puts it beside, above or below that box.
  const cellDown = (e, secId, cellId) => {
    if (e.button !== 0 || e.target.closest('.rz')) return
    e.preventDefault()
    const x0 = e.clientX, y0 = e.clientY
    let moving = false, target = null
    const move = ev => {
      if (!moving && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 5) return
      moving = true
      const el = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('[data-cell]')
      if (!el || el.dataset.cell === cellId) { target = null; setDrop(null); return }
      const r = el.getBoundingClientRect(), fx = (ev.clientX - r.left) / r.width, fy = (ev.clientY - r.top) / r.height
      const side = fy < 0.25 ? 'above' : fy > 0.75 ? 'below' : fx < 0.5 ? 'left' : 'right'
      target = { cell: el.dataset.cell, side }
      setDrop(target)
    }
    const up = () => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up)
      setDrop(null)
      if (moving && target) change(moveCell(live.current.layout, cellId, target.cell, target.side))
      setSel({ sec: findCell(live.current.layout, cellId)?.sec.id || secId, cell: cellId })
    }
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up)
  }
  // Drag the edge between two boxes (or two menu columns). Snap lines up with other rows, then the grid.
  const edgeDown = (e, secId, ri, ci) => {
    e.preventDefault(); e.stopPropagation()
    const tb = e.target.closest('table').getBoundingClientRect()
    const sig = 'edge:' + Date.now()
    setDragSec(secId)
    const move = ev => {
      const L = live.current.layout, sec = L.sections.find(s => s.id === secId)
      const raw = (ev.clientX - tb.left) / tb.width * 100
      const { v, guide: g } = snapEdge(raw, sectionEdges(sec, ri), L.snap)
      setGuide(g != null ? { sec: secId, x: g } : null)
      change(setEdge(L, secId, ri, ci, v), sig)
    }
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); setGuide(null); setDragSec(null) }
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up)
  }

  const p = previews.find(x => x.key === pv)
  const pdata = p ? normalize(p.data, st) : blankSheet(st)
  const roomNames = p ? (p.ev.rooms || []).map(k => rooms.find(r => r.key === k)?.name || k).join(', ') : ''
  const setL = (patch, sig) => change({ ...layout, ...patch }, sig)
  const found = sel?.cell ? findCell(layout, sel.cell) : null
  const sec = layout.sections.find(s => s.id === (found?.sec.id || sel?.sec))
  const close = () => setModal(null)
  const named = n => n.trim() || 'Untitled'

  return (
    <div className="shell fsx">
      <header className="shellbar">
        <ExitApp />
        <button className="hbtn" onClick={() => go('/function-sheets/settings')}>‹ Settings</button>
        <select className="hsel dtsel" value={cur} aria-label="Template" onChange={e => pickTemplate(e.target.value)}>
          {tpls.map(t => <option key={t.id} value={t.id}>{t.name}{t.id === inUse ? ' (in use)' : ''}</option>)}
        </select>
        <span className="grow" />
        {state && <span className="savest">{state}</span>}
        <button className="hbtn icon" aria-label="Undo" disabled={!hist.current.past.length} onClick={undo}>↶</button>
        <button className="hbtn icon" aria-label="Redo" disabled={!hist.current.future.length} onClick={redo}>↷</button>
        <button className="hbtn" onClick={saveNow}>Save</button>
        <button className="hbtn" onClick={() => setModal('more')}>More</button>
      </header>
      <ZoomControl />
      <Toast msg={toast?.msg} kind={toast?.kind} onDone={() => setToast(null)} />
      <div className="ftools dtools">
        <select className="in tsel" value={pv} aria-label="Preview" onChange={e => setPv(e.target.value)}>
          {!previews.length && <option value="">Blank sheet</option>}
          {previews.map(x => <option key={x.key} value={x.key}>{fmtDate(x.day, { month: 'short', day: 'numeric' })} · {x.ev.title || 'Untitled'}</option>)}
        </select>
        <button className="tbtn" onClick={() => setModal('page')}>Page</button>
        <button className="tbtn" onClick={() => setModal('style')}>Style</button>
        <button className="tbtn" onClick={() => { const b = newBox(); change({ ...layout, sections: [...layout.sections, b] }); setSel({ sec: b.id }) }}>+ Box</button>
        <span className="grow" />
        <span className="dsnap">Snap<Switch on={!!layout.snap} onChange={v => setL({ snap: v })} label="Snap to grid" /></span>
      </div>
      <div className="dzwrap">
        <Paper ro st={st} day={p?.day || ''} data={pdata} head={p?.ev || {}} roomNames={roomNames} layout={layout} setData={() => {}}
          design={{ sel, select: setSel, cellDown, edgeDown, drop, guide, dragSec }} />
        {sel && sec && (
          <aside className="dinsp" aria-label="Box settings">
            <div className="fmhead"><b>{found ? 'Box' : sec.type === 'menu' ? (sec.which === 'food' ? 'Food menu' : 'Beverage menu') : sec.type === 'charges' ? 'Charges' : 'Section'}</b><button className="x" aria-label="Close" onClick={() => setSel(null)}>×</button></div>
            <div className="dibody">
              {found && <CellPanel cl={found.cell} onChange={(patch, sig) => change(editCell(layout, found.cell.id, patch), sig)}
                onBeside={() => { const r = addBeside(layout, found.cell.id); change(r.layout); setSel({ sec: found.sec.id, cell: r.id }) }}
                onRemove={() => { change(removeCell(layout, found.cell.id)); setSel(null) }} />}
              <SectionPanel sec={sec} first={layout.sections[0].id === sec.id} last={layout.sections[layout.sections.length - 1].id === sec.id} showTitle={!found}
                onChange={(fn, sig) => change(editSection(layout, sec.id, fn), sig)}
                onMove={by => change(moveSection(layout, sec.id, by))}
                onAddRow={() => { const r = newRow(); change(editSection(layout, sec.id, s => ({ ...s, rows: [...s.rows, r] }))); setSel({ sec: sec.id, cell: r.cells[0].id }) }}
                onRemove={() => { change({ ...layout, sections: layout.sections.filter(s => s.id !== sec.id) }); setSel(null) }} />
            </div>
          </aside>
        )}
      </div>

      {modal === 'page' && (
        <Sheet title="Page" onClose={close} footer={<button className="btn primary" onClick={close}>Done</button>}>
          <div className="stack">
            <div className="two">
              <label><span className="lbl">Paper</span><select className="in" value={layout.page.size} onChange={e => setL({ page: { ...layout.page, size: e.target.value } })}>{Object.entries(PAGES).map(([k, v]) => <option key={k} value={k}>{v.name}</option>)}</select></label>
              <label><span className="lbl">Orientation</span><select className="in" value={layout.page.orient} onChange={e => setL({ page: { ...layout.page, orient: e.target.value } })}><option value="portrait">Portrait</option><option value="landscape">Landscape</option></select></label>
            </div>
            <div className="four">
              {[['t', 'Top'], ['b', 'Bottom'], ['l', 'Left'], ['r', 'Right']].map(([k, n]) => (
                <label key={k}><span className="lbl">{n} margin (in)</span><input className="in" type="number" step="0.05" min="0" max="3" value={layout.page.margins[k]}
                  onChange={e => setL({ page: { ...layout.page, margins: { ...layout.page.margins, [k]: Math.max(0, Math.min(3, Number(e.target.value) || 0)) } } }, 'm' + k)} /></label>
              ))}
            </div>
          </div>
        </Sheet>
      )}
      {modal === 'style' && (
        <Sheet title="Style" onClose={close} footer={<button className="btn primary" onClick={close}>Done</button>}>
          <div className="stack">
            <div className="two">
              <label><span className="lbl">Font</span><select className="in" value={layout.font} onChange={e => setL({ font: e.target.value })}>{Object.keys(FONTS).map(k => <option key={k}>{k}</option>)}</select></label>
              <label><span className="lbl">Text size</span><select className="in" value={layout.size} onChange={e => setL({ size: Number(e.target.value) })}>{SIZES.filter(n => n >= 9 && n <= 20).map(n => <option key={n} value={n}>{n} pt</option>)}</select></label>
            </div>
            <div className="two">
              <label><span className="lbl">Spacing</span><select className="in" value={layout.spacing} onChange={e => setL({ spacing: e.target.value })}>{Object.entries(SPACING).map(([k, v]) => <option key={k} value={k}>{v.name}</option>)}</select></label>
              <label><span className="lbl">Header shade</span><input className="in dcolor" type="color" value={layout.shade} onChange={e => setL({ shade: e.target.value.toUpperCase() }, 'shade')} /></label>
            </div>
          </div>
        </Sheet>
      )}
      {modal === 'more' && (
        <Sheet title="Template" onClose={close}>
          <div className="stack">
            {cur !== inUse && <button className="btn big primary" onClick={() => { store(tpls, cur); close() }}>Use for all sheets</button>}
            <button className="btn big" onClick={() => setModal('saveas')}>Save as</button>
            <button className="btn big" onClick={() => setModal('copy')}>Start from a copy</button>
            <button className="btn big" onClick={() => setModal('rename')}>Rename</button>
            <button className="btn big" onClick={() => setModal('reset')}>Reset to default</button>
            {cur !== inUse && <button className="btn big danger" onClick={() => setModal('remove')}>Delete template</button>}
          </div>
        </Sheet>
      )}
      {(modal === 'saveas' || modal === 'rename') && (
        <NameAsk title={modal === 'saveas' ? 'Save as' : 'Rename'} start={modal === 'saveas' ? `${tpl.name} copy` : tpl.name} onClose={close}
          onOk={n => {
            if (modal === 'rename') store(tpls.map(t => (t.id === cur ? { ...t, name: named(n) } : t)), inUse)
            else { const t = { id: uid(), name: named(n), layout: copyLayout(layout) }; store([...tpls, t], inUse); pickTemplate(t.id) }
            close()
          }} />
      )}
      {modal === 'copy' && (
        <Sheet title="Start from a copy" onClose={close}>
          <div className="fspick">
            <button onClick={() => { const t = { id: uid(), name: 'Default copy', layout: defaultLayout(layout.font) }; store([...tpls, t], inUse); pickTemplate(t.id); close() }}><b>Built-in default</b><small /></button>
            {tpls.map(x => (
              <button key={x.id} onClick={() => { const t = { id: uid(), name: `${x.name} copy`, layout: copyLayout(x.layout) }; store([...tpls, t], inUse); pickTemplate(t.id); close() }}>
                <b>{x.name}</b><small>{x.id === inUse ? 'In use' : ''}</small>
              </button>
            ))}
          </div>
        </Sheet>
      )}
      {modal === 'reset' && (
        <Sheet title={`Reset ${tpl.name} to the default layout?`} onClose={close}
          footer={<><button className="btn" onClick={close}>Cancel</button><button className="btn primary" onClick={() => { change(defaultLayout(layout.font)); setSel(null); close() }}>Reset</button></>} />
      )}
      {modal === 'remove' && (
        <Sheet title={`Delete ${tpl.name}?`} onClose={close}
          footer={<><button className="btn" onClick={close}>Cancel</button><button className="btn primary" onClick={() => { const list = tpls.filter(t => t.id !== cur); store(list, inUse); pickTemplate(inUse); close() }}>Delete</button></>} />
      )}
    </div>
  )
}

function NameAsk({ title, start, onOk, onClose }) {
  const [n, setN] = useState(start)
  return (
    <Sheet title={title} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={() => onOk(n)}>OK</button></>}>
      <input className="in" value={n} aria-label="Name" autoFocus onChange={e => setN(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') onOk(n) }} />
    </Sheet>
  )
}

// One box: what it shows, its label, and how its value looks.
function CellPanel({ cl, onChange, onBeside, onRemove }) {
  const set = (k, sig) => v => onChange({ [k]: v }, sig ? k + cl.id : '')
  return (
    <div className="stack dpanel">
      <div className="two">
        <label><span className="lbl">Shows</span>
          <select className="in" value={cl.kind} onChange={e => onChange({ kind: e.target.value, ...(e.target.value === 'field' && !cl.field ? { field: 'title', label: FIELDS.title + ':' } : {}) })}>
            <option value="field">Event detail</option><option value="fill">Fill-in</option><option value="text">Fixed text</option>
          </select>
        </label>
        {cl.kind === 'field' && (
          <label><span className="lbl">Detail</span>
            <select className="in" value={cl.field} onChange={e => onChange({ field: e.target.value, label: FIELDS[e.target.value] + ':' })}>
              {Object.entries(FIELDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
        )}
      </div>
      {cl.kind === 'text'
        ? <label><span className="lbl">Text</span><textarea className="in" rows={3} value={cl.text} onChange={e => set('text', true)(e.target.value)} /></label>
        : (
          <div className="two">
            <label><span className="lbl">Label</span><input className="in" value={cl.label} onChange={e => set('label', true)(e.target.value)} /></label>
            <label><span className="lbl">Label sits</span>
              <select className="in" value={cl.labelAt} onChange={e => set('labelAt')(e.target.value)}><option value="inline">On the line</option><option value="above">Above</option><option value="none">Hidden</option></select>
            </label>
          </div>
        )}
      <div className="two">
        <label><span className="lbl">Size</span>
          <select className="in" value={cl.size || ''} onChange={e => set('size')(e.target.value ? Number(e.target.value) : null)}>
            <option value="">Sheet size</option>{SIZES.map(n => <option key={n} value={n}>{n} pt</option>)}
          </select>
        </label>
        <label><span className="lbl">Align</span>
          <select className="in" value={cl.align || 'left'} onChange={e => set('align')(e.target.value)}><option value="left">Left</option><option value="center">Center</option><option value="right">Right</option></select>
        </label>
      </div>
      <div className="swrow"><span>Bold</span><Switch on={!!cl.bold} onChange={set('bold')} label="Bold" /></div>
      <div className="drow">
        <button className="btn" onClick={onBeside}>Add box beside</button>
        <button className="btn danger" onClick={onRemove}>Remove box</button>
      </div>
    </div>
  )
}

// The section a box sits in (or a menu or the charges): titles, column names and widths, order.
function SectionPanel({ sec, first, last, showTitle, onChange, onMove, onAddRow, onRemove }) {
  return (
    <div className="stack dpanel dsecp">
      {!showTitle && <h4>Section</h4>}
      {sec.type === 'grid' && <label><span className="lbl">Title bar</span><input className="in" value={sec.title} onChange={e => onChange(s => ({ ...s, title: e.target.value }), 'title' + sec.id)} /></label>}
      {sec.type === 'charges' && (
        <div className="two">
          <label><span className="lbl">Title</span><input className="in" value={sec.title} onChange={e => onChange(s => ({ ...s, title: e.target.value }), 'ct')} /></label>
          <label><span className="lbl">Total line</span><input className="in" value={sec.grand} onChange={e => onChange(s => ({ ...s, grand: e.target.value }), 'cg')} /></label>
        </div>
      )}
      {sec.type === 'menu' && (
        <div className="dcols">
          {sec.cols.map((c, i) => (
            <div key={c.key} className="dcol">
              <input className="in" value={c.label} aria-label="Column title" onChange={e => onChange(s => ({ ...s, cols: s.cols.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)) }), 'col' + c.key)} />
              <input className="in num" type="number" min="4" max="90" step="0.5" aria-label="Width %" value={Math.round(c.w * 10) / 10}
                onChange={e => onChange(s => {
                  const want = Math.max(4, Math.min(90, Number(e.target.value) || 4)), j = i === s.cols.length - 1 ? i - 1 : i + 1
                  const d = want - s.cols[i].w
                  if (s.cols[j].w - d < 4) return s
                  return { ...s, cols: s.cols.map((x, k) => (k === i ? { ...x, w: want } : k === j ? { ...x, w: x.w - d } : x)) }
                }, 'w' + c.key)} /><span>%</span>
            </div>
          ))}
        </div>
      )}
      <div className="drow">
        {sec.type === 'grid' && <button className="btn" onClick={onAddRow}>Add row</button>}
        <button className="btn" disabled={first} onClick={() => onMove(-1)} aria-label="Move section up">Move up</button>
        <button className="btn" disabled={last} onClick={() => onMove(1)} aria-label="Move section down">Move down</button>
        {sec.type === 'grid' && <button className="btn danger" onClick={onRemove}>Remove section</button>}
      </div>
    </div>
  )
}
