// v10 directory: search members and guests by name, member number or type; open a profile.
import { useEffect, useState } from 'react'
import { res, must } from './lib/supabase.js'
import { ProfileSheet } from './Profile.jsx'
import { DietChips } from './Diet.jsx'
import { firstName } from './lib/rules.js'
import { STATUS_NOTE } from './People.jsx'
import { can } from './lib/service.js'

const lf = p => `${p.last_name}${firstName(p) ? ', ' + firstName(p) : ''}`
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
                <span className="note">{[can(ctx.role, 'personal') && p.phone, p.membership_type || STATUS_NOTE[p.status]].filter(Boolean).join(' · ')}</span>
              </span>
              <span className="dchips"><DietChips p={p} small /></span>
              <span className="numtag">{p.member_number ? `#${p.member_number}` : STATUS_NOTE[p.status]}</span>
            </button>
          ))}
          {!rows.length && <div className="emptycard">No matching members</div>}
        </div>
      </div>
      {open && <ProfileSheet person={open} ctx={ctx} onClose={() => setOpen(null)} onChanged={() => { setTick(t => t + 1); ctx.reload() }} />}
    </div>
  )
}

