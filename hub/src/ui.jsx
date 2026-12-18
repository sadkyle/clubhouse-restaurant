import { shell } from './lib/supabase.js'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { anyDirty, saveAll, leave } from './lib/unsaved.js'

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

// Escape closes only the top sheet.
const openSheets = []
if (typeof window !== 'undefined') window.addEventListener('keydown', e => { if (e.key === 'Escape' && openSheets.length) openSheets[openSheets.length - 1].current() })

// dirty + onSave: closing with the X, a tap outside or Escape asks Save / Discard / Keep editing first.
export function Sheet({ title, sub, onClose, children, footer, wide, inline, dirty, onSave }) {
  const drag = useDragBox()
  const [asking, setAsking] = useState(false)
  const tryClose = () => (dirty && onSave ? setAsking(true) : onClose())
  const latest = useRef(tryClose)
  latest.current = tryClose
  useEffect(() => {
    if (inline) return
    openSheets.push(latest)
    return () => { const i = openSheets.lastIndexOf(latest); if (i >= 0) openSheets.splice(i, 1) }
  }, [inline])
  const inner = (
    <>
      <div className={'sheethd' + (title ? '' : ' bare')} {...(inline ? {} : drag.handle)}>
        {title && <div><h2>{title}</h2>{sub && <div className="sub">{sub}</div>}</div>}
        <button className="x" onClick={tryClose} aria-label="Close">×</button>
      </div>
      <div className="sheetbody">{children}</div>
      {footer && <div className="sheetft">{footer}</div>}
      {asking && <SaveAsk onSave={async () => { setAsking(false); await onSave() }} onDiscard={() => { setAsking(false); onClose() }} onCancel={() => setAsking(false)} />}
    </>
  )
  if (inline) return <div className="panelsheet" role="region" aria-label={title || 'Reservation'}>{inner}</div>
  // Drawn at page level so a header or panel it was opened from never restyles it.
  return createPortal(
    <div className="scrim" onMouseDown={e => { if (e.target === e.currentTarget) tryClose() }}>
      <div className={'sheet' + (wide ? ' wide' : '')} role="dialog" aria-label={title} style={drag.box}>{inner}</div>
    </div>,
    document.body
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

// Who a PIN belongs to. Everyone sets their own PIN in the hub.
export async function checkManagerPin(pin, settings) {
  const { data, error } = await shell.rpc('check_pin', { p_pin: pin })
  if (!error && data?.name) return data.name
  return null
}

// Manager PIN gate with v10's keypad. Calls onOk(name) with the manager whose PIN went in.
export function PinSheet({ settings, reason, onOk, onClose, title = 'Manager PIN' }) {
  const [pin, setPin] = useState('')
  const [bad, setBad] = useState(false)
  const [busy, setBusy] = useState(false)
  const tryPin = async p => {
    if (busy || p.length < 4) return
    setBusy(true)
    const who = await checkManagerPin(p, settings).catch(() => null)
    setBusy(false)
    if (who) onOk(who); else { setBad(true); setPin(''); setTimeout(() => setBad(false), 500) }
  }
  const press = k => {
    if (k === 'del') { setPin(p => p.slice(0, -1)); return }
    if (k === 'ok') { tryPin(pin); return }
    if (pin.length >= 8) return
    setPin(pin + k)
  }
  useEffect(() => {
    const kd = e => { if (/^\d$/.test(e.key)) press(e.key); else if (e.key === 'Backspace') press('del'); else if (e.key === 'Enter') press('ok') }
    window.addEventListener('keydown', kd); return () => window.removeEventListener('keydown', kd)
  })
  return (
    <Sheet title={title} sub={reason} onClose={onClose}>
      <div className="pinpad">
        <div className={'pindots' + (bad ? ' bad' : '')} aria-live="polite" aria-label={bad ? 'Wrong PIN' : `${pin.length} digits entered`}>
          {Array.from({ length: Math.max(4, pin.length) }, (_, i) => <i key={i} className={pin.length > i ? 'on' : ''} />)}
        </div>
        <div className="keys">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9', 'del', '0', 'ok'].map(k => (
            <button key={k} className={'key' + (k === 'ok' ? ' ok' : '')} disabled={busy} onClick={() => press(k)} aria-label={k === 'del' ? 'Delete' : k === 'ok' ? 'Enter' : k}>{k === 'del' ? '⌫' : k === 'ok' ? '✓' : k}</button>
          ))}
        </div>
      </div>
    </Sheet>
  )
}

