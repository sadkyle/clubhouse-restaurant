import { useEffect, useRef, useState } from 'react'
import { Sheet } from './ui.jsx'
import { fromMin, toMin, fmtTime, isClock24 } from './lib/time.js'

/* Time wheel: hour (loops), minute in 15s, AM/PM, or hour 0–23 with the 24-hour clock. Touch, mouse drag, wheel, keys. */
const ITEM = 44
const H12 = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]
const H24 = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'))
const MINS = ['00', '15', '30', '45']
const HALVES = ['AM', 'PM']

export function TimeWheel({ value, onChange }) {
  const c24 = isClock24()
  const m = toMin(value)
  const h24 = Math.floor(m / 60)
  const mi = Math.min(3, Math.round((m % 60) / 15))
  const ai = h24 < 12 ? 0 : 1
  const hi = c24 ? h24 : (h24 + 11) % 12
  const setH = i => onChange(fromMin((c24 ? i : (H12[i] % 12) + ai * 12) * 60 + Number(MINS[mi])))
  const setM = i => onChange(fromMin(h24 * 60 + Number(MINS[i])))
  const setA = i => onChange(fromMin(((h24 % 12) + i * 12) * 60 + Number(MINS[mi])))
  return (
    <div className="wheel" role="group" aria-label="Time">
      <WheelCol label="Hour" items={c24 ? H24 : H12} index={hi} onIndex={setH} loop />
      <span className="wheelsep">:</span>
      <WheelCol label="Minute" items={MINS} index={mi} onIndex={setM} />
      {!c24 && <WheelCol label="AM or PM" items={HALVES} index={ai} onIndex={setA} />}
      <i className="wheelband" />
    </div>
  )
}

const mod = (a, n) => ((a % n) + n) % n

function WheelCol({ items, index, onIndex, label, loop }) {
  const n = items.length
  const copies = loop ? 9 : 1, mid = loop ? 4 : 0
  const list = loop ? Array.from({ length: n * copies }, (_, p) => items[p % n]) : items
  const ref = useRef(null)
  const timer = useRef(null)
  const first = useRef(true)
  const drag = useRef(null)
  const latest = useRef({ index, onIndex })
  latest.current = { index, onIndex }

  const posOf = el => Math.round(el.scrollTop / ITEM)
  const nearest = (p0, i) => {
    if (!loop) return i
    const base = p0 - mod(p0, n) + i
    return [base - n, base, base + n].reduce((a, b) => (Math.abs(b - p0) < Math.abs(a - p0) ? b : a))
  }
  useEffect(() => {
    const el = ref.current
    if (!el) return
    if (first.current) { el.scrollTop = (mid * n + index) * ITEM; first.current = false; return }
    const p0 = posOf(el)
    if (mod(p0, n) === index && !drag.current) return
    if (drag.current) return
    el.scrollTo({ top: nearest(p0, index) * ITEM, behavior: 'smooth' })
  }, [index]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => clearTimeout(timer.current), [])

  const settle = () => {
    const el = ref.current
    if (!el || drag.current) return
    const p = Math.max(0, Math.min(list.length - 1, posOf(el)))
    const i = mod(p, n)
    if (loop && Math.abs(Math.floor(p / n) - mid) > 2) el.scrollTop = (mid * n + i) * ITEM
    if (i !== latest.current.index) latest.current.onIndex(i)
  }
  const onScroll = () => { clearTimeout(timer.current); timer.current = setTimeout(settle, 110) }
  const onKey = e => {
    const step = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0
    if (!step) return
    e.preventDefault()
    const i = index + step
    if (loop) onIndex(mod(i, n)); else if (i >= 0 && i < n) onIndex(i)
  }
  // Press and drag with a mouse (touch already scrolls natively).
  const down = e => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return
    const el = ref.current
    drag.current = { y: e.clientY, top: el.scrollTop, moved: false, id: e.pointerId }
  }
  const move = e => {
    const d = drag.current
    if (!d) return
    const dy = e.clientY - d.y
    if (!d.moved && Math.abs(dy) > 3) { d.moved = true; ref.current.style.scrollSnapType = 'none'; ref.current.setPointerCapture?.(d.id) }
    if (d.moved) ref.current.scrollTop = d.top - dy
  }
  const up = () => {
    const d = drag.current
    if (!d) return
    const el = ref.current
    drag.current = null
    el.style.scrollSnapType = ''
    if (d.moved) { el.scrollTo({ top: posOf(el) * ITEM, behavior: 'smooth' }); clickBlock.current = true; setTimeout(() => { clickBlock.current = false }, 0) }
    onScroll()
  }
  const clickBlock = useRef(false)
  const tap = p => {
    if (clickBlock.current) return
    ref.current.scrollTo({ top: p * ITEM, behavior: 'smooth' })
    if (!loop) onIndex(p)
  }
  return (
    <div className="wheelcol" ref={ref} onScroll={onScroll} onKeyDown={onKey} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
      tabIndex={0} role="listbox" aria-label={label}>
      {list.map((it, p) => (
        <div key={p} role="option" aria-selected={mod(p, n) === index} className={'wheelitem' + (mod(p, n) === index ? ' on' : '')} onClick={() => tap(p)}>{it}</div>
      ))}
    </div>
  )
}

// A small time button that opens the wheel. Empty means no time set.
export function TimeField({ label, value, onChange, fallback = '12:00' }) {
  const [open, setOpen] = useState(false)
  const [v, setV] = useState(value || fallback)
  const show = () => { setV(snap(value || fallback)); setOpen(true) }
  return (
    <>
      <button type="button" className={'timefield' + (value ? '' : ' empty')} aria-label={label} onClick={show}>{value ? fmtTime(value) : 'None'}</button>
      {open && (
        <Sheet title={label} onClose={() => setOpen(false)}
          footer={<>
            {value && <button className="btn" style={{ marginRight: 'auto' }} onClick={() => { onChange(''); setOpen(false) }}>Clear</button>}
            <button className="btn" onClick={() => setOpen(false)}>Cancel</button>
            <button className="btn primary" onClick={() => { onChange(v); setOpen(false) }}>Done</button>
          </>}>
          <div className="timesheet"><TimeWheel value={v} onChange={setV} /></div>
        </Sheet>
      )}
    </>
  )
}

const snap = t => fromMin(Math.round(toMin(t) / 15) * 15 % 1440)
