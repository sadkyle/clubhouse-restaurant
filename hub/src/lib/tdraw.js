// Geometry ported from T's Tables (floorplans/index.html) so both tools draw the same room the same way.
export const CHAIR_W = 18, CHAIR_D = 14, GAP = 9, CHAIR_PITCH = 20
export const WEIGHTS = { 1: 3, 2: 6, 3: 12 }
export const TSIZE = { s: 10, m: 14, l: 22, xl: 34 }

const rad = d => d * Math.PI / 180
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))
export const rotVec = (x, y, deg) => { const c = Math.cos(rad(deg)), s = Math.sin(rad(deg)); return { x: x * c - y * s, y: x * s + y * c } }
export const isRound = T => T.shape === 'round'
export const isSvc = T => T.group === 'service'

export function roomPts(R) {
  if (R.poly) return R.poly.map(q => [q[0], q[1]])
  const W = R.w, H = R.h, c = R.cuts || {}, { nw, ne, sw, se } = c, p = []
  if (nw) p.push([nw.w, 0]); else p.push([0, 0])
  if (ne) p.push([W - ne.w, 0], [W - ne.w, ne.h], [W, ne.h]); else p.push([W, 0])
  if (se) p.push([W, H - se.h], [W - se.w, H - se.h], [W - se.w, H]); else p.push([W, H])
  if (sw) p.push([sw.w, H], [sw.w, H - sw.h], [0, H - sw.h]); else p.push([0, H])
  if (nw) p.push([0, nw.h], [nw.w, nw.h])
  return p
}
export function roomPath(R) {
  const p = roomPts(R), rr = R.rr || 0, n = p.length
  if (!(rr > 0)) return 'M' + p.map(a => a[0] + ' ' + a[1]).join('L') + 'Z'
  let d = ''
  for (let i = 0; i < n; i++) {
    const a = p[(i + n - 1) % n], b = p[i], c = p[(i + 1) % n]
    const l1 = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, l2 = Math.hypot(c[0] - b[0], c[1] - b[1]) || 1, r = Math.min(rr, l1 / 2, l2 / 2)
    const sx = b[0] + (a[0] - b[0]) * r / l1, sy = b[1] + (a[1] - b[1]) * r / l1, ex = b[0] + (c[0] - b[0]) * r / l2, ey = b[1] + (c[1] - b[1]) * r / l2
    d += (i ? 'L' : 'M') + sx + ' ' + sy + 'Q' + b[0] + ' ' + b[1] + ' ' + ex + ' ' + ey
  }
  return d + 'Z'
}