// Exit this app: the same top-left button in every hub app. Confirms, then goes back to the hub home.
export function ExitApp({ className = 'hbtn' }) {
  const [ask, setAsk] = useState(null)   // 'plain' | 'unsaved'
  const [err, setErr] = useState('')
  const save = async () => {
    setErr('')
    try { await saveAll(); leave('/') } catch (e) { setErr(e.message || 'Could not save.') }
  }
  return (
    <>
      <button type="button" className={className + ' exitapp'} onClick={() => setAsk(anyDirty() ? 'unsaved' : 'plain')}>Exit</button>
      {ask === 'plain' && (
        <Sheet title="Exit this app?" onClose={() => setAsk(null)}
          footer={<><button className="btn" onClick={() => setAsk(null)}>Cancel</button><button className="btn primary" onClick={() => leave('/')}>Exit</button></>} />
      )}
      {ask === 'unsaved' && <SaveAsk title="Save changes before you exit?" err={err} onSave={save} onDiscard={() => leave('/')} onCancel={() => { setAsk(null); setErr('') }} />}
    </>
  )
}

// Save / Discard / Cancel for unsaved work.
export function SaveAsk({ title = 'Save your changes?', err, onSave, onDiscard, onCancel }) {
  const [busy, setBusy] = useState(false)
  return (
    <Sheet title={title} onClose={onCancel}
      footer={<>
        {err && <span className="err" style={{ flexBasis: '100%' }}>{err}</span>}
        <button className="btn" onClick={onCancel}>Cancel</button>
        <button className="btn" onClick={onDiscard}>Discard</button>
        <button className="btn primary" disabled={busy} onClick={async () => { setBusy(true); try { await onSave() } finally { setBusy(false) } }}>Save</button>
      </>} />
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

// Three-dot menu: a small button that opens a list of actions. items: [{ label, onClick, href, danger, check, keep }].
// button: { text, className } shows a labelled button (such as More) in place of the dots. A { head } item is a small
// heading, a { sep: true } item a divider; check shows a tick beside the label; keep leaves the menu open after a click.
export function DotMenu({ items, label = 'Menu', button }) {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  useEffect(() => {
    if (!open) return
    const away = e => { if (ref.current && !ref.current.contains(e.target)) setOpen(false) }
    const esc = e => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('pointerdown', away)
    document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', esc) }
  }, [open])
  const shown = items.filter(Boolean)
  if (!shown.length) return null
  return (
    <div className="dotmenu" ref={ref}>
      {button
        ? <button type="button" className={button.className || 'hbtn'} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>{button.text}</button>
        : <button type="button" className="dotbtn" aria-label={label} aria-expanded={open} onClick={() => setOpen(!open)}>⋯</button>}
      {open && (
        <div className="dotlist" role="menu">
          {shown.map((it, i) => it.sep ? <hr key={'s' + i} className="dotsep" />
            : it.head ? <div key={'h' + i} className="dothead">{it.head}</div>
            : it.href
              ? <a key={it.label} role="menuitem" className="dotitem" href={it.href} onClick={() => setOpen(false)}>{it.label}</a>
              : <button key={it.label} type="button" role={it.check != null ? 'menuitemcheckbox' : 'menuitem'} aria-checked={it.check != null ? !!it.check : undefined}
                  className={'dotitem' + (it.danger ? ' danger' : '') + (it.check != null ? ' chk' : '') + (it.check ? ' on' : '')}
                  onClick={() => { if (!it.keep) setOpen(false); it.onClick() }}>{it.label}</button>)}
        </div>
      )}
    </div>
  )
}

// A short message at the bottom of the screen that fades on its own. kind 'err' stays a little longer.
export function Toast({ msg, kind, onDone }) {
  useEffect(() => {
    if (!msg) return
    const t = setTimeout(onDone, kind === 'err' ? 4000 : 1800)
    return () => clearTimeout(t)
  }, [msg, kind]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!msg) return null
  return createPortal(<div className={'toast' + (kind === 'err' ? ' err' : '')} role="status">{msg}</div>, document.body)
}
