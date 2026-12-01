import { useEffect, useRef, useState } from 'react'

// Drag a modal by its header (desktop and tablet widths). Buttons and fields in the header still work.
export function useDragBox() {
  const [off, setOff] = useState([0, 0])
  const st = useRef(null)
  const onPointerDown = e => {
    if (e.target.closest('button, input, select, textarea, a, [role=tab], [role=option], .calpop, .titlelist')) return
    if (window.innerWidth <= 760) return
    st.current = { x: e.clientX, y: e.clientY, ox: off[0], oy: off[1] }
    e.currentTarget.setPointerCapture?.(e.pointerId)
  }
  const onPointerMove = e => {
    const s = st.current
    if (!s) return
    const maxX = window.innerWidth / 2, maxY = window.innerHeight / 2
    setOff([Math.max(-maxX, Math.min(maxX, s.ox + e.clientX - s.x)), Math.max(-maxY, Math.min(maxY, s.oy + e.clientY - s.y))])
  }
  const end = () => { st.current = null }
  return {
    box: { translate: `${off[0]}px ${off[1]}px` },
    handle: { onPointerDown, onPointerMove, onPointerUp: end, onPointerCancel: end, 'data-drag': '' },
  }
}

export function Sheet({ title, sub, onClose, children, footer, wide, inline }) {
  const drag = useDragBox()
  useEffect(() => {
    if (inline) return
    const k = e => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose, inline])
  const inner = (
    <>
      <div className={'sheethd' + (title ? '' : ' bare')} {...(inline ? {} : drag.handle)}>
        {title && <div><h2>{title}</h2>{sub && <div className="sub">{sub}</div>}</div>}
        <button className="x" onClick={onClose} aria-label="Close">×</button>
      </div>
      <div className="sheetbody">{children}</div>
      {footer && <div className="sheetft">{footer}</div>}
    </>
  )
  if (inline) return <div className="panelsheet" role="region" aria-label={title || 'Reservation'}>{inner}</div>
  return (
    <div className="scrim" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className={'sheet' + (wide ? ' wide' : '')} role="dialog" aria-label={title} style={drag.box}>{inner}</div>
    </div>
  )
}

export const Field = ({ label, children }) => <label style={{ display: 'block' }}><span className="lbl">{label}</span>{children}</label>

export function Stepper({ value, onChange, min = 1, max = 60 }) {
  return (
    <span className="stepper">
      <button type="button" onClick={() => onChange(Math.max(min, value - 1))} aria-label="Fewer">−</button>
      <span>{value}</span>
      <button type="button" onClick={() => onChange(Math.min(max, value + 1))} aria-label="More">+</button>
    </span>
  )
}

export function Opts({ value, options, onChange, multi }) {
  return (
    <div className="opts">
      {options.map(o => {
        const v = typeof o === 'object' ? o.value : o
        const label = typeof o === 'object' ? o.label : o
        const on = multi ? value.includes(v) : value === v
        return (
          <button type="button" key={v} className={'opt' + (on ? ' on' : '')} disabled={o.disabled}
            onClick={() => onChange(multi ? (on ? value.filter(x => x !== v) : [...value, v]) : v)}>{label}</button>
        )
      })}
    </div>
  )
}

export const Switch = ({ on, onChange, label }) => (
  <button type="button" className={'sw' + (on ? ' on' : '')} role="switch" aria-checked={!!on} aria-label={label} onClick={() => onChange(!on)} />
)

// Manager PIN gate with v10's keypad. Calls onOk when the right PIN goes in.
export function PinSheet({ settings, reason, onOk, onClose, title = 'Manager PIN' }) {
  const target = String(settings.managerPin || '')
  const [pin, setPin] = useState('')
  const [bad, setBad] = useState(false)
  const tryPin = p => { if (p === target) onOk(); else { setBad(true); setPin(''); setTimeout(() => setBad(false), 500) } }
  const press = k => {
    if (k === 'del') { setPin(p => p.slice(0, -1)); return }
    if (k === 'ok') { tryPin(pin); return }
    if (pin.length >= Math.max(4, target.length)) return
    const np = pin + k; setPin(np)
    if (np.length === target.length) setTimeout(() => tryPin(np), 120)
  }
  useEffect(() => {
    const kd = e => { if (/^\d$/.test(e.key)) press(e.key); else if (e.key === 'Backspace') press('del'); else if (e.key === 'Enter') press('ok') }
    window.addEventListener('keydown', kd); return () => window.removeEventListener('keydown', kd)
  })
  return (
    <Sheet title={title} sub={reason} onClose={onClose}>
      <div className="pinpad">
        <div className={'pindots' + (bad ? ' bad' : '')} aria-live="polite" aria-label={bad ? 'Wrong PIN' : `${pin.length} digits entered`}>
          {Array.from({ length: Math.max(4, target.length) }, (_, i) => <i key={i} className={pin.length > i ? 'on' : ''} />)}
        </div>
        <div className="keys">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9', 'del', '0', 'ok'].map(k => (
            <button key={k} className={'key' + (k === 'ok' ? ' ok' : '')} onClick={() => press(k)} aria-label={k === 'del' ? 'Delete' : k === 'ok' ? 'Enter' : k}>{k === 'del' ? '⌫' : k === 'ok' ? '✓' : k}</button>
          ))}
        </div>
      </div>
    </Sheet>
  )
}

export function useLocal(key, initial) {
  const [v, setV] = useState(() => { try { const s = localStorage.getItem(key); return s === null ? initial : JSON.parse(s) } catch { return initial } })
  const set = x => { setV(x); try { localStorage.setItem(key, JSON.stringify(x)) } catch { /* storage off */ } }
  return [v, set]
}

// Multi-select dropdown: a button with the current picks, opening a checklist.
export function MultiPick({ value, options, onChange, label, none = 'None' }) {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  useEffect(() => {
    if (!open) return
    const away = e => { if (ref.current && !ref.current.contains(e.target)) setOpen(false) }
    document.addEventListener('pointerdown', away)
    return () => document.removeEventListener('pointerdown', away)
  }, [open])
  const picked = options.filter(o => value.includes(o.value))
  return (
    <div className="multipick" ref={ref}>
      <button type="button" className="mpbtn" aria-label={label} aria-expanded={open} onClick={() => setOpen(!open)}>
        <span>{picked.length ? picked.map(o => o.label).join(', ') : none}</span><i>▾</i>
      </button>
      {open && (
        <div className="mplist" role="listbox" aria-label={label} aria-multiselectable="true">
          {options.map(o => {
            const on = value.includes(o.value)
            return <label key={o.value} className={'mpitem' + (on ? ' on' : '')}><input type="checkbox" checked={on} onChange={() => onChange(on ? value.filter(x => x !== o.value) : [...value, o.value])} />{o.label}</label>
          })}
        </div>
      )}
    </div>
  )
}
