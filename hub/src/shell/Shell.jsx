import { useEffect, useRef, useState } from 'react'
import { LeftChanges } from '../LeftChanges.jsx'
import { useAccess, visibleTools, canUse, signOut, TOOLS } from '../lib/access.js'
import { shell, sb } from '../lib/supabase.js'
import { useLocal, Sheet, Field } from '../ui.jsx'
import { SignIn, SetPassword } from './SignIn.jsx'
import { SettingsPage } from './Settings.jsx'
import { CalendarPage } from './Calendar.jsx'
import { FunctionSheets } from '../fsheets/FSheets.jsx'
import { PublicInvoice } from '../fsheets/Invoices.jsx'

const go = (to, replace) => { window.history[replace ? 'replaceState' : 'pushState'](null, '', to); window.dispatchEvent(new PopStateEvent('popstate')) }

function usePath() {
  const [p, setP] = useState(window.location.pathname)
  useEffect(() => {
    const on = () => setP(window.location.pathname)
    window.addEventListener('popstate', on)
    return () => window.removeEventListener('popstate', on)
  }, [])
  return p.replace(/\/+$/, '') || '/'
}

// Where to go after signing in: a same-site path from ?next=, or home.
const nextPath = () => {
  const n = new URLSearchParams(window.location.search).get('next') || '/'
  return n.startsWith('/') && !n.startsWith('//') ? n : '/'
}
const leave = (to, replace) => { if (/^https?:/.test(to) || to.startsWith('/floorplans') || to.startsWith('/reservations')) window.location[replace ? 'replace' : 'assign'](to); else go(to, replace) }
// Inventory and Wine Menu live on their own addresses: hand them this login so they open signed in.
// The tokens ride in the # part, which never reaches a server, and each app clears it at once.
const openTool = async to => {
  if (/^https:\/\/applebrook-(inventory|winemenu)\.vercel\.app\//.test(to)) {
    try {
      const { data } = await sb.auth.getSession()
      const s = data?.session
      if (s?.access_token && s?.refresh_token) return window.location.assign(`${to}#hub_at=${encodeURIComponent(s.access_token)}&hub_rt=${encodeURIComponent(s.refresh_token)}`)
    } catch { /* fall through without a login */ }
  }
  leave(to)
}

export default function Shell() {
  const acc = useAccess()
  return <>
    <Routes acc={acc} />
    {acc.session && !acc.loading && <LeftChanges />}
  </>
}

function Routes({ acc }) {
  const path = usePath()
  const inv = path.match(/^\/invoice\/([0-9a-f]{24,64})$/)
  if (inv) return <PublicInvoice token={inv[1]} />
  if (path === '/set-password') return <SetPassword onDone={() => { acc.reload(); go('/') }} />
  if (acc.loading) return <div className="shell" />
  if (path === '/sign-in') {
    if (acc.session) return <Redirect to={nextPath()} />
    return <SignIn onDone={() => acc.reload()} />
  }
  if (path === '/settings') {
    if (!acc.session) return <Redirect to="/sign-in?next=/settings" />
    if (acc.me?.role !== 'owner') return <Redirect to="/" />
    return <SettingsPage acc={acc} onHome={() => go('/')} />
  }
  if (path === '/calendar') {
    if (!canUse(acc.me, acc.tools, 'calendar')) return <Redirect to={acc.session ? '/' : '/sign-in?next=/calendar'} />
    return <CalendarPage acc={acc} go={go} />
  }
  const fsm = path.match(/^\/function-sheets(?:\/((?:[0-9a-f-]{36}|packages|settings|packet|invoices)(?:\/[0-9a-f-]{36})?))?$/)
  if (fsm) {
    if (!canUse(acc.me, acc.tools, 'function-sheets')) return <Redirect to={acc.session ? '/' : '/sign-in?next=' + encodeURIComponent(path + window.location.search)} />
    return <FunctionSheets acc={acc} go={go} sub={fsm[1]} />
  }
  if (path !== '/') return <Redirect to="/" />
  return <Home acc={acc} />
}

