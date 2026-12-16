import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { LeftChanges } from '../LeftChanges.jsx'
import { useAccess, visibleTools, canUse, signOut, TOOLS, hubAccess, dashAccess, myTools } from '../lib/access.js'
import { shell, sb } from '../lib/supabase.js'
import { useLocal, Sheet, Field } from '../ui.jsx'
import { SignIn, SetPassword } from './SignIn.jsx'
import { SettingsPage } from './Settings.jsx'
import { Dashboard } from './Dashboard.jsx'
import { CalendarPage } from './Calendar.jsx'
import { FunctionSheets } from '../fsheets/FSheets.jsx'
import { GuestRooms } from '../rooms/GuestRooms.jsx'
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
// Tools that are their own pages (not hub routes) get a full page load.
const PAGES = /^\/(floorplans|reservations|inventory|winemenu)(\/|$)/
const leave = (to, replace) => { if (/^https?:/.test(to) || PAGES.test(to)) window.location[replace ? 'replace' : 'assign'](to); else go(to, replace) }
// Every tool is on this site and shares this login.
const openTool = to => leave(to)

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
    return <SettingsPage acc={acc} onHome={() => go('/')} onReorder={() => go('/reorder')} />
  }
  if (path === '/calendar') {
    if (!canUse(acc.me, acc.tools, 'calendar')) return <Redirect to={acc.session ? '/' : '/sign-in?next=/calendar'} />
    return <CalendarPage acc={acc} go={go} />
  }
  const fsm = path.match(/^\/function-sheets(?:\/((?:[0-9a-f-]{36}|packages|settings|packet|invoices|events)(?:\/(?:[0-9a-f-]{36}|layout))?))?$/)
  if (fsm) {
    if (!canUse(acc.me, acc.tools, 'function-sheets')) return <Redirect to={acc.session ? '/' : '/sign-in?next=' + encodeURIComponent(path + window.location.search)} />
    return <FunctionSheets acc={acc} go={go} sub={fsm[1]} />
  }
  const grm = path.match(/^\/guest-rooms(?:\/(invoices\/[0-9a-f-]{36}))?$/)
  if (grm) {
    if (!canUse(acc.me, acc.tools, 'guest-rooms')) return <Redirect to={acc.session ? '/' : '/sign-in?next=' + encodeURIComponent(path)} />
    return <GuestRooms acc={acc} go={go} sub={grm[1]} />
  }
  if (path === '/reorder') return <Home acc={acc} reorder />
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

function Home({ acc, reorder }) {
  const tools = visibleTools(acc)
  // No hub access and one tool: straight to that tool.
  const only = acc.me && !hubAccess(acc.me) ? myTools(acc.me) : []
  useEffect(() => { if (only.length === 1) openTool(only[0].path) }, [only.length === 1 && only[0].key]) // eslint-disable-line react-hooks/exhaustive-deps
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
  const [work, setWork] = useState(null)   // tile keys while reordering
  useEffect(() => { setWork(reorder ? list.map(t => t.key) : null) }, [reorder, list.length]) // eslint-disable-line react-hooks/exhaustive-deps
  const shown = work ? work.map(k => list.find(t => t.key === k)).filter(Boolean) : list
  const can = { calendar: canUse(acc.me, acc.tools, 'calendar'), reservations: canUse(acc.me, acc.tools, 'reservations') && acc.me?.role !== 'staff', staff: acc.me?.role === 'owner' || acc.me?.role === 'manager', overnights: (canUse(acc.me, acc.tools, 'reservations') && acc.me?.role !== 'staff') || canUse(acc.me, acc.tools, 'guest-rooms') }
  if (only.length === 1) return null
  return (
    <div className={'shell' + (reorder ? ' reordering' : '')}>
      {reorder
        ? <header className="shellbar">
            <button className="hbtn" onClick={() => go('/', true)}>Cancel</button>
            <span className="grow" />
            <button className="hbtn primary" onClick={() => { save(work || list.map(t => t.key)); go('/', true) }}>Done</button>
          </header>
        : <Bar acc={acc} />}
      {acc.session && acc.me && !reorder && dashAccess(acc.me) && <Dashboard acc={acc} can={can} />}
      <main className="tilewrap">
        {shown.length
          ? <Tiles list={shown} reorder={reorder} onMove={setWork} />
          : <p className="emptytiles">{acc.session ? 'No tools on this account yet.' : ''}</p>}
      </main>
    </div>
  )
}

