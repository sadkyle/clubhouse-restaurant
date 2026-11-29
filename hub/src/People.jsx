import { useEffect, useState } from 'react'
import { searchPeople } from './lib/store.js'
import { fullName } from './lib/rules.js'

const STATUS_NOTE = { member: 'Member', former: 'Former member', guest: 'Guest', reciprocal: 'Reciprocal', unaffiliated: 'No account' }

// Search the guest book. With allowNew, a typed name can be used as-is.
export function PersonPicker({ onPick, members, allowNew, placeholder = 'Name or member number', autoFocus }) {
  const [q, setQ] = useState('')
  const [hits, setHits] = useState([])
  useEffect(() => {
    let live = true
    const t = setTimeout(() => searchPeople(q, { members }).then(h => live && setHits(h)).catch(() => live && setHits([])), 180)
    return () => { live = false; clearTimeout(t) }
  }, [q, members])
  const pick = p => { onPick(p); setQ(''); setHits([]) }
  return (
    <div>
      <input className="in" value={q} onChange={e => setQ(e.target.value)} placeholder={placeholder} autoFocus={autoFocus} aria-label={placeholder} />
      {q.trim().length >= 2 && (
        <div className="results">
          {hits.map(p => (
            <button type="button" key={p.id} onClick={() => pick(p)}>
              <b style={{ fontFamily: 'var(--serif)' }}>{fullName(p)}</b>
              <span className="note">{[p.member_number && `#${p.member_number}`, STATUS_NOTE[p.status]].filter(Boolean).join(' · ')}</span>
              {p.allergens?.length > 0 && <span className="chip warn" style={{ marginLeft: 'auto' }}>{p.allergens.join(', ')}</span>}
            </button>
          ))}
          {allowNew && <button type="button" onClick={() => pick({ name: q.trim() })}>Use “{q.trim()}”</button>}
          {!hits.length && !allowNew && <div className="empty" style={{ padding: '8px 10px' }}>No match.</div>}
        </div>
      )}
    </div>
  )
}

export { STATUS_NOTE }
