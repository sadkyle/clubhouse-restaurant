// Dietary chips and the searchable picker. Each item has a level: allergy (red), intolerance (amber), preference (teal).
import { useRef, useState } from 'react'
import { dietOf, DIET_DEFAULTS } from './lib/rules.js'

const LEVEL_LABEL = { allergy: 'Allergy', intolerance: 'Intolerance', preference: 'Preference' }
const NEXT = { allergy: 'intolerance', intolerance: 'preference', preference: 'allergy' }

export function DietChips({ p, items, small }) {
  const list = items || dietOf(p)
  if (!list.length) return null
  return <>{list.map(i => <span key={i.name + i.level} className={`dchip d-${i.level}` + (small ? ' sm' : '')}>{i.name} {i.level}</span>)}</>
}

// Party-level rollup for banners: allergies get the red banner; the rest show as chips.
export function partyDiet(people) {
  const seen = new Map()
  for (const p of people) for (const i of dietOf(p)) {
    const k = i.name.toLowerCase(), cur = seen.get(k)
    if (!cur || ['allergy', 'intolerance', 'preference'].indexOf(i.level) < ['allergy', 'intolerance', 'preference'].indexOf(cur.level)) seen.set(k, i)
  }
  const all = [...seen.values()]
  return { allergies: all.filter(i => i.level === 'allergy').map(i => i.name), others: all.filter(i => i.level !== 'allergy') }
}

export function DietPicker({ value, onChange, list }) {
  const options = list?.length ? list : DIET_DEFAULTS
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)
  const [pending, setPending] = useState(null)   // a name waiting for its level
  const inp = useRef(null)
  const has = n => value.some(v => v.name.toLowerCase() === n.toLowerCase())
  const t = q.trim()
  const hits = options.filter(o => !has(o) && (!t || o.toLowerCase().includes(t.toLowerCase())))
  const exact = options.some(o => o.toLowerCase() === t.toLowerCase())
  const pick = name => { setPending(name); setQ(''); setOpen(false) }
  const add = level => { onChange([...value, { name: pending, level }]); setPending(null) }
  return (
    <div className="dietpick">
      <div className="dietchips">
        {value.map((v, i) => (
          <span key={v.name} className={`dchip d-${v.level}`}>
            <button className="dflip" aria-label={`${v.name} ${v.level}, change level`} onClick={() => onChange(value.map((x, j) => (j === i ? { ...x, level: NEXT[x.level] } : x)))}>{v.name} {v.level}</button>
            <button className="dx" aria-label={`Remove ${v.name}`} onClick={() => onChange(value.filter((_, j) => j !== i))}>×</button>
          </span>
        ))}
        {!pending && !open && <button className="dadd" onClick={() => { setOpen(true); setTimeout(() => inp.current?.focus(), 0) }}>+ Add</button>}
      </div>
      {open && !pending && (
        <div className="dietsearch">
          <input ref={inp} className="in" value={q} aria-label="Search dietary" onChange={e => setQ(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter' && t) pick(hits[0] && !exact ? hits[0] : exact ? options.find(o => o.toLowerCase() === t.toLowerCase()) : t); if (e.key === 'Escape') setOpen(false) }} />
          <div className="dietopts" onPointerDown={e => e.preventDefault()}>
            {hits.slice(0, 12).map(o => <button key={o} onClick={() => pick(o)}>{o}</button>)}
            {t && !exact && !has(t) && <button className="typed" onClick={() => pick(t.charAt(0).toUpperCase() + t.slice(1))}>Add “{t}”</button>}
            <button className="cancel" onClick={() => { setOpen(false); setQ('') }}>Done</button>
          </div>
        </div>
      )}
      {pending && (
        <div className="dietlevel" role="group" aria-label={`Level for ${pending}`}>
          <b>{pending}</b>
          {Object.keys(LEVEL_LABEL).map(l => <button key={l} className={`lv d-${l}`} onClick={() => add(l)}>{LEVEL_LABEL[l]}</button>)}
          <button className="dx" aria-label="Cancel" onClick={() => setPending(null)}>×</button>
        </div>
      )}
    </div>
  )
}
