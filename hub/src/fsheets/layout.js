// Sheet templates (fsheets.settings data: templates [{ id, name, layout }], template = the one in use).
// One template drives the editor, print, the Word packet and invoices.
// layout: { v, page: { size, orient, margins: { t, b, l, r } }, font, size, spacing, shade, snap, sections }
// sections: grid { id, type: 'grid', title, rows: [{ id, cells }] }
//           menu { id, type: 'menu', which: 'food' | 'bev', cols: [{ key, label, w }] }
//           charges { id, type: 'charges', title, grand }
// cell: { id, kind: 'field' | 'fill' | 'text', field, label, labelAt: 'inline' | 'above' | 'none', text, w, bold, size, align }
// w is a percent of the row; every row adds up to 100. Fill-in values live on the sheet (data.fill[cellId]).
import { uid } from './model.js'

export const PAGES = { letter: { name: 'Letter', w: 8.5, h: 11 }, legal: { name: 'Legal', w: 8.5, h: 14 }, a4: { name: 'A4', w: 8.27, h: 11.69 } }
export const SPACING = { compact: { name: 'Compact', lh: 1.1, pad: 2 }, normal: { name: 'Normal', lh: 1.25, pad: 4 }, roomy: { name: 'Roomy', lh: 1.45, pad: 7 } }
export const FIELDS = {
  title: 'Event', date: 'Date', timing: 'Timing', location: 'Location', guests: 'Guest Count', contact: 'Contact',
  sponsor: 'Member Sponsor', phone: 'Phone', email: 'Email', host: 'Host', setup: 'Setup Notes', menuToRead: 'Menu to Read', notes: 'Event Notes',
}
export const COLS = { time: 'Time', menu: 'Menu', price: 'Price', qty: 'Qty', total: 'Total' }
export const GRID = 100 / 24 // snap step

const cell = (id, field, w, more = {}) => ({ id, kind: 'field', field, label: FIELDS[field] + ':', labelAt: 'inline', text: '', w, bold: false, size: null, align: 'left', ...more })
export function defaultLayout(font = 'Garamond') {
  return {
    v: 1,
    page: { size: 'letter', orient: 'portrait', margins: { t: 1, b: 1, l: 1, r: 1 } },
    font, size: 14, spacing: 'normal', shade: '#B3B3B3', snap: true,
    sections: [
      { id: 'head', type: 'grid', title: '', rows: [
        { id: 'r1', cells: [cell('c-title', 'title', 7 * GRID, { bold: true }), cell('c-date', 'date', 7 * GRID), cell('c-timing', 'timing', 10 * GRID)] },
        { id: 'r2', cells: [cell('c-location', 'location', 14 * GRID), cell('c-guests', 'guests', 10 * GRID, { bold: true })] },
        { id: 'r3', cells: [cell('c-contact', 'contact', 14 * GRID), cell('c-sponsor', 'sponsor', 10 * GRID)] },
        { id: 'r4', cells: [cell('c-phone', 'phone', 14 * GRID), cell('c-email', 'email', 10 * GRID)] },
      ] },
      { id: 'food', type: 'menu', which: 'food', cols: [{ key: 'time', label: 'TIME', w: 14 }, { key: 'menu', label: 'FOOD MENU', w: 50 }, { key: 'price', label: 'PRICE', w: 11 }, { key: 'qty', label: 'QTY', w: 10 }, { key: 'total', label: 'TOTAL', w: 15 }] },
      { id: 'bev', type: 'menu', which: 'bev', cols: [{ key: 'menu', label: 'BEVERAGE MENU', w: 64 }, { key: 'price', label: 'PRICE', w: 11 }, { key: 'qty', label: 'QTY', w: 10 }, { key: 'total', label: 'TOTAL', w: 15 }] },
      { id: 'setup', type: 'grid', title: 'SETUP NOTES', rows: [
        { id: 's1', cells: [cell('c-setup', 'setup', 100, { labelAt: 'none', bold: true, align: 'center' })] },
        { id: 's2', cells: [cell('c-mtr', 'menuToRead', 100)] },
      ] },
      { id: 'charges', type: 'charges', title: 'Charges', grand: 'Grand Total' },
    ],
  }
}

