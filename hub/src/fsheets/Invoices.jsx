import { useEffect, useRef, useState } from 'react'
import { sb } from '../lib/supabase.js'
import { listInvoices, getInvoice, createInvoice, saveInvoice, deleteInvoice, publicInvoice } from '../lib/club.js'
import { fmtDate, today } from '../lib/time.js'
import { Sheet, Field, ExitApp } from '../ui.jsx'
import { Frame, ChargeSheet } from './SheetEditor.jsx'
import { Paper, ZoomControl } from './Paper.jsx'
import { normalize, blankSheet, charges, DEFAULT_SETTINGS } from './model.js'
import { useFsSettings } from './settings.js'
import { buildDocx, download, fileName } from './docx.js'
import { useUnsaved, registerResolver, dropLeft } from '../lib/unsaved.js'

const STATUS = { draft: 'Draft', sent: 'Sent', paid: 'Paid' }
const linkFor = token => `${window.location.origin}/invoice/${token}`

export function InvoiceList({ go }) {
  const st = useFsSettings()
  const [list, setList] = useState(null)
  const [add, setAdd] = useState(false)
  const [err, setErr] = useState('')
  useEffect(() => { listInvoices().then(setList).catch(e => setErr(e.message)) }, [])
  return (
    <div className="shell fsx">
      <header className="shellbar">
        <ExitApp />
        <button className="hbtn" onClick={() => go('/function-sheets')}>‹ Function Sheets</button>
        <span className="barttl hide-sm">Invoices</span>
        <span className="grow" />
        <button className="hbtn" onClick={() => setAdd(true)}>+ Invoice</button>
      </header>
      <main className="fslist">
        {err && <div className="formerr">{err}</div>}
        {list && !list.length && <p className="cdempty">No invoices</p>}
        {(list || []).map(i => (
          <button key={i.id} className="fsrow" onClick={() => go(`/function-sheets/invoices/${i.id}`)}>
            <span className="fsdate"><b>{i.day ? fmtDate(i.day, { month: 'short', day: 'numeric' }) : ''}</b><small>{i.day ? i.day.slice(0, 4) : ''}</small></span>
            <span className="fsmain"><b>{i.head?.title || 'Invoice'}</b><small>{i.head?.contact || ''}</small></span>
            <span className={'chip' + (i.status === 'paid' ? ' ok' : i.status === 'sent' ? ' brass' : '')}>{STATUS[i.status]}</span>
          </button>
        ))}
      </main>
      {add && <NewInvoice st={st} onClose={() => setAdd(false)} onMade={i => go(`/function-sheets/invoices/${i.id}`)} />}
    </div>
  )
}

function NewInvoice({ st, onClose, onMade }) {
  const [title, setTitle] = useState('')
  const [day, setDay] = useState(today())
  const [err, setErr] = useState('')
  const make = async () => {
    try { onMade(await createInvoice({ day, head: { title: title.trim() }, data: blankSheet(st) })) } catch (e) { setErr(e.message) }
  }
  return (
    <Sheet title="New invoice" onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!title.trim()} onClick={make}>Create</button></>}>
      <div className="stack">
        <Field label="Event"><input className="in" value={title} onChange={e => setTitle(e.target.value)} autoFocus /></Field>
        <Field label="Date"><input className="in" type="date" value={day} onChange={e => e.target.value && setDay(e.target.value)} /></Field>
        {err && <div className="formerr">{err}</div>}
      </div>
    </Sheet>
  )
}

registerResolver('invoice', {
  save: e => saveInvoice(e.data.id, e.data.patch),
  discard: async e => { if (e.before?.patch) await saveInvoice(e.data.id, e.before.patch) },
})

