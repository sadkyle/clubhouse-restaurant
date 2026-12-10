import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { sheetsInRange, diningRooms, getWeek, saveWeek, publishWeek } from '../lib/club.js'
import { canEdit } from '../lib/access.js'
import { today, addDays } from '../lib/time.js'
import { useUnsaved, registerResolver, dropLeft } from '../lib/unsaved.js'
import { Sheet, ExitApp, SaveAsk } from '../ui.jsx'
import { uid } from './model.js'
import { useFsSettings } from './settings.js'
import { mondayOf, weekTitle, weekRange, dayName, monthDay, buildWeek } from './hurricane.js'
import { emailPacket } from './send.js'
import { NewSheet } from './NewSheet.jsx'

registerResolver('hurricane', {
  save: async e => { await saveWeek(e.data.week, e.data.data) },
  discard: () => {},
})

const weekParam = () => { const w = new URLSearchParams(window.location.search).get('week'); return w && /^\d{4}-\d{2}-\d{2}$/.test(w) ? mondayOf(w) : mondayOf(today()) }
const stamp = iso => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })

// Function Sheets landing page: T's "Hurricane Sheet", the week at a glance.
// Lines fill in from function sheets; Edit opens the page like a Word document.
// Unpublished weeks save as she types. A published week asks before editing and saves on Done.
export function Hurricane({ acc, go }) {
  const editor = canEdit(acc.me, acc.tools, 'function-sheets')
  const st = useFsSettings()
  const [mon, setMon] = useState(weekParam)
  const [loaded, setLoaded] = useState(null) // { mon, events, sheets }
  const [rooms, setRooms] = useState([])
  const [week, setWeek] = useState(null)     // fsheets.weeks row or {}
  const [data, setData] = useState({})        // the week's edits, as shown
  const [editing, setEditing] = useState(false)
  const [modal, setModal] = useState(null)    // 'unlock' | 'publish' | 'new' | 'more' | 'leave' | 'sent' | { time }
  const [state, setState] = useState('')
  const [err, setErr] = useState('')
  const pending = useRef(null)
  const timer = useRef(null)

  useEffect(() => { diningRooms().then(setRooms).catch(() => {}) }, [])
  useEffect(() => {
    let on = true
    setLoaded(null); setWeek(null); setErr('')
    Promise.all([sheetsInRange(mon, addDays(mon, 6)), getWeek(mon)]).then(([s, w]) => {
      if (!on) return
      setLoaded({ mon, ...s }); setWeek(w || {}); setData(w?.data || {})
    }).catch(e => on && setErr(e.message))
    return () => { on = false }
  }, [mon])

  const published = !!week?.published_at
  const push = async () => {
    const x = pending.current
    if (!x) return
    clearTimeout(timer.current); pending.current = null
    setState('Saving…')
    try { const w = await saveWeek(x.week, x.data); setWeek(cur => (cur && w.week_start === mon ? { ...cur, ...w } : cur)); setState('Saved'); dropLeft(['hurricane']) } catch (e) { setState(e.message); throw e }
  }
  useEffect(() => () => { clearTimeout(timer.current); if (!published) push().catch(() => {}) }, [mon]) // eslint-disable-line react-hooks/exhaustive-deps
  useUnsaved('hurricane', {
    autosave: !published,
    dirty: () => !!pending.current,
    save: push,
    stash: () => pending.current && { id: 'hurricane', kind: 'hurricane', label: `Hurricane Sheet, week of ${weekRange(pending.current.week)}`, data: pending.current },
  })
  const change = fn => {
    const next = fn(data)
    setData(next)
    pending.current = { week: mon, data: next }
    clearTimeout(timer.current)
    if (published) { setState('Unsaved'); return }
    setState('Saving…')
    timer.current = setTimeout(() => { push().catch(() => {}) }, 700)
  }
  const edit = (key, patch) => change(d => ({ ...d, edits: { ...(d.edits || {}), [key]: { ...(d.edits || {})[key], ...patch } } }))
  const editExtra = (id, patch) => change(d => ({ ...d, extra: (d.extra || []).map(x => (x.id === id ? { ...x, ...patch } : x)) }))
  const addLine = (day, at) => change(d => ({ ...d, extra: [...(d.extra || []), { id: uid(), day, time: '', text: '', hl: false, at }] }))
  const dropExtra = id => change(d => ({ ...d, extra: (d.extra || []).filter(x => x.id !== id) }))

  const roomsOf = ev => (ev.rooms || []).map(k => rooms.find(r => r.key === k)?.name || k).join(', ')
  const days = useMemo(() => (loaded ? buildWeek(mon, loaded.events, loaded.sheets, roomsOf, data) : []), [loaded, data, rooms]) // eslint-disable-line react-hooks/exhaustive-deps

  const toWeek = m => {
    if (editing && pending.current && published) { setModal({ leave: m }); return }
    setEditing(false); setMon(m); window.history.replaceState(null, '', `/function-sheets?week=${m}`)
  }
  const startEdit = () => (published ? setModal('unlock') : setEditing(true))
  const done = async () => {
    try {
      await push()
      setEditing(false)
      if (published && st.emailPackets) setModal('sent')
    } catch { /* state shows it */ }
  }
  const publish = async () => {
    try {
      clearTimeout(timer.current); pending.current = null
      const w = await publishWeek(mon, data, acc.me?.id)
      setWeek(w); setEditing(false); setModal(null); setState('')
      if (st.emailPackets) await emailPacket({ week: mon }).catch(e => setErr(e.message))
    } catch (e) { setErr(e.message) }
  }
  const openLine = l => { if (l.linked && !editing) go(`/function-sheets/${l.ev.id}?day=${l.day}`) }
  const thisWeek = mondayOf(today())
  const visible = editor || published
  const dist = (st.distribution || []).map(d => d.name).filter(Boolean)

  return (
    <div className="shell fsx">
      <header className="shellbar">
        <ExitApp />
        <span className="barttl hide-sm">Function Sheets</span>
        <span className="grow" />
        {state && editing && <span className="savest">{state}</span>}
        {editor && !editing && <button className="hbtn" onClick={() => setModal('new')}>+ New sheet</button>}
        {editor && !editing && <button className="hbtn" onClick={startEdit}>Edit</button>}
        {editor && editing && <button className="hbtn primary" onClick={done}>Done</button>}
        {editor && !editing && !published && <button className="hbtn" onClick={() => setModal('publish')}>Publish</button>}
        {!editing && <button className="hbtn" onClick={() => setModal('more')}>More</button>}
      </header>
      <nav className="hwk">
        <button className="hwkarrow" aria-label="Previous week" onClick={() => toWeek(addDays(mon, -7))}>‹</button>
        <div className="hwkmid">
          <b>{weekRange(mon)}</b>
          {week && <span className={'chip' + (published ? ' ok' : '')}>{published ? `Published ${stamp(week.published_at)}` : 'Unpublished'}</span>}
          {mon !== thisWeek && <button className="linkbtn" onClick={() => toWeek(thisWeek)}>This week</button>}
        </div>
        <button className="hwkarrow" aria-label="Next week" onClick={() => toWeek(addDays(mon, 7))}>›</button>
      </nav>
      {err && <div className="formerr" style={{ margin: '0 16px' }}>{err}</div>}
      <div className="paperwrap">
        {loaded && !visible && <p className="cdempty">Not published</p>}
        {loaded && visible && (
          <HurricanePage mon={mon} days={days} dist={dist} editing={editing} onOpen={openLine}
            onEdit={edit} onEditExtra={editExtra} onAdd={addLine} onDrop={dropExtra} onTimeDiff={(l, prev) => setModal({ time: l, prev })} />
        )}
      </div>

      {modal === 'new' && <NewSheet go={go} mon={mon} onClose={() => setModal(null)} />}
      {modal === 'more' && (
        <Sheet title="More" onClose={() => setModal(null)}>
          <div className="stack">
            <button className="btn big" onClick={() => go(`/function-sheets/packet?week=${mon}`)}>Packet</button>
            {editor && <button className="btn big" onClick={() => go('/function-sheets/events')}>All events</button>}
            {editor && <button className="btn big" onClick={() => go('/function-sheets/invoices')}>Invoices</button>}
            {editor && <button className="btn big" onClick={() => go('/function-sheets/packages')}>Package library</button>}
            {editor && <button className="btn big" onClick={() => go('/function-sheets/settings')}>Settings</button>}
          </div>
        </Sheet>
      )}
      {modal === 'unlock' && (
        <Sheet title="This packet has already been published. Edit anyway?" onClose={() => setModal(null)}
          footer={<><button className="btn" onClick={() => setModal(null)}>Cancel</button><button className="btn primary" onClick={() => { setEditing(true); setModal(null) }}>Edit</button></>} />
      )}
      {modal === 'publish' && (
        <Sheet title={`Publish ${weekRange(mon)}?`} onClose={() => setModal(null)}
          footer={<><button className="btn" onClick={() => setModal(null)}>Cancel</button><button className="btn primary" onClick={publish}>Publish</button></>} />
      )}
      {modal === 'sent' && (
        <Sheet title="Saved. Resend the packet?" onClose={() => setModal(null)}
          footer={<><button className="btn" onClick={() => setModal(null)}>Not now</button><button className="btn primary" onClick={async () => { setModal(null); await emailPacket({ week: mon }).catch(e => setErr(e.message)) }}>Resend packet</button></>} />
      )}
      {modal?.leave && (
        <SaveAsk onCancel={() => setModal(null)}
          onDiscard={() => { const m = modal.leave; pending.current = null; setModal(null); setEditing(false); setMon(m); window.history.replaceState(null, '', `/function-sheets?week=${m}`) }}
          onSave={async () => { const m = modal.leave; await push(); setModal(null); setEditing(false); setMon(m); window.history.replaceState(null, '', `/function-sheets?week=${m}`) }} />
      )}
      {modal?.time && (
        <Sheet title="This time is different from the one scheduled on the function sheet." onClose={() => { edit(modal.time.key, { time: modal.prev }); setModal(null) }}
          footer={<>
            <button className="btn" onClick={() => { edit(modal.time.key, { time: modal.prev }); setModal(null) }}>Cancel</button>
            <button className="btn" onClick={() => setModal(null)}>OK</button>
            <button className="btn primary" onClick={async () => {
              const l = modal.time
              edit(l.key, { time: modal.prev })
              setModal(null)
              setTimeout(async () => { await push().catch(() => {}); go(`/function-sheets/${l.ev.id}?day=${l.day}`) }, 0)
            }}>Edit Function Sheet Time</button>
          </>} />
      )}
    </div>
  )
}

