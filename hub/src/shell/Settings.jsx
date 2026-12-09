import { useEffect, useState } from 'react'
import { sb, shell } from '../lib/supabase.js'
import { TOOLS, PERMS, ROLE_LABEL, INV_PERMS, INV_DEFAULT } from '../lib/access.js'
import { Sheet, Switch, Field } from '../ui.jsx'

async function admin(body) {
  const { data, error } = await sb.functions.invoke('shell-admin', { body: { ...body, origin: window.location.origin } })
  if (error) {
    let msg = error.message
    try { const j = await error.context.json(); if (j?.error) msg = j.error } catch { /* keep */ }
    throw new Error(msg)
  }
  return data
}

// Inventory and Wine Menu run their own sign-in, so the hub's login switch doesn't apply to them.
const EXTERNAL = ['inventory', 'winemenu']
const profiles = () => sb.schema('public').from('profiles')
const toolName = k => [...TOOLS, ...PERMS].find(t => t.key === k)?.name || k

export function SettingsPage({ acc, onHome, onReorder }) {
  const [open, setOpen] = useState('users')
  const [users, setUsers] = useState(null)
  const [pinSet, setPinSet] = useState(false)
  const [err, setErr] = useState('')
  const [sheet, setSheet] = useState(null) // { user } | { add: true } | { pin: true }
  const load = async () => {
    try { const d = await admin({ action: 'list' }); setUsers(d.users); setPinSet(d.pinSet) } catch (e) { setErr(e.message); setUsers([]) }
  }
  useEffect(() => { load() }, [])

  const setLogin = async (key, on) => {
    const { error } = await shell.from('tools').update({ login_required: on }).eq('key', key)
    if (error) setErr(error.message); else acc.reload()
  }
  const openList = acc.tools.filter(t => !t.login_required && !EXTERNAL.includes(t.key)).map(t => t.name)
  const loginSummary = openList.length ? `Open: ${openList.join(', ')}` : 'Every tool needs a login'
  const others = (users || []).filter(u => u.role !== 'owner')

  const Sec = ({ k, title, summary, children }) => (
    <section className={'setsec' + (open === k ? ' on' : '')}>
      <button className="setsechd" aria-expanded={open === k} onClick={() => setOpen(open === k ? null : k)}>
        <b>{title}</b><small>{summary}</small><i>{open === k ? '▴' : '▾'}</i>
      </button>
      {open === k && <div className="setsecbody">{children}</div>}
    </section>
  )

  return (
    <div className="shell">
      <header className="shellbar">
        <button className="hbtn" onClick={onHome}>‹ Home</button>
        <span className="barttl">Settings</span>
        <span className="grow" />
      </header>
      <main className="setwrap">
        {err && <div className="formerr">{err}</div>}
        <section className="setsec">
          <button className="setsechd" onClick={onReorder}><b>Reorder home screen</b><small /><i>›</i></button>
        </section>
        <Sec k="users" title="Users" summary={users ? `${others.length} ${others.length === 1 ? 'person' : 'people'}` : ''}>
          <div className="userlist">
            {(users || []).map(u => (
              <button key={u.id} className="userrow" disabled={u.role === 'owner'} onClick={() => setSheet({ user: u })}>
                <span className="un"><b>{u.name || u.email}</b><small>{u.email}</small></span>
                <span className="ua">{u.role === 'owner' ? 'All tools' : (u.apps || []).map(toolName).join(', ') || 'No tools'}</span>
                <span className={'chip' + (u.joined || u.role === 'owner' ? '' : ' brass')}>{u.joined || u.role === 'owner' ? ROLE_LABEL[u.role] : 'Invited'}</span>
              </button>
            ))}
          </div>
          <button className="btn primary" onClick={() => setSheet({ add: true })}>Add user</button>
        </Sec>
        <Sec k="logins" title="Logins" summary={loginSummary}>
          {acc.tools.filter(t => !EXTERNAL.includes(t.key)).map(t => (
            <div className="toggle" key={t.key}>
              <span><b>{t.name}</b></span>
              <span className="swrow"><small>{t.login_required ? 'Login required' : 'Open to anyone'}</small><Switch on={t.login_required} label={`${t.name} login required`} onChange={v => setLogin(t.key, v)} /></span>
            </div>
          ))}
        </Sec>
        <Sec k="pin" title="Host stand PIN" summary={pinSet ? 'Set' : 'Not set'}>
          <div className="toggle">
            <span><b>Reservations PIN</b></span>
            <button className="btn" onClick={() => setSheet({ pin: true })}>{pinSet ? 'Change PIN' : 'Set PIN'}</button>
          </div>
        </Sec>
      </main>
      {sheet?.pin && <PinSheet onClose={() => setSheet(null)} onSaved={() => { setPinSet(true); setSheet(null) }} />}
      {(sheet?.add || sheet?.user) && <UserSheet user={sheet.user} onClose={() => setSheet(null)} onChanged={load} />}
    </div>
  )
}

