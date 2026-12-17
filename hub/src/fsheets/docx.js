// Word export laid out by the sheet template (page, font, sizes, spacing, sections), the same one the screen uses.
// Loaded on demand so the docx library only downloads when someone exports.
import { lineRange, charges, showRange } from './model.js'
import { weekTitle, dayName, monthDay } from './hurricane.js'
import { activeLayout, sheetLayout, gridColumns, pageSize, SPACING } from './layout.js'
import { cellValue, CHARGE_W } from './Paper.jsx'

const FONT_NAME = { Garamond: 'Garamond', 'Times New Roman': 'Times New Roman', Georgia: 'Georgia', Calibri: 'Calibri' }

export async function buildDocx({ hurricane, sheets, st, title = 'Function Sheets' }) {
  const D = await import('docx')
  const { Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, WidthType, AlignmentType, ShadingType, VerticalMergeType, PageBreak, TableLayoutType, HighlightColor, PageOrientation } = D
  const L = activeLayout(st)
  // Font and sizes follow the sheet being written (a sheet can override the template).
  let font, size, small, tiny
  const useStyle = data => { const s = sheetLayout(L, data); font = FONT_NAME[s.font] || 'Garamond'; size = Math.round(s.size * 2); small = Math.round((s.size - 2) * 2); tiny = Math.round((s.size - 3) * 2) }
  useStyle(null)
  const docFont = font, docSize = size
  const sp = SPACING[L.spacing] || SPACING.normal
  const GRAY = String(L.shade || '#B3B3B3').replace('#', '').toUpperCase()
  const pg = pageSize(L), m = L.page.margins
  const tw = v => Math.round(v * 1440)
  const W = tw(pg.w) - tw(m.l) - tw(m.r) // printable width in twips
  const ALIGN = { left: AlignmentType.LEFT, center: AlignmentType.CENTER, right: AlignmentType.RIGHT }
  const spacing = { line: Math.round(240 * sp.lh) }
  const run = (text, o = {}) => new TextRun({ text: String(text ?? ''), font, size: o.size || size, bold: o.bold, italics: o.italic, underline: o.underline ? {} : undefined, color: o.color, allCaps: o.caps })
  // A paragraph per line of text, so line breaks typed into a cell carry over.
  const para = (text, o = {}) => String(text ?? '').split('\n').map(t => new Paragraph({ spacing, alignment: o.center ? AlignmentType.CENTER : o.right ? AlignmentType.RIGHT : ALIGN[o.align] || AlignmentType.LEFT, children: [run(t, o)] }))
  const margins = { top: sp.pad * 15, bottom: sp.pad * 15, left: 90, right: 90 }
  const cell = (children, o = {}) => new TableCell({
    children: children.length ? children : [new Paragraph('')],
    columnSpan: o.span, verticalMerge: o.merge, margins,
    shading: o.head ? { type: ShadingType.CLEAR, color: 'auto', fill: GRAY } : undefined,
  })
  const widths = pcts => { const ws = pcts.map(p => Math.round(W * p / 100)); ws[ws.length - 1] = W - ws.slice(0, -1).reduce((a, b) => a + b, 0); return ws }
  const table = (rows, ws) => new Table({ rows, columnWidths: ws, layout: TableLayoutType.FIXED, width: { size: W, type: WidthType.DXA } })
  const gap = () => new Paragraph({ children: [run('', { size: 12 })] })
  const headRow = labels => new TableRow({ tableHeader: true, children: labels.map(([l, span]) => cell(para(l, { bold: true, center: true }), { head: true, span })) })

  const lineCells = (l, timeCell) => {
    const r = lineRange(l)
    const name = l.kind === 'sub' ? para(l.name, { italic: true, caps: true, center: true, size: small }) : para(l.name, { bold: true, underline: l.kind === 'head', center: true })
    const desc = l.kind === 'item' && l.desc ? para(l.desc, { italic: true, center: true, size: small }) : []
    const price = l.price ? (l.hi ? `${l.price} to ${l.hi}` : l.price) : ''
    return [
      ...(timeCell ? [timeCell] : []),
      cell([...name, ...desc]),
      cell(para(price, { center: true, size: small })),
      cell(para(l.qty, { center: true, size: small })),
      cell(para(r ? showRange(r[0], r[1], st.estimate) : '', { center: true, size: small })),
    ]
  }

  // A grid box: label and value on one line, label above, or value alone; fixed text as typed.
  const gridCell = (cl, ctx) => {
    const sz = cl.size ? Math.round(cl.size * 2) : size
    const value = cellValue(cl, ctx)
    const vo = { bold: cl.bold, size: sz, align: cl.align }
    if (cl.kind === 'text') return para(value, vo)
    const label = cl.labelAt !== 'none' && cl.label ? cl.label : ''
    if (!label) return para(value, vo)
    if (cl.labelAt === 'above') return [...para(label, { bold: true, size: sz, align: cl.align }), ...para(value, vo)]
    const lines = String(value || '').split('\n')
    return [new Paragraph({ spacing, alignment: ALIGN[cl.align] || AlignmentType.LEFT, children: [run(label + ' ', { bold: true, size: sz }), ...lines.flatMap((t, i) => (i ? [new TextRun({ break: 1 }), run(t, vo)] : [run(t, vo)]))] })]
  }
  const gridTable = (sec, ctx) => {
    const { edges, spans } = gridColumns(sec.rows)
    const ws = widths(edges.slice(1).map((e, i) => e - edges[i]))
    const rows = []
    if (sec.title) rows.push(headRow([[sec.title, ws.length]]))
    sec.rows.forEach((r, ri) => rows.push(new TableRow({ children: r.cells.map((cl, ci) => cell(gridCell(cl, ctx), { span: spans[ri][ci][1] > 1 ? spans[ri][ci][1] : undefined })) })))
    return table(rows, ws)
  }
  const menuTable = (sec, data) => {
    const ws = widths(sec.cols.map(c => c.w))
    const head = headRow(sec.cols.map(c => [c.label]))
    const timed = sec.cols.some(c => c.key === 'time')
    const rows = [head]
    if (sec.which === 'food') {
      for (const b of data.blocks) {
        const lines = b.lines.filter(l => l.name || l.desc || l.price || l.qty)
        if (!lines.length && !b.time && !b.place) continue
        const ls = lines.length ? lines : [{ kind: 'item', name: '' }]
        ls.forEach((l, i) => {
          const tc = timed ? cell(i === 0 ? [...para(b.time, { center: true }), ...(b.place ? para(b.place, { center: true, italic: true }) : [])] : [], { merge: ls.length > 1 ? (i === 0 ? VerticalMergeType.RESTART : VerticalMergeType.CONTINUE) : undefined }) : null
          rows.push(new TableRow({ children: lineCells(l, tc) }))
        })
      }
      if (rows.length === 1) rows.push(new TableRow({ children: lineCells({ kind: 'item', name: '' }, timed ? cell([]) : null) }))
    } else {
      const bev = data.bev.filter(l => l.name || l.desc || l.price || l.qty)
      ;(bev.length ? bev : [{ kind: 'item', name: '' }]).forEach(l => rows.push(new TableRow({ children: lineCells(l, timed ? cell([]) : null) })))
    }
    return table(rows, ws)
  }
  const chargesTable = (sec, data) => {
    const c = charges(data, st)
    const v = (r, k) => (r.lo[k] || r.hi[k] ? showRange(r.lo[k], r.hi[k], st.estimate) : '')
    const sm = { size: tiny, center: true }
    const out = [table([
      new TableRow({ children: [cell(para(sec?.title ?? 'Charges', { bold: true, size: tiny }), { head: true, span: 2 }), ...[`House/Service (${Math.round(st.house * 100)}%)`, 'Subtotal', 'Tax Rate', 'Tax', 'Total'].map(l => cell(para(l, { bold: true, size: tiny, center: true }), { head: true }))] }),
      ...c.rows.map(r => new TableRow({ children: [
        cell(para(r.label, { bold: true, size: tiny })), cell(para(v(r, 'base'), sm)), cell(para(r.houseRate ? v(r, 'house') : '', sm)),
        cell(para(v(r, 'sub'), sm)), cell(para(`${(r.rate * 100).toFixed(2)}%`, sm)), cell(para(r.lo.tax || r.hi.tax ? v(r, 'tax') : '', sm)), cell(para(v(r, 'total'), sm)),
      ] })),
      new TableRow({ children: [cell(para(sec?.grand ?? 'Grand Total', { bold: true, size: tiny })), cell([]), cell([]), cell([]), cell(para(data.exempt ? 'Exempt' : '', sm)), cell([]), cell(para(c.grand[1] ? showRange(c.grand[0], c.grand[1], st.estimate) : '', { ...sm, bold: true }))] }),
    ], widths(CHARGE_W))]
    if (c.ranged) out.push(...para('Estimate', { bold: true, color: 'C00000', right: true }))
    return out
  }

  const sheetChildren = ({ head, day, data, roomNames, invoice }) => {
    useStyle(data)
    const out = []
    const ctx = { head, data, day, roomNames: roomNames || '' }
    if (invoice) out.push(...para('INVOICE', { bold: true, center: true, size: size + 8 }), gap())
    if (data.kind === 'stay') {
      // Guest room stay invoice: guest, stay dates, sponsor, then the charges.
      const lab = (l, v, o) => [new Paragraph({ spacing, children: [run(l + ' ', { bold: true }), run(v || '', o)] })]
      out.push(table([
        new TableRow({ children: [cell(lab('Guest:', head.title, { bold: true })), cell(lab('Stay:', data.timing))] }),
        new TableRow({ children: [cell(lab('Member Sponsor:', head.sponsor)), cell(lab('Email:', head.email))] }),
      ], widths([50, 50])), gap())
      out.push(...chargesTable(L.sections.find(s => s.type === 'charges'), data))
      return out
    }
    L.sections.forEach((sec, i) => {
      if (sec.type === 'grid') out.push(gridTable(sec, ctx))
      else if (sec.type === 'menu') out.push(menuTable(sec, data))
      else if (sec.type === 'charges') out.push(...chargesTable(sec, data))
      if (i < L.sections.length - 1) out.push(gap())
    })
    return out
  }

  // Hurricane Sheet front page in T's format: Times New Roman, navy day rows, green bold event lines, yellow callouts.
  const NAVY = '1F3864', GREEN = '4F6228'
  const frontChildren = () => {
    const { mon, days, dist } = hurricane
    const tnr = (text, o = {}) => new TextRun({ text: String(text ?? ''), font: 'Times New Roman', size: o.size || 24, bold: o.bold !== false, italics: o.italic, color: o.color, highlight: o.hl ? (HighlightColor?.YELLOW || 'yellow') : undefined })
    const lines = (text, o) => String(text ?? '').split('\n').map(t => new Paragraph({ children: [tnr(t, o)] }))
    const c = (children, w, fill) => new TableCell({ children: children.length ? children : [new Paragraph('')], width: { size: w, type: WidthType.DXA }, shading: fill ? { type: ShadingType.CLEAR, color: 'auto', fill } : undefined })
    const hw = widths([22, 78])
    const rows = []
    for (const d of days) {
      rows.push(new TableRow({ children: [c(lines(dayName(d.day), { color: NAVY, size: 28 }), hw[0], 'D9D9D9'), c(lines(monthDay(d.day), { color: NAVY, size: 28 }), hw[1], 'D9D9D9')] }))
      const ls = d.lines.filter(l => !l.hidden)
      for (const l of ls) rows.push(new TableRow({ children: [c(lines(l.time, { color: GREEN }), hw[0]), c(lines(l.text, { color: GREEN, hl: l.hl }), hw[1])] }))
      if (!ls.length) rows.push(new TableRow({ children: [c([], hw[0]), c([], hw[1])] }))
    }
    const out = [new Paragraph({ children: [tnr(weekTitle(mon), { size: 22 })] }), gap(), table(rows, hw)]
    if (dist?.length) out.push(gap(), new Paragraph({ children: [tnr(`Distribution: ${dist.join(', ')}`, { italic: true })] }))
    return out
  }

  const children = []
  if (hurricane) children.push(...frontChildren())
  sheets.forEach((s, i) => {
    if (i || hurricane) children.push(new Paragraph({ children: [new PageBreak()] }))
    children.push(...sheetChildren(s))
  })
  const doc = new Document({
    creator: 'Applebrook Clubhouse', title,
    styles: { default: { document: { run: { font: docFont, size: docSize } } } },
    sections: [{ properties: { page: { size: { width: tw(Math.min(pg.w, pg.h)), height: tw(Math.max(pg.w, pg.h)), orientation: L.page.orient === 'landscape' ? PageOrientation.LANDSCAPE : PageOrientation.PORTRAIT }, margin: { top: tw(m.t), bottom: tw(m.b), left: tw(m.l), right: tw(m.r) } } }, children }],
  })
  return Packer.toBlob(doc)
}

export function download(blob, name) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 4000)
}

export const fileName = s => s.replace(/[^A-Za-z0-9 ._-]+/g, '').replace(/\s+/g, ' ').trim() || 'Function Sheet'
