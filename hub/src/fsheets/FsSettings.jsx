import { useEffect, useRef, useState } from 'react'
import { saveSettings, listPlaces, addPlace, removePlace } from '../lib/club.js'
import { Field, ExitApp } from '../ui.jsx'
import { num, money } from './model.js'
import { useFsSettings, setFsSettings } from './settings.js'
import { useUnsaved, registerResolver, dropLeft } from '../lib/unsaved.js'

const toData = x => {
  const { loaded, ...rest } = x // eslint-disable-line no-unused-vars
  return { ...rest, house: (num(x.house) || 0) / 100, foodTax: (num(x.foodTax) || 0) / 100, bevTax: (num(x.bevTax) || 0) / 100 }
}
registerResolver('fs-settings', {
  save: async e => { await saveSettings(e.data); setFsSettings(e.data) },
  discard: async e => { if (e.before) { await saveSettings(e.before); setFsSettings(e.before) } },
})

const pct = v => String(Math.round((Number(v) || 0) * 10000) / 100)

// Function Sheets settings: default charges, estimate display, sheet font, saved places and saved charges.
export function FsSettings({ go }) {
  const st = useFsSettings()
  const [f, setF] = useState(null)
  const [places, setPlaces] = useState([])
  const [newPlace, setNewPlace] = useState('')
  const [preset, setPreset] = useState({ label: '', amount: '' })
  const [person, setPerson] = useState('')
  const [state, setState] = useState('')
  const timer = useRef(null)
  useEffect(() => { if (st.loaded) setF(x => x || { ...st, house: pct(st.house), foodTax: pct(st.foodTax), bevTax: pct(st.bevTax), presets: st.presets || [] }) }, [st])
  const pending = useRef(null)
  const savedCopy = useRef(null)
  useEffect(() => { if (st.loaded && !savedCopy.current) { const { loaded, ...rest } = st; savedCopy.current = rest } }, [st]) // eslint-disable-line no-unused-vars
  const push = async () => {
    const x = pending.current
    if (!x) return
    clearTimeout(timer.current); pending.current = null
    const data = toData(x)
    try { await saveSettings(data); setFsSettings(data); savedCopy.current = data; setState('Saved'); dropLeft(['fs-settings']) } catch (e) { setState(e.message); throw e }
  }
  useEffect(() => () => { clearTimeout(timer.current); push().catch(() => {}) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useUnsaved('fs-settings', {
    autosave: true,
    dirty: () => !!pending.current,
    save: push,
    stash: () => pending.current && { id: 'fs-settings', kind: 'fs-settings', label: 'Function Sheets settings', data: toData(pending.current), before: savedCopy.current },
  })
  const loadPlaces = () => listPlaces().then(setPlaces).catch(() => {})
  useEffect(() => { loadPlaces() }, [])
  if (!f) return <div className="shell" />
  // Changes save on their own after a short pause.
  const set = (k, v) => {
    const next = { ...f, [k]: v }
    setF(next); setState('Saving…')
    pending.current = next
    clearTimeout(timer.current)
    timer.current = setTimeout(() => { push().catch(() => {}) }, 600)
  }
  const place = async () => {
    if (!newPlace.trim()) return
    try { await addPlace(newPlace.trim()); setNewPlace(''); loadPlaces() } catch (e) { setState(e.message) }
  }
  const addPreset = () => {
    if (!preset.label.trim()) return
    set('presets', [...f.presets, { label: preset.label.trim(), amount: num(preset.amount), house: false, tax: 0 }])
    setPreset({ label: '', amount: '' })
  }
  return (
    <div className="shell fsx">
      <header className="shellbar">
        <ExitApp />
        <button className="hbtn" onClick={() => go('/function-sheets')}>‹ Function Sheets</button>
        <span className="barttl hide-sm">Settings</span>
        <span className="grow" />
        {state && <span className="savest">{state}</span>}
      </header>
      <main className="setwrap fsset">
        <section className="setsec">
          <h2>Charges</h2>
          <div className="three">
            <Field label="House charge %"><input className="in" inputMode="decimal" value={f.house} onChange={e => set('house', e.target.value)} /></Field>
            <Field label="Food tax %"><input className="in" inputMode="decimal" value={f.foodTax} onChange={e => set('foodTax', e.target.value)} /></Field>
            <Field label="Beverage tax %"><input className="in" inputMode="decimal" value={f.bevTax} onChange={e => set('bevTax', e.target.value)} /></Field>
          </div>
          <div className="two">
            <Field label="Estimates"><select className="in" value={f.estimate} onChange={e => set('estimate', e.target.value)}><option value="range">Low to high</option><option value="mid">Midpoint</option></select></Field>
          </div>
        </section>
        <section className="setsec">
          <h2>Sheet layout</h2>
          <button className="btn big" onClick={async () => { await push().catch(() => {}); go('/function-sheets/settings/layout') }}>Open designer</button>
        </section>
        <section className="setsec">
          <h2>Additional charges</h2>
          <ul className="plainlist">
            {f.presets.map((p, i) => (
              <li key={i}><span>{p.label}</span><span>{p.amount == null ? 'Per event' : money(p.amount)}</span><button className="mini del" aria-label={`Remove ${p.label}`} onClick={() => set('presets', f.presets.filter((_, j) => j !== i))}>×</button></li>
            ))}
          </ul>
          <div className="addrow">
            <input className="in" value={preset.label} aria-label="Charge" placeholder="Charge" onChange={e => setPreset(x => ({ ...x, label: e.target.value }))} />
            <input className="in amt" inputMode="decimal" value={preset.amount} aria-label="Amount" placeholder="Amount" onChange={e => setPreset(x => ({ ...x, amount: e.target.value }))} />
            <button className="btn" onClick={addPreset}>Add</button>
          </div>
        </section>
        <section className="setsec">
          <h2>Distribution</h2>
          <ul className="plainlist">
            {(f.distribution || []).map((d, i) => (
              <li key={i}><span>{d.name}</span><button className="mini del" aria-label={`Remove ${d.name}`} onClick={() => set('distribution', f.distribution.filter((_, j) => j !== i))}>×</button></li>
            ))}
          </ul>
          <div className="addrow">
            <input className="in" value={person} aria-label="Name" placeholder="Name" onChange={e => setPerson(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter' && person.trim()) { set('distribution', [...(f.distribution || []), { name: person.trim(), email: '' }]); setPerson('') } }} />
            <button className="btn" onClick={() => { if (person.trim()) { set('distribution', [...(f.distribution || []), { name: person.trim(), email: '' }]); setPerson('') } }}>Add</button>
          </div>
        </section>
        <section className="setsec">
          <h2>Saved places</h2>
          <ul className="plainlist">
            {places.map(p => (
              <li key={p.id}><span>{p.name}</span><button className="mini del" aria-label={`Remove ${p.name}`} onClick={async () => { await removePlace(p.id).catch(e => setState(e.message)); loadPlaces() }}>×</button></li>
            ))}
          </ul>
          <div className="addrow">
            <input className="in" value={newPlace} aria-label="Place" placeholder="Place" onChange={e => setNewPlace(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') place() }} />
            <button className="btn" onClick={place}>Add</button>
          </div>
        </section>
      </main>
    </div>
  )
}