function UserSheet({ user, onClose, onChanged }) {
  const editing = !!user
  const [name, setName] = useState(user?.name || '')
  const [email, setEmail] = useState(user?.email || '')
  const [role, setRole] = useState(user?.role || 'manager')
  const [apps, setApps] = useState(user?.apps || [])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [done, setDone] = useState(null) // { emailed, link, existing }
  const [ask, setAsk] = useState(false)
  const [inv, setInv] = useState(editing ? null : INV_DEFAULT) // inventory app permissions
  const [invOpen, setInvOpen] = useState(false)
  useEffect(() => {
    if (!editing) return
    profiles().select('perms').eq('id', user.id).maybeSingle().then(({ data }) => setInv(data?.perms || {}))
  }, [editing, user?.id])
  const hasInv = apps.includes('inventory')
  // The inventory app keeps its own profile row; the hub keeps it in step (Inventory on: enabled with these permissions, off: disabled).
  const syncInv = async (match, on) => {
    if (role === 'owner') return
    const patch = on ? { perms: inv || {}, disabled: false } : { disabled: true }
    const { error } = await profiles().update(patch).match(match)
    if (error) throw new Error(error.message)
  }
  const choices = TOOLS.filter(t => !(role === 'public' && t.key === 'reservations'))
  const perms = PERMS.filter(p => role === 'manager' && apps.includes(p.tool))
  const toggle = k => setApps(a => {
    const next = a.includes(k) ? a.filter(x => x !== k) : [...a, k]
    return next.filter(x => { const p = PERMS.find(q => q.key === x); return !p || next.includes(p.tool) })
  })
  // Two or more tools always come with the hub; with one tool the hub is optional.
  const toolCount = apps.filter(k => TOOLS.some(t => t.key === k)).length
  const hubOn = toolCount > 1 || apps.includes('hub')
  const pickRole = r => { setRole(r); if (r === 'public') setApps(a => a.filter(x => x !== 'reservations' && !PERMS.some(p => p.key === x))) }

  const save = async () => {
    setBusy(true); setErr('')
    try {
      if (editing) {
        const { error } = await shell.from('users').update({ name: name.trim(), role, apps }).eq('id', user.id)
        if (error) throw new Error(error.message)
        if (hasInv || (user.apps || []).includes('inventory')) await syncInv({ id: user.id }, hasInv)
        onChanged(); onClose()
      } else {
        const d = await admin({ action: 'invite', name, email, role, apps })
        await syncInv({ email: email.trim().toLowerCase() }, hasInv).catch(() => {})
        setDone(d); onChanged()
      }
    } catch (e) { setErr(e.message) }
    setBusy(false)
  }
  const resend = async () => {
    setBusy(true); setErr('')
    try { setDone(await admin({ action: 'resend', id: user.id })) } catch (e) { setErr(e.message) }
    setBusy(false)
  }
  const remove = async () => {
    setBusy(true)
    const { error } = await shell.from('users').delete().eq('id', user.id)
    if (!error && (user.apps || []).includes('inventory')) await syncInv({ id: user.id }, false).catch(() => {})
    setBusy(false)
    if (error) return setErr(error.message)
    onChanged(); onClose()
  }

  if (done) return (
    <Sheet title={done.existing ? 'User added' : 'Invite ready'} onClose={onClose} footer={<button className="btn primary" onClick={onClose}>Done</button>}>
      <div className="stack">
        <p style={{ margin: 0 }}>{done.emailed ? `Email sent to ${email || user?.email}.` : `The email didn't send. Share this link with ${name || user?.name}.`}</p>
        {!done.emailed && <CopyLink link={done.link} />}
      </div>
    </Sheet>
  )

  if (ask) return (
    <Sheet title={`Remove ${user.name || user.email}?`} onClose={() => setAsk(false)}
      footer={<><button className="btn" onClick={() => setAsk(false)}>Cancel</button><button className="btn danger" disabled={busy} onClick={remove}>Remove</button></>}>
      <p style={{ margin: 0 }}>They lose access to every hub tool.</p>
    </Sheet>
  )

  return (
    <Sheet title={editing ? user.name || user.email : 'Add user'} onClose={onClose}
      footer={<>
        {editing && <button className="btn danger" style={{ marginRight: 'auto' }} onClick={() => setAsk(true)}>Remove</button>}
        {editing && !user.joined && <button className="btn" disabled={busy} onClick={resend}>Resend invite</button>}
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn primary" disabled={busy || !name.trim() || (!editing && !email.trim())} onClick={save}>{editing ? 'Save' : 'Send invite'}</button>
      </>}>
      <div className="stack">
        <Field label="Name"><input className="in" value={name} onChange={e => setName(e.target.value)} autoFocus={!editing} /></Field>
        <Field label="Email"><input className="in" type="email" value={email} onChange={e => setEmail(e.target.value)} disabled={editing} /></Field>
        <Field label="Role">
          <select className="in" value={role} onChange={e => pickRole(e.target.value)}>
            <option value="manager">Manager</option>
            <option value="public">Public view-only</option>
          </select>
        </Field>
        <div>
          <span className="lbl">Access</span>
          <div className="appchecks">
            <label className={'appcheck' + (hubOn ? ' on' : '')}>
              <input type="checkbox" checked={hubOn} disabled={toolCount > 1} onChange={() => toggle('hub')} />Hub home screen
            </label>
            <label className={'appcheck' + (apps.includes('dashboard') ? ' on' : '')}>
              <input type="checkbox" checked={apps.includes('dashboard')} onChange={() => toggle('dashboard')} />Manager dashboard
            </label>
          </div>
        </div>
        <div>
          <span className="lbl">Apps</span>
          <div className="appchecks">
            {choices.map(t => (
              <label key={t.key} className={'appcheck' + (apps.includes(t.key) ? ' on' : '')}>
                <input type="checkbox" checked={apps.includes(t.key)} onChange={() => toggle(t.key)} />{t.name}
              </label>
            ))}
            {perms.map(t => (
              <label key={t.key} className={'appcheck sub' + (apps.includes(t.key) ? ' on' : '')}>
                <input type="checkbox" checked={apps.includes(t.key)} onChange={() => toggle(t.key)} />{t.name}
              </label>
            ))}
          </div>
        </div>
        {hasInv && role !== 'owner' && (invOpen && inv ? (
          <div className="invperms">
            <span className="lbl">Inventory permissions</span>
            {INV_PERMS.map(([group, list]) => (
              <div key={group} className="invgroup">
                <b>{group}</b>
                <div className="appchecks">
                  {list.map(([k, label]) => (
                    <label key={k} className={'appcheck sm' + (inv[k] ? ' on' : '')}>
                      <input type="checkbox" checked={!!inv[k]} onChange={e => setInv(x => ({ ...x, [k]: e.target.checked }))} />{label}
                    </label>
                  ))}
                </div>
              </div>
            ))}
          </div>
        ) : <button type="button" className="linkbtn" style={{ alignSelf: 'flex-start' }} disabled={!inv} onClick={() => setInvOpen(true)}>Inventory permissions</button>)}
        {err && <div className="formerr">{err}</div>}
      </div>
    </Sheet>
  )
}

function CopyLink({ link }) {
  const [copied, setCopied] = useState(false)
  return (
    <div className="copyrow">
      <input className="in" readOnly value={link} onFocus={e => e.target.select()} />
      <button className="btn" onClick={async () => { try { await navigator.clipboard.writeText(link); setCopied(true) } catch { /* select instead */ } }}>{copied ? 'Copied' : 'Copy'}</button>
    </div>
  )
}

function PinSheet({ onClose, onSaved }) {
  const [pin, setPin] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const save = async () => {
    setBusy(true); setErr('')
    try { await admin({ action: 'set_pin', pin }); onSaved() } catch (e) { setErr(e.message) }
    setBusy(false)
  }
  return (
    <Sheet title="Host stand PIN" onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy || !/^\d{4,8}$/.test(pin)} onClick={save}>Save</button></>}>
      <div className="stack">
        <Field label="New PIN"><input className="in pin" inputMode="numeric" autoFocus value={pin} onChange={e => { setPin(e.target.value.replace(/\D/g, '').slice(0, 8)); setErr('') }} /></Field>
        {err && <div className="formerr">{err}</div>}
      </div>
    </Sheet>
  )
}
