// Function sheet body (fsheets.sheets.data) and its math.
// data: { timing, location, guests, blocks: [{ id, time, place, lines }], bev: [line], setup, menuToRead, charges: [row], exempt }
// line: { id, kind: 'head' | 'sub' | 'item', name, desc, price, hi, qty }   hi = high end of a price range (choice courses)
// charge row: { id, label, src: 'food' | 'bev' | 'fixed', amount, house, tax }   amount overrides food/bev, or is the fixed charge

export const uid = () => Math.random().toString(36).slice(2, 10)
export const newLine = (kind = 'item', more = {}) => ({ id: uid(), kind, name: '', desc: '', price: '', hi: '', qty: '', ...more })
export const newBlock = (more = {}) => ({ id: uid(), time: '', place: '', lines: [newLine('head'), newLine('item')], ...more })
export const KINDS = ['head', 'sub', 'item']

export const DEFAULT_SETTINGS = { house: 0.2, foodTax: 0.06, bevTax: 0, estimate: 'range', font: 'Garamond', presets: [] }
export const FONTS = {
  Garamond: "'EB Garamond', Garamond, 'Times New Roman', serif",
  'Times New Roman': "'Times New Roman', Times, serif",
  Georgia: 'Georgia, serif',
  Calibri: "Calibri, Carlito, 'Segoe UI', sans-serif",
}

export function defaultCharges(st = DEFAULT_SETTINGS) {
  return [
    { id: uid(), label: 'Food', src: 'food', amount: '', house: true, tax: st.foodTax },
    { id: uid(), label: 'Beverage', src: 'bev', amount: '', house: true, tax: st.bevTax },
  ]
}

export function blankSheet(st) {
  return { timing: '', location: '', guests: '', blocks: [newBlock()], bev: [newLine('item')], setup: '', menuToRead: '', charges: defaultCharges(st), exempt: false }
}

// Older or partial sheets get every key filled.
export function normalize(d, st) {
  const b = blankSheet(st)
  const x = { ...b, ...(d || {}) }
  if (!Array.isArray(x.blocks) || !x.blocks.length) x.blocks = b.blocks
  if (!Array.isArray(x.bev)) x.bev = b.bev
  if (!Array.isArray(x.charges) || !x.charges.length) x.charges = b.charges
  return x
}

// A sheet nobody has typed into yet (the wizard replaces it instead of adding to it).
export function isBlank(d) {
  const empty = l => !l.name && !l.desc && !l.price && !l.qty
  return !d.timing && !d.setup && d.blocks.length === 1 && !d.blocks[0].time && !d.blocks[0].place && d.blocks[0].lines.every(empty) && d.bev.every(empty)
}

// "55", "$1,050.00" and "55.00" read as numbers; "Included" or "Est" do not.
export const num = v => {
  if (v === '' || v == null) return null
  const n = Number(String(v).replace(/[$,\s]/g, ''))
  return Number.isFinite(n) ? n : null
}
export const money = n => (n == null ? '' : n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }))

// [low, high] for a line, or null when it has no price and count.
export function lineRange(l) {
  const p = num(l.price), q = num(l.qty)
  if (p == null || q == null) return null
  const h = num(l.hi)
  return [p * q, (h != null && h > p ? h : p) * q]
}
export const lineTotal = l => lineRange(l)?.[0] ?? null

const sumRange = ls => ls.reduce((a, l) => { const r = lineRange(l); return r ? [a[0] + r[0], a[1] + r[1]] : a }, [0, 0])

// Charges table rows with low and high ends. Tax is on the base, before the house charge.
export function charges(data, st = DEFAULT_SETTINGS) {
  const food = data.blocks.reduce((a, b) => { const r = sumRange(b.lines); return [a[0] + r[0], a[1] + r[1]] }, [0, 0])
  const bev = sumRange(data.bev)
  const rows = (data.charges || defaultCharges(st)).map(c => {
    const own = num(c.amount)
    const base = own != null ? [own, own] : c.src === 'food' ? food : c.src === 'bev' ? bev : [0, 0]
    const rate = data.exempt ? 0 : Number(c.tax) || 0
    const hr = c.house ? st.house : 0
    const calc = b => { const house = b * hr, tax = b * rate; return { base: b, house, sub: b + house, tax, total: b + house + tax } }
    return { ...c, rate, houseRate: hr, lo: calc(base[0]), hi: calc(base[1]), overridden: own != null && c.src !== 'fixed' }
  })
  const grand = rows.reduce((a, r) => [a[0] + r.lo.total, a[1] + r.hi.total], [0, 0])
  return { rows, grand, ranged: grand[1] - grand[0] > 0.004 }
}

// One amount, a range, or the midpoint, per the estimate setting.
export function showRange(lo, hi, mode = 'range') {
  if (hi - lo < 0.005) return money(lo)
  return mode === 'mid' ? money((lo + hi) / 2) : `${money(lo)} to ${money(hi)}`
}

// Package Builder: turn a package and the picks into sheet lines.
// picks: { [courseIndex]: [itemIndex] }. Returns { lines, price, hi }.
export function packageLines(pkg, picks, guests) {
  const courses = pkg.courses || []
  let lo = num(pkg.price) || 0, hi = lo, extras = 0
  const priced = []
  const body = []
  courses.forEach((c, ci) => {
    const chosen = c.pick == null && !c.optional ? c.items.map((_, i) => i) : (picks[ci] || [])
    if (!chosen.length) return
    const items = chosen.map(i => c.items[i]).filter(Boolean)
    if (c.pick != null && c.extra && items.length > c.pick) extras += items.length - c.pick
    const supps = items.map(it => num(it.supp) || 0)
    if (c.guest) { lo += Math.min(...supps); hi += Math.max(...supps) } else { const s = supps.reduce((a, b) => a + b, 0); lo += s; hi += s }
    const each = items.filter(it => num(it.price) != null)
    each.forEach(it => priced.push(newLine('item', { name: it.name, desc: it.desc || '', price: String(it.price), qty: guests || '' })))
    const plain = items.filter(it => num(it.price) == null)
    if (!plain.length) return
    if (courses.length > 1 && !(plain.length === 1 && plain[0].name === c.name)) body.push(newLine('sub', { name: c.name }))
    plain.forEach(it => body.push(newLine('item', { name: it.name, desc: [it.desc, num(it.supp) ? `${it.supp} supplement` : ''].filter(Boolean).join(', ') })))
  })
  const xp = num(pkg.extra_price) || 0
  lo += extras * xp; hi += extras * xp
  const head = newLine('head', { name: pkg.name, desc: '' })
  if (num(pkg.price) != null) Object.assign(head, { price: String(lo), hi: hi > lo ? String(hi) : '', qty: guests || '' })
  return { lines: [head, ...body, ...priced], price: lo, hi }
}

export function barLine(pkg, hours, guests) {
  const p = num(pkg.price)
  if (p == null) return newLine('item', { name: pkg.name, desc: pkg.includes || '' })
  const h = Math.max(1, Number(hours) || 1)
  const price = p + (h - 1) * (num(pkg.addl) || 0)
  return newLine('item', { name: `${pkg.name}, ${h} ${h === 1 ? 'hour' : 'hours'}`, desc: pkg.includes || '', price: String(price), qty: guests || '' })
}
