import { useRef, useState } from 'react'
import { fmtTime, dayFlag } from './lib/time.js'
import { lastFirst } from './lib/names.js'
import { occasionLabel, fullName } from './lib/rules.js'
import { can, tableText } from './lib/service.js'


// v10 list categories.
const GROUPS = [
  { key: 'waitlist', label: 'Wait list', st: ['waitlist'], open: true, accent: '#5C52A0' },
  { key: 'reserved', label: 'Reservations', st: ['reserved', 'partial'], open: true, always: true, accent: '#7B3418' },
  { key: 'seated', label: 'Seated', st: ['seated'], open: false, accent: '#B85A28' },
  { key: 'finished', label: 'Finished', st: ['finished'], open: false, accent: '#8A4A9E' },
  { key: 'gone', label: 'Cancelled / No show', st: ['cancelled', 'no_show'], open: false, accent: '#9A8878' },
]

const lf = n => lastFirst(n) || '—'
const srvShort = s => { const p = (s?.name || '').trim().split(/\s+/); return p.length >= 2 ? `${p[0]} ${p[1][0]}.` : p[0] }

// People attached to a reservation (diners plus the account holder).
export function partyPeople(r, diners, people) {
  const ids = new Set(diners.filter(d => d.reservation_id === r.id).map(d => d.person_id).filter(Boolean))
  if (r.account_id) ids.add(r.account_id)
  return [...ids].map(id => people[id]).filter(Boolean)
}

// v10's line-one markers: allergy, birthday, anniversary, alert, note.
function markers(r, ppl, date, personal) {
  const out = []
  const allergens = [...new Set(ppl.flatMap(p => p.allergens || []))]
  if (allergens.length) out.push({ cls: 'mk-allergy', title: 'Allergy: ' + allergens.join(', ') })
  for (const p of ppl) {
    const b = dayFlag(p.birthday, date), a = dayFlag(p.anniversary, date)
    if (b) out.push({ cls: 'mk-bday' + (b === 'today' ? ' today' : ''), title: `${p.first_name}'s birthday ${b === 'today' ? 'today' : b}` })
    if (a) out.push({ cls: 'mk-anniv' + (a === 'today' ? ' today' : ''), title: `Anniversary ${a === 'today' ? 'today' : a}` })
    if (personal && p.alert) out.push({ cls: 'mk-alert', title: `Alert: ${p.alert}` })
  }
  if (r._over) out.push({ cls: 'mk-over', title: r._over })
  if (r.occasion || r.occasion_note) out.push({ cls: 'mk-occ', title: occasionLabel(r) })
  if (r.notes) out.push({ cls: 'mk-note', title: r.notes })
  return out
}

export function ResPill({ role, r, diners, people, rooms, serverOf, date, tableState, onOpen, onQuick, focusId, onFocus, onAct, onDrop }) {
  const list = diners.filter(d => d.reservation_id === r.id)
  const live = d => (d.person_id && people[d.person_id] ? fullName(people[d.person_id]) : d.name)
  const names = list.length ? list.map(d => (d.person_id ? lf(live(d)) : d.name)) : [lf(r.account_id && people[r.account_id] ? fullName(people[r.account_id]) : r.name)]
  const nameAllergy = list.length ? list.map(d => people[d.person_id]?.allergens || []) : [people[r.account_id]?.allergens || []]
  const ppl = partyPeople(r, diners, people)
  const mks = markers(r, ppl, date, can(role, 'personal'))
  const room = rooms.find(x => x.key === r.room)
  const srv = serverOf(r)
  const isWait = r.status === 'waitlist'
  const isSeated = r.status === 'seated' || r.status === 'partial'
  const quick = (e, a) => { e.stopPropagation(); onQuick(r, a) }
  const open = focusId === r.id
  const drag = useTableDrag(r, onDrop)
  const st = r.status, waiting = st === 'reserved' || st === 'waitlist'
  const acts = !onAct ? [] : [
    waiting && !r.arrival && ['arrived', 'Arrived'],
    waiting && ['seat', 'Seat', 'primary'],
    st === 'partial' && ['rest', 'Seat the rest', 'primary'],
    (st === 'partial' || st === 'seated') && ['finish', 'Finished', 'finish'],
    ['details', 'Details'],
  ].filter(Boolean)
  return (
    <div className={`pill st-${r.status}` + (r.arrival && ['reserved', 'waitlist'].includes(r.status) ? ' arr' : '') + (open ? ' focus' : '')} data-res={r.id}>
      <button className="pillmain" onClick={() => (drag.wasDrag() ? null : onFocus ? onFocus(open ? null : r) : onOpen(r))} {...drag.handlers}>
        <div className="l">
          <div className="line1">
            <span className="ptime">{isWait ? 'Wait list' : fmtTime(r.time)}</span>
            <span className="bar">|</span>
            <span className="pparty">{r.status === 'partial' ? `${r.arrived}/${r.party_size}p` : `${r.party_size}p`}</span>
            {mks.length > 0 && <><span className="bar">|</span><span className="mks">{mks.map((m, i) => <i key={i} className={m.cls} title={m.title} aria-label={m.title} />)}</span></>}
          </div>
          {r.arrival && ['reserved', 'waitlist'].includes(r.status) && (
            <div className="arrtag">{r.arrival === 'partial' ? `${r.arrived} of ${r.party_size} here` : 'Arrived'}{r.waiting_at ? ` · ${r.waiting_at}` : ''}</div>
          )}
          {r.event_name && <div className="evline">{r.event_name}</div>}
          {names.map((n, i) => <div className="nm" key={i}>{n}{nameAllergy[i]?.length > 0 && <span className="nmall">{nameAllergy[i].join(', ')}</span>}</div>)}
        </div>
        <div className="r">
          {r.status === 'partial' && <span className="ptag partial">Partial</span>}
          <div className={'tbox' + (r.tables.length ? '' : ' none')}>{r.tables.length ? tableText(r).replace(/ \+ /g, '+') : '—'}</div>
          <div className="area"><span>{room?.name || r.ft_location || (isWait ? 'Any' : '—')}</span><span className="bar">|</span><span>{srv ? srvShort(srv) : '—'}</span></div>
        </div>
      </button>
      {open && acts.length > 0 && (
        <div className="pillacts">
          {acts.map(([k, l, c]) => <button key={k} className={'btn' + (c ? ' ' + c : '')} onClick={() => onAct(r, k)}>{l}</button>)}
        </div>
      )}
      {isWait && !open && (
        <div className="quick">
          {isWait && <><button onClick={e => quick(e, 'reserve')}>Reserve</button><button onClick={e => quick(e, 'seat')}>Seat now</button></>}
        </div>
      )}
    </div>
  )
}

