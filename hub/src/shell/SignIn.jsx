import { useEffect, useState } from 'react'
import { sb } from '../lib/supabase.js'
import { pinSignIn } from '../lib/access.js'

// Sign-in card. withPin starts on the host stand keypad (Reservations), with email one tap away.
export function SignIn({ withPin, onDone }) {
  const [mode, setMode] = useState(withPin ? 'pin' : 'email')
  return (
    <div className="gate">
      <div className="gatecard">
        <h1 className="gatebrand">Clubhouse</h1>
        {mode === 'pin' && <PinPad onDone={onDone} />}
        {mode === 'email' && <EmailForm onDone={onDone} onForgot={() => setMode('forgot')} />}
        {mode === 'forgot' && <Forgot onBack={() => setMode('email')} />}
        <div className="gatelinks">
          {withPin && mode !== 'pin' && <button className="linkbtn" onClick={() => setMode('pin')}>Host stand PIN</button>}
          {withPin && mode === 'pin' && <button className="linkbtn" onClick={() => setMode('email')}>Sign in with email</button>}
        </div>
      </div>
    </div>
  )
}

function EmailForm({ onDone, onForgot }) {
  const [email, setEmail] = useState('')
  const [pw, setPw] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const go = async e => {
    e.preventDefault()
    setBusy(true); setErr('')
    const { error } = await sb.auth.signInWithPassword({ email: email.trim(), password: pw })
    setBusy(false)
    if (error) return setErr(error.message === 'Invalid login credentials' ? "That email and password don't match." : error.message)
    onDone?.()
  }
  return (
    <form className="stack" onSubmit={go}>
      <label><span className="lbl">Email</span><input className="in big" type="email" autoComplete="username" value={email} onChange={e => setEmail(e.target.value)} required /></label>
      <label><span className="lbl">Password</span><input className="in big" type="password" autoComplete="current-password" value={pw} onChange={e => setPw(e.target.value)} required /></label>
      {err && <div className="formerr">{err}</div>}
      <button className="btn primary big" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
      <button type="button" className="linkbtn" onClick={onForgot}>Forgot password?</button>
    </form>
  )
}

function Forgot({ onBack }) {
  const [email, setEmail] = useState('')
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)
  const go = async e => {
    e.preventDefault()
    setBusy(true)
    await sb.functions.invoke('shell-pin', { body: { action: 'reset', email: email.trim(), origin: window.location.origin } })
    setBusy(false); setSent(true)
  }
  if (sent) return (
    <div className="stack">
      <p className="gatemsg">If {email.trim()} has an account, a reset link is on its way.</p>
      <button className="btn big" onClick={onBack}>Back to sign in</button>
    </div>
  )
  return (
    <form className="stack" onSubmit={go}>
      <label><span className="lbl">Email</span><input className="in big" type="email" autoComplete="username" value={email} onChange={e => setEmail(e.target.value)} required /></label>
      <button className="btn primary big" disabled={busy}>Send reset link</button>
      <button type="button" className="linkbtn" onClick={onBack}>Back to sign in</button>
    </form>
  )
}

function PinPad({ onDone }) {
  const [pin, setPin] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async p => {
    if (p.length < 4 || busy) return
    setBusy(true); setErr('')
    try { await pinSignIn(p); onDone?.() } catch (e) { setErr(e.message); setPin('') }
    setBusy(false)
  }
  const press = k => {
    if (busy) return
    setErr('')
    if (k === 'del') return setPin(p => p.slice(0, -1))
    if (k === 'ok') return submit(pin)
    setPin(p => (p.length >= 8 ? p : p + k))
  }
  useEffect(() => {
    const kd = e => { if (/^\d$/.test(e.key)) press(e.key); else if (e.key === 'Backspace') press('del'); else if (e.key === 'Enter') press('ok') }
    window.addEventListener('keydown', kd); return () => window.removeEventListener('keydown', kd)
  })
  return (
    <div className="pinpad">
      <div className={'pindots' + (err ? ' bad' : '')} aria-live="polite" aria-label={err || `${pin.length} digits entered`}>
        {Array.from({ length: Math.max(4, pin.length) }, (_, i) => <i key={i} className={pin.length > i ? 'on' : ''} />)}
      </div>
      {err && <div className="formerr center">{err}</div>}
      <div className="keys">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9', 'del', '0', 'ok'].map(k => (
          <button key={k} className={'key' + (k === 'ok' ? ' ok' : '')} disabled={busy} onClick={() => press(k)} aria-label={k === 'del' ? 'Delete' : k === 'ok' ? 'Enter' : k}>{k === 'del' ? '⌫' : k === 'ok' ? '✓' : k}</button>
        ))}
      </div>
    </div>
  )
}

// Landing page for invite and reset links: ?t=<token hash>&k=invite|recovery
export function SetPassword({ onDone }) {
  const [phase, setPhase] = useState('checking')
  const [pw, setPw] = useState('')
  const [pw2, setPw2] = useState('')
  const [err, setErr] = useState('')
  useEffect(() => {
    const q = new URLSearchParams(window.location.search)
    const t = q.get('t'), k = q.get('k') === 'recovery' ? 'recovery' : 'invite'
    if (!t) { setPhase('bad'); return }
    sb.auth.verifyOtp({ token_hash: t, type: k }).then(({ error }) => {
      if (error) return setPhase('bad')
      window.history.replaceState(null, '', '/set-password')
      setPhase('form')
    })
  }, [])
  const go = async e => {
    e.preventDefault()
    if (pw.length < 8) return setErr('Use at least 8 characters.')
    if (pw !== pw2) return setErr("The two passwords don't match.")
    const { error } = await sb.auth.updateUser({ password: pw })
    if (error) return setErr(error.message)
    onDone?.()
  }
  return (
    <div className="gate">
      <div className="gatecard">
        <h1 className="gatebrand">Clubhouse</h1>
        {phase === 'checking' && <p className="gatemsg">One moment…</p>}
        {phase === 'bad' && (
          <div className="stack">
            <p className="gatemsg">This link has expired or was already used.</p>
            <a className="btn big" href="/sign-in">Go to sign in</a>
          </div>
        )}
        {phase === 'form' && (
          <form className="stack" onSubmit={go}>
            <h2 className="gatehd">Set your password</h2>
            <label><span className="lbl">New password</span><input className="in big" type="password" autoComplete="new-password" value={pw} onChange={e => { setPw(e.target.value); setErr('') }} required /></label>
            <label><span className="lbl">Again</span><input className="in big" type="password" autoComplete="new-password" value={pw2} onChange={e => { setPw2(e.target.value); setErr('') }} required /></label>
            {err && <div className="formerr">{err}</div>}
            <button className="btn primary big">Save password</button>
          </form>
        )}
      </div>
    </div>
  )
}