export const newCell = (more = {}) => ({ id: uid(), kind: 'fill', field: '', label: 'Label:', labelAt: 'inline', text: '', w: 100, bold: false, size: null, align: 'left', ...more })
export const newRow = (cells = [newCell()]) => ({ id: uid(), cells })
export const newBox = () => ({ id: uid(), type: 'grid', title: 'NOTES', rows: [newRow()] })

// Rows always add up to exactly 100 (rounding drift goes to the last cell).
const fixRow = r => {
  const cs = r.cells.map(c => ({ ...c, w: Math.max(1, Number(c.w) || 1) }))
  const sum = cs.reduce((a, c) => a + c.w, 0)
  cs.forEach(c => { c.w = Math.round(c.w * 100000 / sum) / 1000 })
  if (cs.length) cs[cs.length - 1].w = Math.round((100 - cs.slice(0, -1).reduce((a, c) => a + c.w, 0)) * 1000) / 1000
  return { ...r, cells: cs }
}
const fixCols = cols => fixRow({ cells: cols }).cells

// Older or partial layouts get every key filled; empty rows and sections go.
export function normalizeLayout(l, font) {
  const d = defaultLayout(font)
  if (!l || !Array.isArray(l.sections)) return d
  const x = { ...d, ...l, page: { ...d.page, ...(l.page || {}), margins: { ...d.page.margins, ...(l.page?.margins || {}) } } }
  x.sections = l.sections.map(s => {
    if (s.type === 'grid') return { title: '', ...s, rows: (s.rows || []).filter(r => r.cells?.length).map(r => fixRow({ ...r, cells: r.cells.map(c => ({ ...newCell(), ...c })) })) }
    if (s.type === 'menu') return { ...s, cols: fixCols(s.cols || d.sections.find(z => z.id === s.which).cols) }
    return s
  }).filter(s => s.type !== 'grid' || s.rows.length)
  // The two menus and the charges always exist.
  for (const need of ['food', 'bev', 'charges']) {
    if (!x.sections.some(s => (s.type === 'menu' ? s.which : s.type) === need)) x.sections.push(d.sections.find(s => s.id === need))
  }
  return x
}

// The template in use (or the built-in default).
// One sheet's own font and size (data.style), over the template.
export const sheetLayout = (layout, data) => (data?.style ? { ...layout, font: data.style.font || layout.font, size: data.style.size || layout.size } : layout)
export const SIZES = [9, 10, 11, 12, 13, 14, 15, 16, 18, 20]

export function activeLayout(st) {
  const t = (st.templates || []).find(z => z.id === st.template) || (st.templates || [])[0]
  return normalizeLayout(t?.layout, st.font || 'Garamond')
}

// A grid section as one table: every cell edge in any row becomes a column, and each cell spans the columns between its edges.
export function gridColumns(rows) {
  const edges = new Set([0, 100])
  rows.forEach(r => { let x = 0; r.cells.forEach(c => { x += c.w; edges.add(Math.round(x * 100) / 100) }) })
  const b = [...edges].sort((p, q) => p - q).filter((v, i, a) => i === 0 || v - a[i - 1] > 0.05)
  b[b.length - 1] = 100
  const near = v => b.reduce((best, e, i) => (Math.abs(e - v) < Math.abs(b[best] - v) ? i : best), 0)
  const spans = rows.map(r => { let x = 0; return r.cells.map(c => { const s = near(x); x += c.w; const e = near(x); return [s, Math.max(1, e - s)] }) })
  return { edges: b, spans }
}

export const pageSize = layout => {
  const p = PAGES[layout.page.size] || PAGES.letter
  return layout.page.orient === 'landscape' ? { w: p.h, h: p.w } : { w: p.w, h: p.h }
}
export const px = pt => Math.round(pt * 4 / 3 * 100) / 100

// Snap a cell edge: other rows' edges (alignment guides) first, then the grid.
export function snapEdge(v, others, snap) {
  if (!snap) return { v, guide: null }
  const hit = others.filter(o => Math.abs(o - v) < 1.2).sort((a, b) => Math.abs(a - v) - Math.abs(b - v))[0]
  if (hit != null) return { v: hit, guide: hit }
  return { v: Math.round(v / GRID) * GRID, guide: null }
}

