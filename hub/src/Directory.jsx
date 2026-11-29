// v10 directory: search members and guests by name, member number or type; open a profile.
import { Fragment, useEffect, useState } from 'react'
import { res, must } from './lib/supabase.js'
import { PersonSheet } from './Sheets.jsx'
import { STATUS_NOTE } from './People.jsx'
import { can } from './lib/service.js'
import { Sheet } from './ui.jsx'

const lf = p => `${p.last_name}${p.first_name ? ', ' + p.first_name : ''}`
const initials = p => `${(p.first_name || '')[0] || ''}${(p.last_name || '')[0] || ''}`.toUpperCase()

export function DirectoryPage({ ctx, onClose }) {
  const [q, setQ] = useState('')
  const [rows, setRows] = useState([])
  const [open, setOpen] = useState(null)
  const [tick, setTick] = useState(0)
  const [showFormer, setShowFormer] = useState(false)
  useEffect(() => {
    let live = true
    const t = setTimeout(async () => {
      const s = q.trim().replace(/[%_,()]/g, '')
      let query = res.from('people').select('*').order('last_name').order('first_name').limit(200)
      if (!showFormer) query = query.neq('status', 'former')
      if (s) {
        const w = s.split(/\s+/)
        query = w.length > 1 ? query.ilike('first_name', `${w[0]}%`).ilike('last_name', `${w.slice(1).join(' ')}%`)
          : query.or(`first_name.ilike.%${s}%,last_name.ilike.%${s}%,member_number.ilike.${s}%,membership_type.ilike.%${s}%`)
      }
      try { const r = await must(query); if (live) setRows(r) } catch { if (live) setRows([]) }
    }, 180)
    return () => { live = false; clearTimeout(t) }
  }, [q, tick, showFormer])
  return (
    <div className="page">
      <div className="pageinner">
        <div className="row" style={{ marginBottom: 12 }}>
          <h1 style={{ fontSize: 24 }}>Directory</h1>
          <label className="row" style={{ marginLeft: 'auto', gap: 6 }}><input type="checkbox" checked={showFormer} onChange={e => setShowFormer(e.target.checked)} /><span className="note">Show former members</span></label>
          {onClose && <button className="btn hide-sm" onClick={onClose}>Back to service</button>}
        </div>
        <input className="in" style={{ marginBottom: 10 }} autoFocus placeholder="Search by name, member #, or type…" aria-label="Search directory" value={q} onChange={e => setQ(e.target.value)} />
        <div className="dirlist">
          {rows.map(p => (
            <button key={p.id} className="dirrow" onClick={() => setOpen(p)}>
              <span className="avatar">{initials(p)}</span>
              <span style={{ flex: 1, minWidth: 0 }}>
                <b>{lf(p)}</b>
                <span className="note">{[p.phone, p.membership_type || STATUS_NOTE[p.status]].filter(Boolean).join(' · ')}</span>
              </span>
              {p.allergens?.length > 0 && <span className="chip warn">{p.allergens.join(', ')}</span>}
              <span className="numtag">{p.member_number ? `#${p.member_number}` : STATUS_NOTE[p.status]}</span>
            </button>
          ))}
          {!rows.length && <div className="emptycard">No matching members</div>}
        </div>
      </div>
      {open && (can(ctx.role, 'editPeople')
        ? <PersonSheet person={open} rooms={ctx.rooms} onClose={() => setOpen(null)} onSaved={() => { setTick(tick + 1); ctx.reload() }} />
        : <PersonView p={open} onClose={() => setOpen(null)} />)}
    </div>
  )
}

function PersonView({ p, onClose }) {
  const rows = [
    ['Member #', p.member_number], ['Type', p.membership_type || STATUS_NOTE[p.status]], ['Phone', p.phone], ['Email', p.email],
    ['Allergies', p.allergens?.join(', ')], ['Birthday', p.birthday], ['Anniversary', p.anniversary], ['Preferences', p.preferences], ['Notes', p.notes],
  ].filter(r => r[1])
  return (
    <Sheet title={lf(p)} onClose={onClose}>
      <dl className="kv">{rows.map(([k, v]) => <Fragment key={k}><dt>{k}</dt><dd style={k === 'Allergies' ? { color: 'var(--red)', fontWeight: 600 } : undefined}>{v}</dd></Fragment>)}</dl>
    </Sheet>
  )
}