// Invoice editor: the same sheet, with actual counts, consumption and extra charges. The function sheet it came from stays as it was.
export function InvoiceEditor({ go, id, back: backTo = '/function-sheets/invoices', noSend }) {
  const st = useFsSettings()
  const [inv, setInv] = useState(null)
  const [state, setState] = useState('')
  const [modal, setModal] = useState(null) // 'more' | 'send' | 'delete' | { charge }
  const [err, setErr] = useState('')
  const timer = useRef(null)
  const pending = useRef(null)
  const savedCopy = useRef(null)
  const fields = x => ({ head: x.head, data: x.data, status: x.status, sent_at: x.sent_at })
  const push = async () => {
    const n = pending.current
    if (!n) return
    clearTimeout(timer.current); pending.current = null
    try { await saveInvoice(id, fields(n)); savedCopy.current = n; setState('saved'); dropLeft(['invoice-' + id]) } catch (e) { setState(e.message); throw e }
  }
  useEffect(() => { getInvoice(id).then(i => { if (!i) return setErr('This invoice is gone.'); savedCopy.current = i; setInv({ ...i, data: normalize(i.data, st) }) }).catch(e => setErr(e.message)) }, [id]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { clearTimeout(timer.current); push().catch(() => {}) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useUnsaved('invoice-' + id, {
    autosave: true,
    dirty: () => !!pending.current,
    save: push,
    stash: () => pending.current && { id: 'invoice-' + id, kind: 'invoice', label: `Invoice: ${pending.current.head?.title || 'untitled'}`, data: { id, patch: fields(pending.current) }, before: savedCopy.current && { patch: fields(savedCopy.current) } },
  })
  if (err) return <Frame go={() => go(backTo)}><div className="formerr" style={{ margin: 24 }}>{err}</div></Frame>
  if (!inv) return <div className="shell" />

  const save = patch => {
    const next = { ...inv, ...patch }
    setInv(next); setState('saving')
    pending.current = next
    clearTimeout(timer.current)
    timer.current = setTimeout(() => { push().catch(() => {}) }, 600)
  }
  const setData = fn => save({ data: fn(inv.data) })
  const word = async () => {
    setModal(null)
    const blob = await buildDocx({ sheets: [{ head: inv.head, day: inv.day, data: inv.data, invoice: true }], st, title: `Invoice ${inv.head.title || ''}` })
    download(blob, fileName(`Invoice ${inv.head.title || ''} ${inv.day || ''}`) + '.docx')
  }
  const back = () => go(backTo)
  return (
    <div className="shell fsx">
      <header className="shellbar">
        <ExitApp />
        <button className="hbtn" onClick={back}>{backTo === '/guest-rooms' ? '‹ Guest Rooms' : '‹ Invoices'}</button>
        <span className="barttl ellip">{inv.head.title || 'Invoice'}</span>
        <span className="grow" />
        {state && <span className="savest">{state === 'saving' ? 'Saving…' : state === 'saved' ? 'Saved' : state}</span>}
        <span className={'chip' + (inv.status === 'paid' ? ' ok' : '')}>{STATUS[inv.status]}</span>
        <button className="hbtn" disabled={noSend} onClick={() => setModal('send')}>Send</button>
        <button className="hbtn" onClick={() => setModal('more')}>More</button>
      </header>
      <ZoomControl />
      <div className="paperwrap">
        <Paper invoice st={st} day={inv.day} data={inv.data} head={inv.head} onHead={(k, v) => save({ head: { ...inv.head, [k]: v } })}
          setData={setData} onOpenCharge={c => setModal({ charge: c })} />
      </div>
      {modal === 'more' && (
        <Sheet title="More" onClose={() => setModal(null)}>
          <div className="stack">
            <Field label="Status">
              <select className="in" value={inv.status} onChange={e => save({ status: e.target.value })}>{Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
            </Field>
            <button className="btn big" onClick={word}>Word</button>
            <button className="btn big" onClick={() => { setModal(null); setTimeout(() => window.print(), 50) }}>Print or PDF</button>
            <button className="btn big danger" onClick={() => setModal('delete')}>Delete invoice</button>
          </div>
        </Sheet>
      )}
      {modal === 'delete' && (
        <Sheet title="Delete this invoice?" onClose={() => setModal(null)}
          footer={<><button className="btn" onClick={() => setModal(null)}>Cancel</button><button className="btn danger" onClick={async () => { await deleteInvoice(id); back() }}>Delete</button></>}>
          <p style={{ margin: 0 }}>The link stops working. The function sheet stays.</p>
        </Sheet>
      )}
      {modal === 'send' && <SendSheet inv={inv} onClose={() => setModal(null)} onSent={() => save({ status: inv.status === 'paid' ? 'paid' : 'sent', sent_at: new Date().toISOString() })} />}
      {modal?.charge && <ChargeSheet row={modal.charge} st={st} calc={charges(inv.data, st).rows.find(r => r.id === modal.charge.id)} onClose={() => setModal(null)}
        onSave={row => { setData(x => ({ ...x, charges: x.charges.some(c => c.id === row.id) ? x.charges.map(c => (c.id === row.id ? row : c)) : [...x.charges, row] })); setModal(null) }}
        onRemove={() => { setData(x => ({ ...x, charges: x.charges.filter(c => c.id !== modal.charge.id) })); setModal(null) }} />}
    </div>
  )
}

function SendSheet({ inv, onClose, onSent }) {
  const link = linkFor(inv.token)
  const [to, setTo] = useState(inv.head.email || '')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [copied, setCopied] = useState(false)
  const email = async () => {
    setBusy(true); setMsg('')
    const { data, error } = await sb.functions.invoke('invoice-send', { body: { id: inv.id, to, origin: window.location.origin } })
    setBusy(false)
    if (error || !data?.ok) { let m = 'The email didn\'t send. Copy the link instead.'; try { const j = await error?.context?.json(); if (j?.error) m = j.error } catch { /* keep */ } return setMsg(m) }
    onSent(); setMsg(data.emailed ? `Sent to ${to}.` : 'The email didn\'t send. Copy the link instead.')
  }
  const copy = async () => { try { await navigator.clipboard.writeText(link); setCopied(true); onSent() } catch { /* select instead */ } }
  return (
    <Sheet title="Send invoice" onClose={onClose} footer={<button className="btn primary" onClick={onClose}>Done</button>}>
      <div className="stack">
        <div className="copyrow">
          <input className="in" readOnly value={link} onFocus={e => e.target.select()} aria-label="Invoice link" />
          <button className="btn" onClick={copy}>{copied ? 'Copied' : 'Copy link'}</button>
        </div>
        <div className="copyrow">
          <input className="in" type="email" value={to} onChange={e => setTo(e.target.value)} aria-label="Email to" placeholder="Email" />
          <button className="btn" disabled={busy || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)} onClick={email}>Email</button>
        </div>
        {msg && <p style={{ margin: 0 }}>{msg}</p>}
      </div>
    </Sheet>
  )
}

// Public link: one invoice, read-only, no sign-in.
export function PublicInvoice({ token }) {
  const [inv, setInv] = useState(null)
  const [err, setErr] = useState('')
  useEffect(() => { publicInvoice(token).then(d => (d ? setInv(d) : setErr('This invoice link is no longer active.'))).catch(() => setErr('This invoice link is no longer active.')) }, [token])
  if (err) return <div className="shell"><main className="soon"><p>{err}</p></main></div>
  if (!inv) return <div className="shell" />
  const st = { ...DEFAULT_SETTINGS, ...(inv.settings || {}) }
  const data = normalize(inv.data, st)
  return (
    <div className="shell fsx pubinv">
      <header className="shellbar"><span className="brand">Applebrook Golf Club</span><span className="grow" /><button className="hbtn" onClick={() => window.print()}>Print</button></header>
      <div className="paperwrap"><Paper invoice ro st={st} day={inv.day} data={data} head={inv.head || {}} /></div>
    </div>
  )
}
