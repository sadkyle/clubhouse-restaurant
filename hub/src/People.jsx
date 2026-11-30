import { useEffect, useState } from 'react'
import { searchPeople } from './lib/store.js'
import { fullName } from './lib/rules.js'

export const STATUS_NOTE = { member: 'Member', former: 'Former member', guest: 'Guest', reciprocal: 'Reciprocal', unaffiliated: 'No account' }

// Search the guest book. allowNew offers the typed name as-is; onAddNew offers v10's "Add new guest" form.
export function PersonPicker({ onPick, members, search, big, allowNew, onAddNew, placeholder = 'Name or member number', autoFocus, value, onType }) {
  const [q, setQ] = useState(value || '')
  const [hits, setHits] = useState([])
  const [open, setOpen] = useState(false)
  useEffect(() => {
    let live = true
    const t = setTimeout(() => searchPeople(q, { members, ...search }).then(h => live && setHits(h)).catch(() => live && setHits([])), 180)
    return () => { live = false; clearTimeout(t) }
  }, [q, members, search?.status, search?.notStatus])
  const pick = p => { onPick(p); setQ(''); setHits([]); setOpen(false) }
  const typed = q.trim()
  return (
    <div className="picker">
      <input className={'in' + (big ? ' bigsearch' : '')} value={q} onChange={e => { setQ(e.target.value); setOpen(true); onType?.(e.target.value) }} onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 200)}
        placeholder={placeholder} autoFocus={autoFocus} aria-label={placeholder} />
      {open && typed.length >= 2 && (
        <div className="results">
          {hits.map(p => (
            <button type="button" key={p.id} onClick={() => pick(p)}>
              <b style={{ fontFamily: 'var(--serif)' }}>{fullName(p)}</b>
              <span className="note">{[p.phone, STATUS_NOTE[p.status]].filter(Boolean).join(' · ')}</span>
              {p.allergens?.length > 0 && <span className="chip warn">{p.allergens.join(', ')}</span>}
              <span className="numtag">{p.member_number ? `#${p.member_number}` : 'Guest'}</span>
            </button>
          ))}
          {allowNew && !onType && <button type="button" className="usetyped" onClick={() => pick({ name: typed })}>Add “{typed}” as guest</button>}
          {!hits.length && (
            <div className="nomatch">
              <span className="note">No matches found</span>
              {onAddNew && <button type="button" className="btn primary sm" onClick={() => { onAddNew(typed); setOpen(false) }}>Add new guest</button>}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
