// Tee sheet from an email: finds the tee sheet table in the attachments (CSV, Excel, HTML) or the email body,
// and returns rows in the shape map.js teeRows() takes: { date, time, course, side, holes, event, golfers: [{ name, mem, mot }] }.
// XLSX (SheetJS) is passed in so this file runs the same in the edge function and in tests.

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 }

// A date anywhere in a piece of text: "12/8/2026", "2026-12-08", "December 8, 2026".
export function findDate(s) {
  const t = String(s || '')
  let m = t.match(/(\d{4})-(\d{1,2})-(\d{1,2})/)
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`
  m = t.match(/\b(\d{1,2})\/(\d{1,2})\/(\d{2,4})\b/)
  if (m) return `${m[3].length === 2 ? '20' + m[3] : m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`
  m = t.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})/i)
  if (m) return `${m[3]}-${String(MONTHS[m[1].toLowerCase()]).padStart(2, '0')}-${m[2].padStart(2, '0')}`
  return null
}

const clean = v => String(v ?? '').replace(/\s+/g, ' ').trim()
const isTime = v => /^\d{1,2}:\d{2}\s*([ap]\.?m?\.?)?$/i.test(clean(v))

// Every table in every file, as arrays of rows, with the text around it for a date.
function tables(XLSX, files, html) {
  const out = []
  const add = (wb, label, around) => {
    for (const n of wb.SheetNames) out.push({ label: `${label}${wb.SheetNames.length > 1 ? ` / ${n}` : ''}`, rows: XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: false, defval: '' }), around })
  }
  for (const f of files) {
    const name = f.name || ''
    if (/\.pdf$/i.test(name)) continue
    try {
      if (/\.csv$/i.test(name)) add(XLSX.read(new TextDecoder().decode(f.bytes), { type: 'string', raw: true }), name, name)
      else if (/\.(xlsx?|html?|xml)$/i.test(name)) add(XLSX.read(f.bytes, { type: 'array', cellDates: false }), name, name)
    } catch { /* not a table we can read */ }
  }
  if (html && /<table/i.test(html)) {
    // Each <table> on its own, so a layout table around the tee sheet doesn't swallow it.
    const parts = html.match(/<table[\s\S]*?<\/table>/gi) || []
    parts.forEach((p, i) => { try { add(XLSX.read(p, { type: 'string' }), `email body table ${i + 1}`, '') } catch { /* skip */ } })
  }
  return out
}

// Header row: has a Time column and at least one player/name column.
function headerAt(rows) {
  for (let i = 0; i < Math.min(rows.length, 30); i++) {
    const h = rows[i].map(clean)
    if (h.some(x => /^(tee\s*)?time$/i.test(x)) && h.some(x => /player|golfer|^name$|member name/i.test(x))) return i
  }
  return -1
}

export function parseTeeSheet(XLSX, { files = [], html = '', subject = '', fallbackDay = null }) {
  let best = null
  for (const t of tables(XLSX, files, html)) {
    const hi = headerAt(t.rows)
    if (hi < 0) continue
    const heads = t.rows[hi].map(clean)
    const above = t.rows.slice(0, hi).flat().join(' ')
    const day = findDate(above) || findDate(t.around) || findDate(subject) || fallbackDay
    const cols = heads.map(h => (
      /^date$/i.test(h) ? 'date' : /^(tee\s*)?time$/i.test(h) ? 'time' : /course/i.test(h) ? 'course'
        : /front|back|^f\/b$|^start$/i.test(h) ? 'side' : /9\/18|holes?/i.test(h) ? 'holes' : /event/i.test(h) ? 'event'
          : /player|golfer|^name$|member name/i.test(h) ? 'player' : /mem(ber)?\s*(#|no|num)/i.test(h) ? 'mem'
            : /transport|mot|cart/i.test(h) ? 'mot' : ''))
    const perRow = cols.filter(c => c === 'player').length
    const rows = []
    let lastTime = ''
    for (const r of t.rows.slice(hi + 1)) {
      const cells = r.map(clean)
      if (!cells.some(Boolean)) continue
      const o = { golfers: [], date: day }
      cols.forEach((c, i) => {
        const v = cells[i] || ''
        if (c === 'player') o.golfers.push({ name: v })
        else if (c === 'mem' && o.golfers.length) o.golfers[o.golfers.length - 1].mem = v
        else if (c === 'mot' && o.golfers.length) o.golfers[o.golfers.length - 1].mot = v
        else if (c === 'date') o.date = findDate(v) || o.date
        else if (c) o[c] = v
      })
      // One-player-per-row sheets leave the time blank on follow-on rows.
      if (!o.time && perRow === 1 && lastTime) o.time = lastTime
      if (!isTime(o.time)) continue
      lastTime = o.time
      rows.push(o)
    }
    // One player per row: group into tee times.
    let grouped = rows
    if (perRow === 1) {
      const m = new Map()
      for (const r of rows) {
        const k = [r.date, r.time, r.course, r.side].join('|')
        if (!m.has(k)) m.set(k, { ...r, golfers: [] })
        m.get(k).golfers.push(...r.golfers)
      }
      grouped = [...m.values()]
    }
    const score = grouped.reduce((s, r) => s + r.golfers.filter(g => g.name).length, 0)
    if (!best || score > best.score) best = { rows: grouped, from: t.label, score, dated: grouped.every(r => r.date) }
  }
  return best || { rows: [], from: null, score: 0, dated: false }
}