// Drag a pill onto a floor table. Mouse: press and move. Touch: hold, then move.
function useTableDrag(r, onDrop) {
  const st = useRef(null)
  const moved = useRef(false)
  const findTable = (x, y) => document.elementFromPoint(x, y)?.closest?.('.floorwrap [data-tid]')
  const begin = (x, y) => {
    const g = document.createElement('div')
    g.className = 'dragghost'; g.textContent = `${lastFirst(r.name)} · ${r.party_size}`
    document.body.appendChild(g); document.body.classList.add('dragging')
    st.current.ghost = g; moved.current = true; place(x, y)
  }
  const place = (x, y) => {
    const s = st.current
    s.ghost.style.left = x + 'px'; s.ghost.style.top = y + 'px'
    const t = findTable(x, y)
    if (s.over !== t) { s.over?.classList.remove('dropon'); t?.classList.add('dropon'); s.over = t }
  }
  const end = (x, y) => {
    const s = st.current; st.current = null
    if (!s) return
    clearTimeout(s.timer)
    if (s.ghost) {
      s.ghost.remove(); document.body.classList.remove('dragging'); s.over?.classList.remove('dropon')
      const t = findTable(x, y)
      if (t) onDrop(r, t.dataset.room, t.dataset.tid)
      setTimeout(() => { moved.current = false }, 0)
    }
  }
  if (!onDrop) return { handlers: {}, wasDrag: () => false }
  const handlers = {
    onPointerDown: e => {
      if (e.button) return
      moved.current = false
      const touch = e.pointerType !== 'mouse'
      st.current = { x: e.clientX, y: e.clientY, touch, id: e.pointerId }
      if (touch) st.current.timer = setTimeout(() => { if (st.current) { st.current.armed = true; begin(st.current.x, st.current.y); navigator.vibrate?.(15) } }, 380)
      const mv = ev => {
        const s = st.current; if (!s) return
        if (s.ghost) { ev.preventDefault?.(); return place(ev.clientX ?? ev.touches?.[0]?.clientX, ev.clientY ?? ev.touches?.[0]?.clientY) }
        const cx = ev.clientX ?? ev.touches?.[0]?.clientX, cy = ev.clientY ?? ev.touches?.[0]?.clientY
        if (Math.hypot(cx - s.x, cy - s.y) > 8) { if (s.touch) { clearTimeout(s.timer); st.current = null } else begin(cx, cy) }
      }
      const up = ev => {
        const c = ev.changedTouches?.[0]
        end(ev.clientX ?? c?.clientX, ev.clientY ?? c?.clientY)
        window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', cancel)
        window.removeEventListener('touchmove', tmv); window.removeEventListener('touchend', up)
      }
      const cancel = ev => { if (!st.current?.ghost) up(ev) }
      const tmv = ev => { if (st.current?.ghost) { ev.preventDefault(); mv(ev) } }
      window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', cancel)
      if (touch) { window.addEventListener('touchmove', tmv, { passive: false }); window.addEventListener('touchend', up) }
    },
    onContextMenu: e => { if (st.current) e.preventDefault() },
  }
  return { handlers, wasDrag: () => moved.current }
}

export function ResList({ reservations, onAdd, ...p }) {
  const [open, setOpen] = useState(() => Object.fromEntries(GROUPS.map(g => [g.key, g.open])))
  return (
    <div className="listscroll">
      {onAdd && <button className="addwait" onClick={onAdd}>+ Add</button>}
      {GROUPS.map(g => {
        const list = reservations.filter(r => g.st.includes(r.status)).sort((a, b) => a.time.localeCompare(b.time))
        if (!list.length && !g.always) return null
        return (
          <div className="group" key={g.key}>
            <button className="grouphd" onClick={() => setOpen({ ...open, [g.key]: !open[g.key] })} aria-expanded={open[g.key]}>
              <span className="acc" style={{ background: g.accent }} />{g.label}
              {list.length > 0 && <span className="cnt" style={{ background: g.accent }}>{list.length}</span>}
              <span className={'caret' + (open[g.key] ? ' on' : '')}>›</span>
            </button>
            {open[g.key] && (list.length ? list.map(r => <ResPill key={r.id} r={r} {...p} />) : <div className="emptycard">No reservations</div>)}
          </div>
        )
      })}
    </div>
  )
}