function Redirect({ to }) {
  useEffect(() => { leave(to, true) }, [to])
  return <div className="shell" />
}

function Bar({ acc, back }) {
  const [pin, setPin] = useState(false)
  const mgr = acc.me && ['owner', 'manager'].includes(acc.me.role)
  return (
    <header className="shellbar">
      {pin && <MyPin onClose={() => setPin(false)} />}
      {back ? <button className="hbtn" onClick={() => go('/')}>‹ Home</button> : <span className="brand">Clubhouse</span>}
      <span className="grow" />
      {mgr && !back && <button className="hbtn" onClick={() => setPin(true)}>My PIN</button>}
      {acc.me?.role === 'owner' && !back && <button className="hbtn icon" onClick={() => go('/settings')} aria-label="Settings" title="Settings"><Gear /></button>}
      {acc.session
        ? <button className="hbtn" onClick={async () => { await signOut(); go('/') }}>Sign out</button>
        : <button className="hbtn" onClick={() => go('/sign-in')}>Sign in</button>}
    </header>
  )
}

function Home({ acc }) {
  const tools = visibleTools(acc)
  const [localOrder, setLocalOrder] = useLocal('shell.order', [])
  const saved = acc.me ? acc.me.tile_order || [] : localOrder
  const [order, setOrder] = useState(saved)
  useEffect(() => { setOrder(saved) }, [acc.me?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const rank = k => { const i = order.indexOf(k); return i < 0 ? 100 + TOOLS.findIndex(t => t.key === k) : i }
  const list = [...tools].sort((a, b) => rank(a.key) - rank(b.key))
  const save = keys => {
    setOrder(keys)
    if (acc.me) shell.rpc('save_tile_order', { keys }).then(() => { acc.me.tile_order = keys })
    else setLocalOrder(keys)
  }
  return (
    <div className="shell">
      <Bar acc={acc} />
      <main className="tilewrap">
        {list.length
          ? <Tiles list={list} onOrder={save} />
          : <p className="emptytiles">{acc.session ? 'No tools on this account yet.' : ''}</p>}
      </main>
    </div>
  )
}

// Tiles open their tool on tap and reorder by dragging.
function Tiles({ list, onOrder }) {
  const [drag, setDrag] = useState(null) // { key, dx, dy }
  const st = useRef(null)
  const refs = useRef({})
  const down = (e, key) => {
    if (e.button !== undefined && e.button !== 0) return
    st.current = { key, x: e.clientX, y: e.clientY, moved: false, id: e.pointerId }
  }
  const move = e => {
    const s = st.current
    if (!s) return
    const dx = e.clientX - s.x, dy = e.clientY - s.y
    if (!s.moved && Math.hypot(dx, dy) < 8) return
    if (!s.moved) { s.moved = true; e.currentTarget.setPointerCapture?.(s.id) }
    setDrag({ key: s.key, dx, dy })
  }
  const up = e => {
    const s = st.current
    st.current = null
    if (!s) return
    if (!s.moved) { const t = list.find(x => x.key === s.key); if (t) openTool(t.path); return }
    // Drop on the tile whose center is nearest the pointer.
    let best = null, bd = Infinity
    for (const t of list) {
      const r = refs.current[t.key]?.getBoundingClientRect()
      if (!r) continue
      const d = Math.hypot(r.left + r.width / 2 - e.clientX, r.top + r.height / 2 - e.clientY)
      if (d < bd) { bd = d; best = t.key }
    }
    setDrag(null)
    if (best && best !== s.key) {
      const keys = list.map(t => t.key).filter(k => k !== s.key)
      keys.splice(list.findIndex(t => t.key === best), 0, s.key)
      onOrder(keys)
    }
  }
  return (
    <div className="tiles">
      {list.map(t => (
        <button key={t.key} ref={el => { refs.current[t.key] = el }} className={'tile t-' + t.key + (drag?.key === t.key ? ' lifted' : '')}
          style={drag?.key === t.key ? { transform: `translate(${drag.dx}px, ${drag.dy}px)` } : undefined}
          onPointerDown={e => down(e, t.key)} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { st.current = null; setDrag(null) }}
          onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openTool(t.path) } }}>
          <span className="tileicon" style={{ '--tool': `var(--tool-${t.key})` }}><ToolIcon k={t.key} /></span>
          <span className="tilename">{t.name}</span>
        </button>
      ))}
    </div>
  )
}