function sideCounts(T, n, sides) {
  const c = { top: 0, right: 0, bottom: 0, left: 0 }
  if (sides) { Object.keys(c).forEach(k => { c[k] = Math.max(0, Math.round(+sides[k] || 0)) }); return c }
  const longH = T.w >= T.h
  const caps = { top: Math.floor(T.w / CHAIR_PITCH), bottom: Math.floor(T.w / CHAIR_PITCH), left: Math.floor(T.h / CHAIR_PITCH), right: Math.floor(T.h / CHAIR_PITCH) }
  const order = (longH && !T.endsFirst) ? [['top', 'bottom'], ['left', 'right']] : [['left', 'right'], ['top', 'bottom']]
  let rem = n
  for (let pass = 0; pass < 2; pass++) {
    order.forEach(pair => {
      let prog = true
      while (rem > 0 && prog) {
        prog = false
        pair.forEach(s => { if (rem > 0 && (pass ? true : c[s] < caps[s])) { c[s]++; rem--; prog = true } })
      }
    })
  }
  return c
}
export function seatSlots(T, n, seatRot, sides) {
  const out = []
  if (isRound(T)) {
    if (n <= 0) return out
    const R = T.w / 2 + GAP
    for (let i = 0; i < n; i++) {
      const a = -Math.PI / 2 + i * 2 * Math.PI / n + rad(seatRot || 0)
      out.push({ x: R * Math.cos(a), y: R * Math.sin(a), rot: a * 180 / Math.PI + 90 })
    }
    return out
  }
  if (n <= 0 && !sides) return out
  const hw = T.w / 2, hh = T.h / 2, c = sideCounts(T, n, sides)
  for (let i = 0; i < c.top; i++) out.push({ x: -hw + (i + 0.5) * T.w / c.top, y: -hh - GAP, rot: 0 })
  for (let i = 0; i < c.right; i++) out.push({ x: hw + GAP, y: -hh + (i + 0.5) * T.h / c.right, rot: 90 })
  for (let i = 0; i < c.bottom; i++) out.push({ x: hw - (i + 0.5) * T.w / c.bottom, y: hh + GAP, rot: 180 })
  for (let i = 0; i < c.left; i++) out.push({ x: -hw - GAP, y: hh - (i + 0.5) * T.h / c.left, rot: 270 })
  return out
}
function geoMax(T) {
  if (isRound(T)) return Math.min(16, Math.floor(2 * Math.PI * (T.w / 2 + GAP) / 21))
  const L = Math.max(T.w, T.h), S0 = Math.min(T.w, T.h)
  return 2 * Math.floor(L / CHAIR_PITCH) + 2 * Math.floor(S0 / CHAIR_PITCH)
}
function partShape(T, x, y, rot) {
  if (isRound(T)) return { c: true, x, y, r: T.w / 2 }
  return { c: false, pts: [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(k => { const v = rotVec(k[0] * T.w / 2, k[1] * T.h / 2, rot); return { x: x + v.x, y: y + v.y } }) }
}
function comboCalc(it, TYPES) {
  let minx = Infinity, maxx = -Infinity, miny = Infinity, maxy = -Infinity
  it.parts.forEach(p => {
    const T = TYPES[p.type]; if (!T) return
    const sh = partShape(T, p.ox, p.oy, p.rot)
    const pts = sh.c ? [{ x: p.ox - sh.r, y: p.oy - sh.r }, { x: p.ox + sh.r, y: p.oy + sh.r }] : sh.pts
    pts.forEach(q => { minx = Math.min(minx, q.x); maxx = Math.max(maxx, q.x); miny = Math.min(miny, q.y); maxy = Math.max(maxy, q.y) })
  })
  const all = []
  it.parts.forEach((p, pi) => {
    const T = TYPES[p.type]; if (!T) return
    seatSlots(T, geoMax(T), p.seatRot || 0).forEach(sl => {
      const v = rotVec(sl.x, sl.y, p.rot), px = p.ox + v.x, py = p.oy + v.y
      let inside = false
      it.parts.forEach((q, qi) => {
        if (qi === pi || inside) return
        const QT = TYPES[q.type]; if (!QT) return
        const u = rotVec(px - q.ox, py - q.oy, -q.rot)
        if (isRound(QT) ? Math.hypot(u.x, u.y) < QT.w / 2 + 4 : (Math.abs(u.x) < QT.w / 2 + 4 && Math.abs(u.y) < QT.h / 2 + 4)) inside = true
      })
      if (inside) return
      for (const a of all) if (Math.hypot(a.x - px, a.y - py) < 12) return
      all.push({ x: px, y: py, rot: sl.rot + p.rot })
    })
  })
  return { w: Math.max(12, maxx - minx), h: Math.max(12, maxy - miny), slots: all }
}
export function comboChairs(it, TYPES) {
  const all = comboCalc(it, TYPES).slots, n = Math.min(it.seats, all.length), out = []
  for (let i = 0; i < n; i++) out.push(all[Math.floor((i + 0.5) * all.length / n)])
  return out
}

// Table type info, including merged and combined tables.
export function tinfo(it, TYPES) {
  if (it.type === 'combo') { const cg = comboCalc(it, TYPES); return { name: 'Merged table', group: it.svc ? 'service' : 'dining', shape: 'rect', w: cg.w, h: cg.h, seats: 0, short: Math.round(Math.max(cg.w, cg.h) / 12) + "'", merged: true, combo: true } }
  if (it.type === 'merged') return { name: 'Merged table', group: it.svc ? 'service' : 'dining', shape: 'rect', w: it.w, h: it.h, seats: 0, short: Math.round(it.w / 12) + "'", merged: true }
  return TYPES[it.type] || { name: 'Table', shape: 'rect', w: 36, h: 36, seats: it.seats || 0 }
}

export function chairCounts(t) {
  let hc = 0, dc = 0, hid = 0
  const cs = t.cs || {}
  Object.keys(cs).forEach(k => { if (+k < t.seats) { if (cs[k] === 'h') hc++; else if (cs[k] === 'd') dc++; else if (cs[k] === 'x') hid++ } })
  return { n: t.seats - (t.dcNo ? dc : 0) - (t.hdNo ? hid : 0) - (t.hcNo ? hc : 0), hc: t.hcNo ? 0 : hc }
}
export const seatNum = (n, hc) => (hc > 0 ? (n - hc) + ' + ' + hc + ' HC' : String(n))

function wrapPara(p, maxCh, soft) {
  const out = []; let line = ''
  p.split(/\s+/).filter(Boolean).forEach(w0 => {
    let w = w0
    while (!soft && w.length > maxCh) { if (line) { out.push(line); line = '' } out.push(w.slice(0, maxCh)); w = w.slice(maxCh) }
    const t = line ? line + ' ' + w : w
    if (line && t.length > maxCh) { out.push(line); line = w } else line = t
  })
  if (line || !out.length) out.push(line)
  return out
}
export const wrapLinesTxt = (str, maxCh, soft) => String(str).split('\n').flatMap(p => wrapPara(p, maxCh, soft))

function labelAvail(t, T) {
  const minD = Math.min(T.w, T.h)
  if (isRound(T)) return { w: T.w * 0.74, h: T.w * 0.62 }
  const r = (((t.rot || 0) % 180) + 180) % 180
  let w, h
  if (r < 22.5 || r > 157.5) { w = T.w; h = T.h } else if (Math.abs(r - 90) < 22.5) { w = T.h; h = T.w } else { w = minD; h = minD }
  return { w: Math.max(8, w - 6), h: Math.max(8, h - 4) }
}
export function fitLabel(raw, t, T, fsMax) {
  raw = String(raw == null ? '' : raw)
  if (!raw) return { fs: fsMax, lines: [], over: [] }
  if (raw.length <= 5 && raw.indexOf('\n') < 0) return { fs: fsMax, lines: [raw], over: [] }
  const av = labelAvail(t, T)
  let fs = fsMax, lines, maxL
  for (;;) {
    lines = wrapLinesTxt(raw, Math.max(1, Math.floor(av.w / (fs * 0.6))), true)
    maxL = Math.max(1, Math.floor(av.h / (fs * 1.15)))
    const wide = Math.max(...lines.map(l => l.length)) * fs * 0.6 > av.w * 1.05
    if (lines.length <= maxL && !wide) return { fs, lines, over: [] }
    if (fs <= 7) break
    fs = Math.max(7, fs - 0.5)
  }
  let k = 0
  while (k < lines.length && k < maxL && lines[k].length * fs * 0.6 <= av.w * 1.05) k++
  return { fs, lines: lines.slice(0, k), over: lines.slice(k) }
}
export function textBox(it, stats) {
  const txt = String(it.text || '').replace(/\{seats\}/g, stats.seats).replace(/\{tables\}/g, stats.tables)
  const fs = it.fs || TSIZE[it.size] || 14
  if (it.bw > 0 && it.bh > 0) return { fs, lines: wrapLinesTxt(txt, Math.max(1, Math.floor((it.bw - fs * 0.7) / (fs * 0.58)))), w: it.bw, h: it.bh }
  const lines = txt.split('\n'), chars = Math.max(...lines.map(l => l.length))
  return { fs, lines, w: Math.max(fs * 1.6, chars * fs * 0.58) + fs * 0.7, h: lines.length * fs * 1.25 + fs * 0.5 }
}
export { clamp }