// Tiles open their tool on tap. In reorder mode a tile drags, the others slide out of its way, and it lands where it's let go.
function Tiles({ list, reorder, onMove }) {
  const [drag, setDrag] = useState(null) // { key, x, y } position of the lifted tile inside the grid
  const st = useRef(null)
  const grid = useRef(null)
  const refs = useRef({})
  const prev = useRef({})
  // Slide tiles from where they were to their new spots.
  useLayoutEffect(() => {
    for (const t of list) {
      const el = refs.current[t.key]
      if (!el || drag?.key === t.key) continue
      const was = prev.current[t.key], now = { x: el.offsetLeft, y: el.offsetTop }
      if (was && (was.x !== now.x || was.y !== now.y)) {
        el.style.transition = 'none'
        el.style.transform = `translate(${was.x - now.x}px, ${was.y - now.y}px)`
        void el.offsetWidth
        el.style.transition = 'transform .22s ease'
        el.style.transform = ''
      }
    }
    prev.current = Object.fromEntries(list.map(t => [t.key, refs.current[t.key] ? { x: refs.current[t.key].offsetLeft, y: refs.current[t.key].offsetTop } : null]))
  })
  // The page listens while a tile is held: the tiles reorder under the finger, so the tile itself can't keep the pointer.
  const live = useRef({})
  live.current = { list, onMove }
  const down = (e, key) => {
    if (!reorder || (e.button !== undefined && e.button !== 0)) return
    e.preventDefault()
    const el = refs.current[key], g = grid.current.getBoundingClientRect()
    st.current = { key, id: e.pointerId, gx: e.clientX - g.left - el.offsetLeft, gy: e.clientY - g.top - el.offsetTop }
    setDrag({ key, x: el.offsetLeft, y: el.offsetTop })
    const mv = ev => { if (ev.pointerId === st.current?.id) move(ev) }
    const end = ev => {
      if (ev.pointerId !== st.current?.id) return
      window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', end); window.removeEventListener('pointercancel', end)
      up()
    }
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', end); window.addEventListener('pointercancel', end)
  }
  const move = e => {
    const s = st.current
    if (!s) return
    const { list, onMove } = live.current
    const g = grid.current.getBoundingClientRect()
    const x = e.clientX - g.left - s.gx, y = e.clientY - g.top - s.gy
    setDrag({ key: s.key, x, y })
    // The slot nearest the pointer takes the tile; the rest shift around it.
    let best = -1, bd = Infinity
    list.forEach((t, i) => {
      const el = refs.current[t.key]
      if (!el) return
      const cx = t.key === s.key ? prev.current[t.key]?.x ?? el.offsetLeft : el.offsetLeft
      const cy = t.key === s.key ? prev.current[t.key]?.y ?? el.offsetTop : el.offsetTop
      const d = Math.hypot(cx + el.offsetWidth / 2 - (e.clientX - g.left), cy + el.offsetHeight / 2 - (e.clientY - g.top))
      if (d < bd) { bd = d; best = i }
    })
    const from = list.findIndex(t => t.key === s.key)
    if (best >= 0 && best !== from) {
      const keys = list.map(t => t.key)
      keys.splice(from, 1); keys.splice(best, 0, s.key)
      onMove(keys)
    }
  }
  const up = () => { st.current = null; setDrag(null) }
  return (
    <div className={'tiles' + (reorder ? ' moving' : '')} ref={grid}>
      {list.map(t => {
        const lifted = drag?.key === t.key
        const el = refs.current[t.key]
        return (
          <button key={t.key} ref={el2 => { refs.current[t.key] = el2 }} className={'tile t-' + t.key + (lifted ? ' lifted' : '')}
            style={lifted && el ? { transform: `translate(${drag.x - el.offsetLeft}px, ${drag.y - el.offsetTop}px)`, transition: 'none' } : undefined}
            onClick={() => { if (!reorder) openTool(t.path) }}
            onPointerDown={e => down(e, t.key)}>
            <span className="tileicon" style={{ '--tool': `var(--tool-${t.key})` }}><ToolIcon k={t.key} /></span>
            <span className="tilename">{t.name}</span>
          </button>
        )
      })}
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
  if (k === 'guest-rooms') return (
    <svg {...p}><path d="M5 30V12M5 22h30v8M35 30v-8" /><path d="M5 22v-4a3 3 0 0 1 3-3h7a3 3 0 0 1 3 3v4" /><path d="M18 22v-3a3 3 0 0 1 3-3h10a4 4 0 0 1 4 4v2" /></svg>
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
      footer={<><button className="linkbtn" style={{ marginRight: 'auto' }} onClick={() => { onClose(); go('/reorder') }}>Reorder home screen</button><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy} onClick={save}>Save</button></>}>
      <div className="stack">
        <Field label="New PIN"><input className="in" type="password" inputMode="numeric" autoComplete="new-password" value={a} onChange={e => setA(digits(e.target.value))} autoFocus /></Field>
        <Field label="Again"><input className="in" type="password" inputMode="numeric" autoComplete="new-password" value={b} onChange={e => setB(digits(e.target.value))} onKeyDown={e => e.key === 'Enter' && save()} /></Field>
        {msg && <div className="formerr">{msg}</div>}
      </div>
    </Sheet>
  )
}
