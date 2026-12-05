// Function sheet body (fsheets.sheets.data) and its math.
// data: { timing, location, guests, blocks: [{ id, time, place, lines }], bev: [line], setup, menuToRead }
// line: { id, kind: 'head' | 'item', name, desc, price, qty }

export const uid = () => Math.random().toString(36).slice(2, 10)
export const newLine = (kind = 'item') => ({ id: uid(), kind, name: '', desc: '', price: '', qty: '' })
export const newBlock = () => ({ id: uid(), time: '', place: '', lines: [newLine('head'), newLine('item')] })

export function blankSheet() {
  return { timing: '', location: '', guests: '', blocks: [newBlock()], bev: [newLine('item')], setup: '', menuToRead: '' }
}

// Older or partial sheets get every key filled.
export function normalize(d) {
  const b = blankSheet()
  const x = { ...b, ...(d || {}) }
  if (!Array.isArray(x.blocks) || !x.blocks.length) x.blocks = b.blocks
  if (!Array.isArray(x.bev)) x.bev = b.bev
  return x
}

// "55", "$1,050.00" and "55.00" read as numbers; "Included" or "Est" do not.
export const num = v => {
  if (v === '' || v == null) return null
  const n = Number(String(v).replace(/[$,\s]/g, ''))
  return Number.isFinite(n) ? n : null
}
export const lineTotal = l => { const p = num(l.price), q = num(l.qty); return p != null && q != null ? p * q : null }
export const money = n => (n == null ? '' : n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }))

// Default charges, matching T's sheets: 20% house charge on food and beverage, 6% tax on food before the house charge.
export const DEFAULT_RULES = { house: 0.2, foodTax: 0.06, bevTax: 0 }
export function charges(data, rules = DEFAULT_RULES) {
  const sum = ls => ls.reduce((a, l) => a + (lineTotal(l) || 0), 0)
  const food = data.blocks.reduce((a, b) => a + sum(b.lines), 0)
  const bev = sum(data.bev)
  const row = (base, taxRate) => {
    const house = base * rules.house, sub = base + house, tax = base * taxRate
    return { base, house, sub, taxRate, tax, total: sub + tax }
  }
  const f = row(food, rules.foodTax), b = row(bev, rules.bevTax)
  return { food: f, bev: b, grand: f.total + b.total }
}
