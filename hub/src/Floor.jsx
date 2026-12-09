// Draws a room the way T's Tables does (same walls, tables, chairs, fixtures, labels),
// with each table's service status shown on the tabletop.
import { tableStatus } from './lib/service.js'
import { fmtShort } from './lib/time.js'
import { roomPath, tinfo, isRound, isSvc, seatSlots, comboChairs, chairCounts, seatNum, fitLabel, textBox, CHAIR_W, CHAIR_D, GAP, WEIGHTS, clamp } from './lib/tdraw.js'

const PAD = 22

export function FloorMap({ room, state, ctx, types, onTable, highlight = [], numbers }) {
  const closed = !state.open
  const evRoom = state.event?.data?.rooms?.[room.key]
  const items = closed && evRoom?.items ? evRoom.items : room.items
  const fixtures = (closed && evRoom?.fixtures?.length ? evRoom.fixtures : room.fixtures) || []
  const stats = { seats: items.filter(i => i.kind === 'table').reduce((a, i) => a + (i.seats ? chairCounts(i).n : 0), 0), tables: items.filter(i => i.kind === 'table').length }
  const order = it => (it.kind === 'table' || it.kind === 'chairs' ? 2 : it.kind === 'text' ? 3 : 1)
  const sorted = [...items].sort((a, b) => order(a) - order(b))
  return (
    <svg className="tmap" viewBox={`${-PAD} ${-PAD} ${room.w + PAD * 2} ${room.h + PAD * 2}`} style={{ width: '100%', height: '100%' }} role="img" aria-label={`${room.name} floor plan`}>
      <defs><pattern id="pstripe" patternUnits="userSpaceOnUse" width="14" height="14" patternTransform="rotate(45)"><rect width="14" height="14" fill="#1E4A8C" /><rect width="7" height="14" fill="#173D75" /></pattern></defs>
      <path className="floor" d={roomPath(room)} />
      <path className="wall" d={roomPath(room)} />
      {fixtures.map(f => <Item key={f.id} it={f} types={types} stats={stats} fixture />)}
      {sorted.map(it => {
        if (it.kind !== 'table') return <Item key={it.id} it={it} types={types} stats={stats} />
        const id = String(it.label || it.id)
        const s = closed || !it.label ? null : tableStatus(room.key, id, { ...ctx, roomOpen: true })
        return <Table key={it.id} t={it} types={types} s={s} hl={highlight.includes(id)} room={room.key} numbers={numbers}
          onClick={s && !isSvc(tinfo(it, types)) ? () => onTable({ id, label: String(it.label) }, s) : undefined} />
      })}
    </svg>
  )
}

function Chair({ x, y, rot, kind }) {
  return (
    <g className="chg" transform={`translate(${x.toFixed(2)} ${y.toFixed(2)}) rotate(${rot.toFixed(2)})`}>
      {kind === 'h' ? <><circle className="chair hi" r="9.5" /><circle className="chairback hiring" r="5.5" /></>
        : kind === 'd' ? <><rect className="chair dec" x={-CHAIR_W * 0.8} y={-CHAIR_D * 0.8} width={CHAIR_W * 1.6} height={CHAIR_D * 1.6} rx="4" /><rect className="chairback dec" x={-CHAIR_W * 0.8} y={-CHAIR_D * 0.8 - 2} width={CHAIR_W * 1.6} height="6" rx="3" /></>
        : <><rect className="chair" x={-CHAIR_W / 2} y={-CHAIR_D / 2} width={CHAIR_W} height={CHAIR_D} rx="3" /><rect className="chairback" x={-CHAIR_W / 2} y={-CHAIR_D / 2 - 1.5} width={CHAIR_W} height="4" rx="2" /></>}
    </g>
  )
}