// The page itself, in T's Word format. Read-only unless editing.
export function HurricanePage({ mon, days, dist = [], editing, onOpen, onEdit, onEditExtra, onAdd, onDrop, onTimeDiff, print }) {
  return (
    <article className="paper hur">
      <h1 className="hurtitle">{weekTitle(mon)}</h1>
      <table className="hurtab">
        <colgroup><col style={{ width: '22%' }} /><col /></colgroup>
        {days.map(d => {
          const shown = d.lines.filter(l => editing || !l.hidden)
          return (
            <tbody key={d.day} className={d.past ? 'past' : ''}>
              <tr className="hday">
                <td>{dayName(d.day)}</td>
                <td>{monthDay(d.day)}{editing && <button className="mini hadd noprint" aria-label={`Add a line on ${dayName(d.day)}`} onClick={() => onAdd(d.day, -1)}>+</button>}</td>
              </tr>
              {shown.map(l => <Line key={l.key} l={l} editing={editing} onOpen={onOpen} onEdit={onEdit} onEditExtra={onEditExtra} onAdd={onAdd} onDrop={onDrop} onTimeDiff={onTimeDiff} print={print} />)}
              {!shown.length && <tr className="hline empty"><td /><td /></tr>}
            </tbody>
          )
        })}
      </table>
      {!!dist.length && <p className="hurdist">Distribution: {dist.join(', ')}</p>}
    </article>
  )
}