// Every edge in a section except one row's own (for alignment guides while that row is resized).
export function sectionEdges(sec, skipRow) {
  const out = []
  if (sec.type === 'grid') sec.rows.forEach((r, i) => { if (i === skipRow) return; let x = 0; r.cells.slice(0, -1).forEach(c => { x += c.w; out.push(x) }) })
  return out
}

// Layout edits used by the designer. All return a new layout.
const clone = l => JSON.parse(JSON.stringify(l))
export function findCell(l, id) {
  for (const s of l.sections) if (s.type === 'grid') for (let ri = 0; ri < s.rows.length; ri++) {
    const ci = s.rows[ri].cells.findIndex(c => c.id === id)
    if (ci >= 0) return { sec: s, ri, ci, cell: s.rows[ri].cells[ci] }
  }
  return null
}
export function editCell(l, id, patch) {
  const x = clone(l), f = findCell(x, id)
  if (f) Object.assign(f.sec.rows[f.ri].cells[f.ci], patch)
  return x
}
export function editSection(l, id, fn) {
  const x = clone(l)
  x.sections = x.sections.map(s => (s.id === id ? fn(s) : s))
  return x
}
// Take a cell out of its row; its width goes to the neighbor on the left (or right).
function pull(x, id) {
  const f = findCell(x, id)
  if (!f) return null
  const row = f.sec.rows[f.ri]
  const [c] = row.cells.splice(f.ci, 1)
  const nb = row.cells[f.ci - 1] || row.cells[f.ci]
  if (nb) nb.w += c.w
  if (!row.cells.length) f.sec.rows.splice(f.ri, 1)
  return c
}
const tidy = x => { x.sections = x.sections.filter(s => s.type !== 'grid' || s.rows.length); return x }
export function removeCell(l, id) {
  const x = clone(l)
  pull(x, id)
  return tidy(x)
}
// Move a cell: side 'left' | 'right' puts it beside the target (taking half its width), 'above' | 'below' gives it a row of its own.
export function moveCell(l, id, targetId, side) {
  if (id === targetId) return l
  const x = clone(l)
  const c = pull(x, id)
  const t = c && findCell(x, targetId)
  if (!t) return l
  if (side === 'above' || side === 'below') {
    t.sec.rows.splice(t.ri + (side === 'below' ? 1 : 0), 0, newRow([{ ...c, w: 100 }]))
  } else {
    const half = t.cell.w / 2
    t.cell.w = half
    t.sec.rows[t.ri].cells.splice(t.ci + (side === 'right' ? 1 : 0), 0, { ...c, w: half })
  }
  return tidy(x)
}
export function addBeside(l, id) {
  const x = clone(l), f = findCell(x, id)
  if (!f) return { layout: l }
  const half = f.cell.w / 2
  f.cell.w = half
  const n = newCell({ w: half })
  f.sec.rows[f.ri].cells.splice(f.ci + 1, 0, n)
  return { layout: x, id: n.id }
}
// Two neighbors in a row (or two menu columns) trade width at their shared edge.
export function setEdge(l, secId, ri, ci, edge) {
  const x = clone(l)
  const s = x.sections.find(z => z.id === secId)
  const list = s.type === 'menu' ? s.cols : s.rows[ri].cells
  const start = list.slice(0, ci).reduce((a, c) => a + c.w, 0)
  const pairEnd = start + list[ci].w + list[ci + 1].w
  const e = Math.min(pairEnd - 4, Math.max(start + 4, edge))
  list[ci].w = e - start
  list[ci + 1].w = pairEnd - e
  return x
}
export function moveSection(l, id, by) {
  const x = clone(l), i = x.sections.findIndex(s => s.id === id), j = i + by
  if (i < 0 || j < 0 || j >= x.sections.length) return l
  ;[x.sections[i], x.sections[j]] = [x.sections[j], x.sections[i]]
  return x
}
export const copyLayout = clone