function Table({ t, types, s, hl, onClick, room, numbers }) {
  const T = tinfo(t, types)
  const svc = isSvc(T)
  const slots = T.seats === 0 && T.name === 'Space' ? [] : T.combo && !t.sides ? comboChairs(t, types) : seatSlots(T, t.seats, t.seatRot, t.sides)
  const cc = chairCounts(t)
  const minD = Math.min(T.w, T.h)
  let fs = clamp(minD * 0.34, 9, 14)
  const fit = fitLabel(svc ? (t.label || T.short) : t.label, t, T, fs), nl = fit.lines.length
  const showSub = false // seat counts stay in T's Tables; the host map shows table numbers only
  fs = fit.fs
  const st = s?.status || ''
  const partial = st === 'sat' && s.res?.status === 'partial'
  const body = { className: 'tbody' + (st ? ` ts-${st}` : '') + (partial ? ' ts-partial' : '') + (hl ? ' hl' : '') }
  // Reserved: party size on top, time below, no number. Sat: number on the top line, second line kept for a note.
  const res = s?.res && (st === 'sat' || st === 'reserved') ? s.res : null
  const booked = !numbers && st === 'reserved' && res
  const tag = res ? res.name.split(' ').slice(-1)[0] : ''
  const pTxt = booked ? String(res.party_size) : '', tTxt = booked ? fmtShort(res.time).replace(/[ap]m$/, '') : ''
  const { fsP, fsT } = booked ? fitBooked(pTxt, tTxt, T, t.rot || 0) : { fsP: 0, fsT: 0 }
  const satTop = st === 'sat' && res
  const tagW = tag.length * 7.6 + 16
  const tagY = (isRound(T) ? T.w / 2 : Math.max(T.w, T.h) / 2) + GAP + CHAIR_D / 2 + 11
  return (
    <g className={'item table' + (svc ? ' svc' : '') + (onClick ? ' live' : '')} onClick={onClick}
      data-tid={onClick && !svc ? String(t.label) : undefined} data-room={onClick && !svc ? room : undefined}
      role={onClick ? 'button' : undefined} tabIndex={onClick ? 0 : undefined} onKeyDown={onClick ? e => (e.key === 'Enter' || e.key === ' ') && onClick() : undefined}
      aria-label={onClick ? `Table ${t.label}, ${st}${res ? `, ${res.name}, ${res.party_size} at ${fmtShort(res.time)}` : ''}` : undefined}>
      <g transform={`translate(${t.x} ${t.y}) rotate(${t.rot || 0})`}>
        {slots.map((sl, i) => (t.cs && t.cs[i] === 'x') ? null : <Chair key={i} {...sl} kind={t.cs && t.cs[i]} />)}
        {T.combo ? t.parts.map((p, i) => {
          const PT = types[p.type]; if (!PT) return null
          return <g key={i} transform={`translate(${p.ox} ${p.oy}) rotate(${p.rot})`}>{isRound(PT) ? <circle {...body} r={PT.w / 2} /> : <rect {...body} x={-PT.w / 2} y={-PT.h / 2} width={PT.w} height={PT.h} rx="4" />}</g>
        }) : isRound(T) ? <circle {...body} r={T.w / 2} /> : <rect {...body} x={-T.w / 2} y={-T.h / 2} width={T.w} height={T.h} rx="4" />}
        {T.merged && !T.combo && (() => {
          let cum = -T.w / 2
          return t.parts.map((p, i) => { cum += p.ext; return i < t.parts.length - 1 ? <line key={i} className="seam" x1={cum} y1={-T.h / 2 + 2} x2={cum} y2={T.h / 2 - 2} /> : null })
        })()}
        <g transform={`rotate(${-(t.rot || 0)})`}>
          {booked ? <>
            <text className="tlabel party" fontSize={fsP} y={-(fsT * GLYPH_H + fsP * LINE_GAP) / 2}>{pTxt}</text>
            <text className="tlabel ttime" fontSize={fsT} y={(fsP * GLYPH_H + fsP * LINE_GAP) / 2}>{tTxt}</text>
          </> : fit.lines.map((ln, i) => <text key={i} className={'tlabel' + (svc ? '' : ' num') + (partial ? ' onpartial' : '')} fontSize={fs} y={satTop ? -fs * 0.6 : nl > 1 ? (i - (nl - 1) / 2) * fs * 1.15 : (showSub ? -fs * 0.35 : 0)}>{ln}</text>)}
          {showSub && <text className="tseats" fontSize={fs * (minD < 40 ? 0.52 : 0.62)} y={fs * (minD < 40 ? 0.7 : 0.75)}>{seatNum(cc.n, cc.hc)}</text>}
        </g>
      </g>
      {tag && (
        <g transform={`translate(${t.x} ${t.y + tagY})`}>
          <rect className={`gbr ts-${st}`} x={-tagW / 2} y="-11" width={tagW} height="22" rx="3" />
          <text className="gbt" textAnchor="middle" fontSize="13" y="0.5">{tag}</text>
        </g>
      )}
    </g>
  )
}