function Line({ l, editing, onOpen, onEdit, onEditExtra, onAdd, onDrop, onTimeDiff, print }) {
  const set = patch => (l.extra ? onEditExtra(l.key, patch) : onEdit(l.key, patch))
  const before = useRef(null)
  const cls = 'hline' + (l.past ? ' past' : '') + (l.hidden ? ' hid' : '') + (l.linked && !editing ? ' link' : '')
  if (!editing) return (
    <tr className={cls} onClick={() => onOpen?.(l)}>
      <td className="htime">{l.time}</td>
      <td className="htext"><span className={l.hl ? 'hl' : ''}>{l.text}</span>{l.linked && !print && <span className="chip ok hchip noprint">Sheet</span>}</td>
    </tr>
  )
  return (
    <tr className={cls}>
      <td className="htime">
        <AutoText value={l.time} aria="Time" onFocus={() => { before.current = l.time }} onChange={v => set({ time: v })}
          onBlur={() => { if (l.linked && l.time !== before.current && l.time.trim() !== l.auto.time.trim()) onTimeDiff(l, before.current) }} />
      </td>
      <td className="htext">
        <AutoText value={l.text} aria="Line" className={l.hl ? 'hl' : ''} onChange={v => set({ text: v })} />
        <span className="htools noprint">
          {l.linked && <span className="chip ok hchip">Sheet</span>}
          <button className={'mini hlbtn' + (l.hl ? ' on' : '')} aria-label="Highlight" aria-pressed={l.hl} onClick={() => set({ hl: !l.hl })} />
          <button className="mini" aria-label="Add a line below" onClick={() => onAdd(l.day, l.sort + 0.5)}>+</button>
          {l.linked
            ? <button className="mini del" aria-label={l.hidden ? 'Show line' : 'Hide line'} onClick={() => onEdit(l.key, { hidden: !l.hidden })}>{l.hidden ? '↺' : '×'}</button>
            : <button className="mini del" aria-label="Remove line" onClick={() => onDrop(l.key)}>×</button>}
        </span>
      </td>
    </tr>
  )
}

// Text that edits in place and grows with its lines, like a Word table cell.
function AutoText({ value, onChange, onFocus, onBlur, className = '', aria }) {
  const ref = useRef(null)
  useLayoutEffect(() => { const el = ref.current; if (el) { el.style.height = '0px'; el.style.height = el.scrollHeight + 'px' } })
  return <textarea ref={ref} rows={1} className={'cell ' + className} aria-label={aria} value={value} spellCheck onFocus={onFocus} onBlur={onBlur} onChange={e => onChange(e.target.value)} />
}
