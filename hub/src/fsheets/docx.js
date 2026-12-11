// Word export in T's layout: Garamond 14pt, gray headers (B3B3B3), Letter with 1 inch margins.
// Loaded on demand so the docx library only downloads when someone exports.
import { lineRange, charges, showRange } from './model.js'
import { weekTitle, dayName, monthDay } from './hurricane.js'

const GRAY = 'B3B3B3'
const ordinal = d => {
  const dt = new Date(d + 'T12:00:00'), n = dt.getDate()
  const s = n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th'
  return `${dt.toLocaleDateString('en-US', { weekday: 'long' })}, ${dt.toLocaleDateString('en-US', { month: 'long' })} ${n}${s}, ${dt.getFullYear()}`
}
const FONT_NAME = { Garamond: 'Garamond', 'Times New Roman': 'Times New Roman', Georgia: 'Georgia', Calibri: 'Calibri' }

export async function buildDocx({ hurricane, sheets, st, title = 'Function Sheets' }) {
  const D = await import('docx')
  const { Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, WidthType, AlignmentType, ShadingType, VerticalMergeType, PageBreak, TableLayoutType, HighlightColor } = D
  const font = FONT_NAME[st.font] || 'Garamond'
  const size = 28
  const run = (text, o = {}) => new TextRun({ text: String(text ?? ''), font, size: o.size || size, bold: o.bold, italics: o.italic, underline: o.underline ? {} : undefined, color: o.color, allCaps: o.caps })
  // A paragraph per line of text, so line breaks typed into a cell carry over.
  const para = (text, o = {}) => String(text ?? '').split('\n').map(t => new Paragraph({ alignment: o.center ? AlignmentType.CENTER : o.right ? AlignmentType.RIGHT : AlignmentType.LEFT, children: [run(t, o)] }))
  const labeled = (label, value, o = {}) => [new Paragraph({ children: [run(label + ' ', { bold: true }), ...String(value || '').split('\n').flatMap((t, i) => (i ? [new TextRun({ break: 1 }), run(t, o)] : [run(t, o)]))] })]
  const cell = (children, o = {}) => new TableCell({
    children: children.length ? children : [new Paragraph('')],
    columnSpan: o.span, verticalMerge: o.merge,
    shading: o.head ? { type: ShadingType.CLEAR, color: 'auto', fill: GRAY } : undefined,
      })
  // Letter with 1 inch margins leaves 9360 twips of width.
  const W = { head: [3120, 3120, 3120], food: [1170, 4590, 1260, 900, 1440], bev: [5760, 1260, 900, 1440], box: [9360], charges: [1560, 1300, 1300, 1300, 1300, 1300, 1300] }
  const table = (rows, widths) => new Table({ rows, columnWidths: widths, layout: TableLayoutType.FIXED, width: { size: 9360, type: WidthType.DXA } })
  const gap = () => new Paragraph({ children: [run('', { size: 12 })] })
  const headRow = labels => new TableRow({ tableHeader: true, children: labels.map(([l, w, span]) => cell(para(l, { bold: true, center: true, size: w && w <= 18 ? 24 : size }), { head: true, span })) })

  const lineCells = (l, timeCell) => {
    const r = lineRange(l)
    const name = l.kind === 'sub' ? para(l.name, { italic: true, caps: true, center: true, size: 24 }) : para(l.name, { bold: true, underline: l.kind === 'head', center: true })
    const desc = l.kind === 'item' && l.desc ? para(l.desc, { italic: true, center: true, size: 24 }) : []
    const price = l.price ? (l.hi ? `${l.price} to ${l.hi}` : l.price) : ''
    return [
      ...(timeCell ? [timeCell] : []),
      cell([...name, ...desc]),
      cell(para(price, { center: true, size: 24 })),
      cell(para(l.qty, { center: true, size: 24 })),
      cell(para(r ? showRange(r[0], r[1], st.estimate) : '', { center: true, size: 24 })),
    ]
  }

  const sheetChildren = ({ head, day, data, roomNames, invoice }) => {
    const out = []
    if (invoice) out.push(...para('INVOICE', { bold: true, center: true, size: 36 }), gap())
    if (data.kind === 'stay') {
      // Guest room stay invoice: guest, stay dates, sponsor, then the charges.
      out.push(table([
        new TableRow({ children: [cell(labeled('Guest:', head.title, { bold: true }), { span: 2 }), cell(labeled('Stay:', data.timing))] }),
        new TableRow({ children: [cell(labeled('Member Sponsor:', head.sponsor), { span: 2 }), cell(labeled('Email:', head.email))] }),
      ], W.head), gap())
    } else {
      out.push(table([
        new TableRow({ children: [cell(labeled('Event:', head.title, { bold: true })), cell(labeled('Date:', day ? ordinal(day) : '')), cell(labeled('Timing:', data.timing))] }),
        new TableRow({ children: [cell(labeled('Location:', data.location || roomNames), { span: 2 }), cell(labeled('Guest Count:', data.guests || head.guest_count, { bold: true }))] }),
        new TableRow({ children: [cell(labeled('Contact:', head.contact), { span: 2 }), cell(labeled('Member Sponsor:', head.sponsor))] }),
        new TableRow({ children: [cell(labeled('Phone:', head.phone), { span: 2 }), cell(labeled('Email:', head.email))] }),
      ], W.head), gap())

      const foodRows = [headRow([['TIME', 13], ['FOOD MENU'], ['PRICE', 10], ['QTY', 8], ['TOTAL', 12]])]
      for (const b of data.blocks) {
        const lines = b.lines.filter(l => l.name || l.desc || l.price || l.qty)
        if (!lines.length && !b.time && !b.place) continue
        const rows = lines.length ? lines : [{ kind: 'item', name: '' }]
        rows.forEach((l, i) => {
          const tc = cell(i === 0 ? [...para(b.time, { center: true }), ...(b.place ? para(b.place, { center: true, italic: true }) : [])] : [], { merge: rows.length > 1 ? (i === 0 ? VerticalMergeType.RESTART : VerticalMergeType.CONTINUE) : undefined })
          foodRows.push(new TableRow({ children: lineCells(l, tc) }))
        })
      }
      out.push(table(foodRows, W.food), gap())

      const bev = data.bev.filter(l => l.name || l.desc || l.price || l.qty)
      out.push(table([headRow([['BEVERAGE MENU'], ['PRICE', 10], ['QTY', 8], ['TOTAL', 12]]), ...(bev.length ? bev : [{ kind: 'item', name: '' }]).map(l => new TableRow({ children: lineCells(l) }))], W.bev), gap())

      out.push(table([
        headRow([['SETUP NOTES']]),
        new TableRow({ children: [cell(para(data.setup, { bold: true, center: true }))] }),
        new TableRow({ children: [cell(labeled('Menu to Read:', data.menuToRead))] }),
      ], W.box), gap())
    }

    const c = charges(data, st)
    const v = (r, k) => (r.lo[k] || r.hi[k] ? showRange(r.lo[k], r.hi[k], st.estimate) : '')
    const small = { size: 22, center: true }
    out.push(table([
      new TableRow({ children: [cell(para('Charges', { bold: true, size: 22 }), { head: true, span: 2 }), ...[`House/Service (${Math.round(st.house * 100)}%)`, 'Subtotal', 'Tax Rate', 'Tax', 'Total'].map(l => cell(para(l, { bold: true, size: 22, center: true }), { head: true }))] }),
      ...c.rows.map(r => new TableRow({ children: [
        cell(para(r.label, { bold: true, size: 22 })), cell(para(v(r, 'base'), small)), cell(para(r.houseRate ? v(r, 'house') : '', small)),
        cell(para(v(r, 'sub'), small)), cell(para(`${(r.rate * 100).toFixed(2)}%`, small)), cell(para(r.lo.tax || r.hi.tax ? v(r, 'tax') : '', small)), cell(para(v(r, 'total'), small)),
      ] })),
      new TableRow({ children: [cell(para('Grand Total', { bold: true, size: 22 })), cell([]), cell([]), cell([]), cell(para(data.exempt ? 'Exempt' : '', small)), cell([]), cell(para(c.grand[1] ? showRange(c.grand[0], c.grand[1], st.estimate) : '', { ...small, bold: true }))] }),
    ], W.charges))
    if (c.ranged) out.push(...para('Estimate', { bold: true, color: 'C00000', right: true }))
    return out
  }

  // Hurricane Sheet front page in T's format: Times New Roman, navy day rows, green bold event lines, yellow callouts.
  const NAVY = '1F3864', GREEN = '4F6228'
  const frontChildren = () => {
    const { mon, days, dist } = hurricane
    const tnr = (text, o = {}) => new TextRun({ text: String(text ?? ''), font: 'Times New Roman', size: o.size || 24, bold: o.bold !== false, italics: o.italic, color: o.color, highlight: o.hl ? (HighlightColor?.YELLOW || 'yellow') : undefined })
    const lines = (text, o) => String(text ?? '').split('\n').map(t => new Paragraph({ children: [tnr(t, o)] }))
    const c = (children, w) => new TableCell({ children: children.length ? children : [new Paragraph('')], width: { size: w, type: WidthType.DXA } })
    const rows = []
    for (const d of days) {
      rows.push(new TableRow({ children: [c(lines(dayName(d.day), { color: NAVY }), 2060), c(lines(monthDay(d.day), { color: NAVY }), 7300)] }))
      const ls = d.lines.filter(l => !l.hidden)
      for (const l of ls) rows.push(new TableRow({ children: [c(lines(l.time, { color: GREEN }), 2060), c(lines(l.text, { color: GREEN, hl: l.hl }), 7300)] }))
      if (!ls.length) rows.push(new TableRow({ children: [c([], 2060), c([], 7300)] }))
    }
    const out = [new Paragraph({ children: [tnr(weekTitle(mon), { size: 22 })] }), gap(), table(rows, [2060, 7300])]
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
    styles: { default: { document: { run: { font, size } } } },
    sections: [{ properties: { page: { size: { width: 12240, height: 15840 }, margin: { top: 1440, bottom: 1440, left: 1440, right: 1440 } } }, children }],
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