export function ToolIcon({ k }) {
  const p = { width: 40, height: 40, viewBox: '0 0 40 40', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true }
  if (k === 'floorplans') return (
    <svg {...p}><rect x="5" y="7" width="30" height="26" rx="2" /><circle cx="14" cy="16" r="3.5" /><circle cx="26" cy="16" r="3.5" /><rect x="11" y="24" width="18" height="4" rx="1" /></svg>
  )
  if (k === 'calendar') return (
    <svg {...p}><rect x="6" y="8" width="28" height="26" rx="2" /><path d="M6 15h28M13 5v6M27 5v6" /><path d="M12 21h4M18 21h4M24 21h4M12 27h4M18 27h4" /></svg>
  )
  if (k === 'inventory') return (
    <svg {...p}><path d="M16 5h8v5l3 4v20a1 1 0 0 1-1 1H14a1 1 0 0 1-1-1V14l3-4z" /><path d="M16 10h8M13 20h14M13 28h14" /></svg>
  )
  if (k === 'winemenu') return (
    <svg {...p}><path d="M13 5h14v8a7 7 0 0 1-14 0z" /><path d="M20 20v11M14 35h12M13 11h14" /></svg>
  )
  if (k === 'reservations') return (
    <svg {...p}><rect x="6" y="9" width="28" height="25" rx="2" /><path d="M6 16h28M13 6v6M27 6v6" /><path d="M15 25l3.5 3.5L26 21" /></svg>
  )
  return (
    <svg {...p}><path d="M11 5h13l7 7v23H11z" /><path d="M24 5v7h7M15 19h12M15 24h12M15 29h8" /></svg>
  )
}

const Gear = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="12" cy="12" r="3.2" />
    <path d="M19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-1.8-.3 1.6 1.6 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.6 1.6 0 0 0-1-1.5 1.6 1.6 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.6 1.6 0 0 0 .3-1.8 1.6 1.6 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.6 1.6 0 0 0 1.5-1 1.6 1.6 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.6 1.6 0 0 0 1.8.3H9a1.6 1.6 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.6 1.6 0 0 0 1 1.5 1.6 1.6 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0-.3 1.8V9a1.6 1.6 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.6 1.6 0 0 0-1.5 1z" />
  </svg>
)

// A manager's own override PIN for Reservations. Overrides are saved on the reservation with their name.
function MyPin({ onClose }) {
  const [has, setHas] = useState(null)
  const [a, setA] = useState('')
  const [b, setB] = useState('')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => { shell.rpc('has_my_pin').then(({ data }) => setHas(!!data)) }, [])
  const digits = v => v.replace(/\D/g, '').slice(0, 8)
  const save = async () => {
    if (a.length < 4) return setMsg('Use 4 to 8 digits.')
    if (a !== b) return setMsg("The two PINs don't match.")
    setBusy(true); setMsg('')
    const { error } = await shell.rpc('set_my_pin', { p_pin: a })
    setBusy(false)
    if (error) return setMsg(error.message)
    onClose()
  }
  return (
    <Sheet title={has ? 'Change my PIN' : 'Set my PIN'} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy} onClick={save}>Save</button></>}>
      <div className="stack">
        <Field label="New PIN"><input className="in" type="password" inputMode="numeric" autoComplete="new-password" value={a} onChange={e => setA(digits(e.target.value))} autoFocus /></Field>
        <Field label="Again"><input className="in" type="password" inputMode="numeric" autoComplete="new-password" value={b} onChange={e => setB(digits(e.target.value))} onKeyDown={e => e.key === 'Enter' && save()} /></Field>
        {msg && <div className="formerr">{msg}</div>}
      </div>
    </Sheet>
  )
}
