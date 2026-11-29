import { useEffect, useState } from 'react'

export function Sheet({ title, sub, onClose, children, footer, wide }) {
  useEffect(() => {
    const k = e => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])
  return (
    <div className="scrim" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className={'sheet' + (wide ? ' wide' : '')} role="dialog" aria-label={title}>
        <div className="sheethd">
          <div><h2>{title}</h2>{sub && <div className="sub">{sub}</div>}</div>
          <button className="x" onClick={onClose} aria-label="Close">×</button>
        </div>
        <div className="sheetbody">{children}</div>
        {footer && <div className="sheetft">{footer}</div>}
      </div>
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

// Manager PIN gate. Resolves with true when the right PIN goes in.
export function PinSheet({ settings, reason, onOk, onClose }) {
  const [pin, setPin] = useState('')
  const [bad, setBad] = useState(false)
  const go = () => { if (pin === String(settings.managerPin || '')) onOk(); else { setBad(true); setPin('') } }
  return (
    <Sheet title="Manager PIN" sub={reason} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={go}>Approve</button></>}>
      <div className="stack" style={{ alignItems: 'center' }}>
        <input className="in pin" type="password" inputMode="numeric" autoFocus value={pin} maxLength={8}
          onChange={e => { setPin(e.target.value.replace(/\D/g, '')); setBad(false) }} onKeyDown={e => e.key === 'Enter' && go()} aria-label="PIN" />
        {bad && <div className="err">That PIN doesn't match.</div>}
      </div>
    </Sheet>
  )
}

export function useLocal(key, initial) {
  const [v, setV] = useState(() => { try { const s = localStorage.getItem(key); return s === null ? initial : JSON.parse(s) } catch { return initial } })
  const set = x => { setV(x); try { localStorage.setItem(key, JSON.stringify(x)) } catch { /* storage off */ } }
  return [v, set]
}