// Party size over time, sized as large as fits inside the table outline at its rotation.
// The text stays upright on screen, so its box is checked against the rotated table shape.
const GLYPH_H = 0.76, LINE_GAP = 0.34, TIME_RATIO = 0.74
const P_CHAR = 0.64, T_CHAR = 0.56
export function fitBooked(pTxt, tTxt, T, rotDeg) {
  const th = (rotDeg * Math.PI) / 180, c = Math.abs(Math.cos(th)), s = Math.abs(Math.sin(th))
  // Does an upright box (bw x bh) fit inside the table at its rotation?
  const fits = (bw, bh) => isRound(T)
    ? Math.hypot(bw, bh) <= T.w * 0.86
    : bw * c + bh * s <= T.w - 6 && bw * s + bh * c <= T.h - 6
  const box = (fp, ft) => [Math.max(pTxt.length * P_CHAR * fp, tTxt.length * T_CHAR * ft), (GLYPH_H + LINE_GAP) * fp + GLYPH_H * ft]
  // Largest size with the time at its usual share of the party size.
  let lo = 0, hi = 60
  for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; if (fits(...box(m, m * TIME_RATIO))) lo = m; else hi = m }
  let fsP = lo
  const fsT = fsP * TIME_RATIO
  // The time line usually sets the width; the party size takes up any room left over.
  lo = fsP; hi = fsP * 1.6
  for (let i = 0; i < 20; i++) { const m = (lo + hi) / 2; if (fits(...box(m, fsT))) lo = m; else hi = m }
  fsP = lo
  return { fsP: clamp(fsP, 5, 44), fsT: clamp(fsT, 4, 30) }
}

function Item({ it, types, stats, fixture }) {
  const cls = fixture ? ' fixture' : ''
  if (it.kind === 'rect' || it.kind === 'ellipse') {
    const c = 'shp fill-' + (it.fill || 'gray')
    return (
      <g className={'item shape' + cls} transform={`translate(${it.x} ${it.y}) rotate(${it.rot || 0})`}>
        {it.kind === 'rect' ? <rect className={c} x={-it.w / 2} y={-it.h / 2} width={it.w} height={it.h} rx="2" /> : <ellipse className={c} rx={it.w / 2} ry={it.h / 2} />}
      </g>
    )
  }
  if (it.kind === 'line') return <g className={'item line' + cls}><line className="lnvis" x1={it.x1} y1={it.y1} x2={it.x2} y2={it.y2} strokeWidth={WEIGHTS[it.weight] || 6} strokeLinecap="round" /></g>
  if (it.kind === 'chairs') {
    const dx = it.x2 - it.x1, dy = it.y2 - it.y1, len = Math.hypot(dx, dy) || 1, f = it.flip ? -1 : 1
    const nx = -dy / len * f, ny = dx / len * f
    const rot = Math.atan2(ny, nx) * 180 / Math.PI + 90
    return <g className={'item chairs' + cls}>{Array.from({ length: it.count || 0 }, (_, i) => { const k = (i + 0.5) / it.count; return <Chair key={i} x={it.x1 + dx * k} y={it.y1 + dy * k} rot={rot} kind={it.ctype} /> })}</g>
  }
  if (it.kind === 'text') {
    const b = textBox(it, stats)
    return (
      <g className={'item txt' + cls} transform={`translate(${it.x} ${it.y}) rotate(${it.rot || 0})`}>
        {it.fill && it.fill !== 'none' && <rect className={'tfill fill-' + it.fill} x={-b.w / 2} y={-b.h / 2} width={b.w} height={b.h} rx={b.fs * 0.2} />}
        {b.lines.map((l, i) => <text key={i} className={'tx' + (it.bold ? ' b' : '')} fontSize={b.fs} y={((i - (b.lines.length - 1) / 2) * b.fs * 1.25).toFixed(2)}>{l || ' '}</text>)}
      </g>
    )
  }
  if (it.kind === 'table') return <Table t={it} types={types} s={null} hl={false} />
  return null
}

export const Legend = () => (
  <>
    {['open', 'reserved', 'sat', 'dirty', 'blocked'].map(s => <span key={s} className={`legend st-${s}`}><i />{s[0].toUpperCase() + s.slice(1)}</span>)}
  </>
)
