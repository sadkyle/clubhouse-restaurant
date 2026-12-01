import { useEffect, useState } from 'react'
import { searchPeople } from './lib/store.js'
import { fullName, firstName } from './lib/rules.js'

export const STATUS_NOTE = { member: 'Member', former: 'Former member', guest: 'Guest', reciprocal: 'Reciprocal', unaffiliated: 'No account', family: 'Family' }

// Search the guest book. allowNew offers the typed name as-is; onAddNew offers v10's "Add new guest" form.
export function PersonPicker({ onPick, members, search, big, allowNew, onAddNew, placeholder = 'Name or member number', autoFocus, value, onType, onDraft, bad, aria, exclude = [] }) {
  const [q, setQ] = useState(value || '')
  const [hits, setHits] = useState([])
  const [open, setOpen] = useState(false)
  useEffect(() => {
    let live = true
    const t = setTimeout(() => searchPeople(q, { members, ...search }).then(h => live && setHits(h)).catch(() => live && setHits([])), 180)
    return () => { live = false; clearTimeout(t) }
  }, [q, members, search?.status, search?.notStatus])
  const pick = p => { onPick(p); setQ(''); onDraft?.(''); setHits([]); setOpen(false) }
  const typed = q.trim()
  return (
    <div className="picker">
      <input className={'in' + (big ? ' bigsearch' : '') + (bad ? ' bad' : '')} value={q} onChange={e => { setQ(e.target.value); setOpen(true); onType?.(e.target.value); onDraft?.(e.target.value) }} onFocus={() => setOpen(true)} onBlur={() => setOpen(false)}
        placeholder={aria ? undefined : placeholder} autoFocus={autoFocus} aria-label={aria || placeholder} />
      {open && typed.length >= 2 && (
        <div className="results" onPointerDown={e => e.preventDefault()} onMouseDown={e => e.preventDefault()}>
          {hits.map(p => (
            <button type="button" key={p.id} className={exclude.includes(p.id) ? 'taken' : ''} disabled={exclude.includes(p.id)} onClick={() => pick(p)}>
              <b style={{ fontFamily: 'var(--serif)' }}>{p.last_name}{firstName(p) ? ', ' + firstName(p) : ''}</b>
              <span className="numtag">{p.member_number ? `#${p.member_number}` : STATUS_NOTE[p.status]}</span>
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
