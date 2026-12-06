import { useEffect, useLayoutEffect, useRef, useState } from 'react'

// Every room's floor plan on one strip. Drag or swipe sideways to slide to the next room;
// the strip wraps (last room to first) using a copy of each end room as a landing slide.
const DRAG_START = 10      // px before a press counts as a drag
const FLIP = 0.18          // share of the width to drag before it moves to the next room
const SPEED = 280          // ms per slide

export function RoomTrack({ rooms, index, onIndex, render }) {
  const n = rooms.length
  const box = useRef(null)
  const strip = useRef(null)
  const drag = useRef(null)
  const swallow = useRef(false)
  const [pos, setPos] = useState(index + 1)   // position in the strip, which has a copy at each end
  const [anim, setAnim] = useState(false)
  const [dx, setDx] = useState(0)

  // Outside changes (tab tap, reservation focus) slide to that room.
  const last = useRef(index)
  useEffect(() => {
    if (index === last.current) return
    const prev = last.current
    last.current = index
    if (drag.current?.moved) return
    // A step from last to first (or back) takes the short way round through the copy.
    let to = index + 1
    if (n > 2 && prev === n - 1 && index === 0) to = n + 1
    if (n > 2 && prev === 0 && index === n - 1) to = 0
    setAnim(true); setPos(to)
  }, [index, n])

  // Landing on a copy: jump to the real slide with no animation.
  const settle = () => {
    setAnim(false)
    setPos(p => (p === 0 ? n : p === n + 1 ? 1 : p))
  }
  useLayoutEffect(() => { if (!anim && strip.current) void strip.current.offsetWidth }, [anim])

  const width = () => box.current?.clientWidth || 1
  const down = e => {
    if (n < 2 || e.button > 0) return
    if (e.target.closest('button, input, select, .shutcard')) return
    drag.current = { x: e.clientX, y: e.clientY, id: e.pointerId, moved: false }
  }
  const move = e => {
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    const mx = e.clientX - d.x, my = e.clientY - d.y
    if (!d.moved) {
      if (Math.abs(mx) < DRAG_START) return
      if (Math.abs(my) > Math.abs(mx)) { drag.current = null; return }
      d.moved = true
      if (pos === 0 || pos === n + 1) settle()
      setAnim(false)
      e.currentTarget.setPointerCapture?.(e.pointerId)
    }
    setDx(mx)
  }
  const up = e => {
    const d = drag.current
    drag.current = null
    if (!d || !d.moved) return
    swallow.current = true
    setTimeout(() => { swallow.current = false }, 0)
    const share = (e.clientX - d.x) / width()
    setDx(0); setAnim(true)
    if (Math.abs(share) < FLIP) return
    const step = share < 0 ? 1 : -1
    const to = pos + step
    setPos(to)
    const real = (to - 1 + n) % n
    last.current = real
    onIndex(real)
  }
  const cancel = () => { drag.current = null; setDx(0); setAnim(true) }

  if (!n) return null
  const slides = n > 1 ? [rooms[n - 1], ...rooms, rooms[0]] : [rooms[0]]
  const at = n > 1 ? pos : 0
  return (
    <div className="track" ref={box} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={cancel}
      onClickCapture={e => { if (swallow.current) { e.stopPropagation(); e.preventDefault() } }}>
      <div ref={strip} className={'trackstrip' + (anim ? ' anim' : '')} style={{ transform: `translateX(calc(${-at * 100}% + ${dx}px))`, '--speed': SPEED + 'ms' }}
        onTransitionEnd={e => { if (e.target === strip.current) settle() }}>
        {slides.map((r, i) => {
          const real = n > 1 ? (i === 0 ? n - 1 : i === n + 1 ? 0 : i - 1) : 0
          const copy = n > 1 && (i === 0 || i === n + 1)
          return <div key={(copy ? 'c' : '') + i + r.key} className="trackslide" aria-hidden={real !== index || copy}>{render(r, real === index && !copy)}</div>
        })}
      </div>
    </div>
  )
}
