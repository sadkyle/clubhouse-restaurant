import { tablesOf } from './lib/floor.js'
import { tableStatus } from './lib/service.js'

const ST = {
  open: ['#EFF5EB', '#6B9E5A', '#2D5A1E'], reserved: ['#FDF3DC', '#C4831A', '#7A4A00'], sat: ['#FAEAE0', '#B85A28', '#6B2800'],
  dirty: ['#F0E8F3', '#8A4A9E', '#4A1A6A'], blocked: ['#EAE5DE', '#B8A898', '#6A5A4A'],
}

export function FloorMap({ room, state, ctx, types, onTable, highlight = [] }) {
  const closed = !state.open
  const evItems = state.event?.data?.rooms?.[room.key]?.items
  const tables = closed && evItems ? tablesOf(evItems, types) : room.tables
  const pad = 8
  return (
    <svg viewBox={`${-pad} ${-pad} ${room.w + pad * 2} ${room.h + pad * 2}`} style={{ width: '100%', height: '100%' }} role="img" aria-label={`${room.name} floor plan`}>
      <rect x="0" y="0" width={room.w} height={room.h} fill="#fff" stroke="#3a2a1a" strokeWidth="3" rx="2" />
      {room.fixtures.map(f => <Fixture key={f.id} f={f} />)}
      {(closed && evItems ? evItems : room.items).filter(i => i.kind === 'chairs').map(c => <Chairs key={c.id} c={c} />)}
      {tables.map(t => {
        const s = closed ? { status: 'blocked' } : tableStatus(room.key, t.id, { ...ctx, roomOpen: true })
        const [bg, bd, tx] = ST[s.status]
        const hl = highlight.includes(t.id)
        const flags = s.ts?.flags || {}
        const sub = s.res ? s.res.name.split(' ').slice(-1)[0] : t.seats ? `${t.seats} seats` : ''
        const small = t.shape === 'round' ? t.w < 44 : Math.min(t.w, t.h) < 30
        return (
          <g key={t.id} className="tbl" transform={`translate(${t.x} ${t.y})`} onClick={closed ? undefined : () => onTable(t, s)}
            role={closed ? undefined : 'button'} aria-label={`Table ${t.label} ${s.status}`} style={closed ? { cursor: 'default' } : undefined}>
            <g transform={`rotate(${t.rot})`}>
              {t.shape === 'round'
                ? <circle r={t.w / 2} fill={bg} stroke={hl ? '#C9973A' : bd} strokeWidth={hl ? 4 : 2} />
                : <rect x={-t.w / 2} y={-t.h / 2} width={t.w} height={t.h} rx="2" fill={bg} stroke={hl ? '#C9973A' : bd} strokeWidth={hl ? 4 : 2} />}
            </g>
            <text textAnchor="middle" y={sub && !small ? -1 : 4} fontSize={small ? 10 : 12} fontWeight="700" fill={tx} fontFamily="Inter, sans-serif">{t.label}</text>
            {sub && !small && <text textAnchor="middle" y="11" fontSize="8" fill={tx} fontFamily="Inter, sans-serif">{sub.slice(0, 12)}</text>}
            {(flags.bread || flags.wine || flags.touch) && <circle cx={Math.min(t.w, 60) / 2 - 2} cy={-Math.min(t.h, 60) / 2 + 2} r="5" fill="#C9973A" stroke="#fff" strokeWidth="1.5" />}
          </g>
        )
      })}
    </svg>
  )
}

function Fixture({ f }) {
  if (f.kind === 'rect' || f.kind === 'ellipse') {
    const shape = f.kind === 'rect'
      ? <rect x={-f.w / 2} y={-f.h / 2} width={f.w} height={f.h} rx="2" fill="#E9DFCB" stroke="#B8A27F" strokeWidth="1.5" />
      : <ellipse rx={f.w / 2} ry={f.h / 2} fill="#E9DFCB" stroke="#B8A27F" strokeWidth="1.5" />
    return <g transform={`translate(${f.x} ${f.y}) rotate(${f.rot || 0})`}>{shape}</g>
  }
  return null
}

function Chairs({ c }) {
  const n = c.count || 1, pts = []
  for (let i = 0; i < n; i++) {
    const k = n === 1 ? 0.5 : i / (n - 1)
    pts.push([c.x1 + (c.x2 - c.x1) * k, c.y1 + (c.y2 - c.y1) * k])
  }
  return <g>{pts.map(([x, y], i) => <circle key={i} cx={x} cy={y} r="6" fill="#F3EADA" stroke="#B8A27F" strokeWidth="1.2" />)}</g>
}

export const Legend = () => (
  <>
    {['open', 'reserved', 'sat', 'dirty', 'blocked'].map(s => <span key={s} className={`legend st-${s}`}><i />{s[0].toUpperCase() + s.slice(1)}</span>)}
  </>
)
