import { useEffect, useState } from 'react'
import { listPackages, savePackage, removePackage } from '../lib/club.js'
import { hasPerm } from '../lib/access.js'
import { Sheet, Field, ExitApp } from '../ui.jsx'
import { num } from './model.js'
import { CONTAINS, CATEGORIES, groupPackages } from './Builder.jsx'
import { useUnsaved, registerResolver, dropLeft } from '../lib/unsaved.js'

const PICKS = [['all', 'All included'], ['opt', 'Optional'], ['1', 'Pick 1'], ['2', 'Pick 2'], ['3', 'Pick 3'], ['4', 'Pick 4'], ['5', 'Pick 5'], ['6', 'Pick 6']]
const pickKey = c => (c.pick != null ? String(c.pick) : c.optional ? 'opt' : 'all')
const fromPick = k => (k === 'all' ? { pick: null, optional: false } : k === 'opt' ? { pick: null, optional: true } : { pick: Number(k), optional: false })
const price = p => (num(p.price) != null ? `${p.price}pp` : '')

// Package library: the banquet packages the Builder uses. Editing needs the package-library permission.
export function Library({ acc, go }) {
  const can = hasPerm(acc.me, 'package-library')
  const [list, setList] = useState(null)
  const [open, setOpen] = useState(null)
  const [err, setErr] = useState('')
  const load = () => listPackages().then(setList).catch(e => setErr(e.message))
  useEffect(() => { load() }, [])
  const group = k => (list || []).filter(p => p.kind === k)
  const cats = [...new Set([...CATEGORIES, ...(list || []).map(p => (p.category || '').trim()).filter(Boolean)])]
  const sections = [...groupPackages(group('food')), { name: 'Bar', items: group('bev') }].filter(g => g.items.length)
  return (
    <div className="shell fsx">
      <header className="shellbar">
        <ExitApp />
        <button className="hbtn" onClick={() => go('/function-sheets')}>‹ Function Sheets</button>
        <span className="barttl hide-sm">Package library</span>
        <span className="grow" />
        {can && <button className="hbtn" onClick={() => setOpen({ name: '', kind: 'food', price: '', includes: '', courses: [] })}>+ Package</button>}
      </header>
      <main className="fslist">
        {err && <div className="formerr">{err}</div>}
        {sections.map(g => (
          <section key={g.name} className="libsec">
            <h2>{g.name}</h2>
            {g.items.map(p => (
              <button key={p.id} className="fsrow" onClick={() => setOpen(p)}>
                <span className="fsmain"><b>{p.name}</b><small>{p.includes}</small></span>
                <span className="chip">{price(p) || 'Priced per item'}</span>
              </button>
            ))}
          </section>
        ))}
      </main>
      {open && <PackageSheet pkg={open} can={can} cats={cats} onClose={() => setOpen(null)} onSaved={() => { setOpen(null); load() }} />}
    </div>
  )
}

const n = v => (v === '' || v == null ? null : num(v))
const cleanPkg = p => ({
  ...p, name: p.name.trim(), category: p.kind === 'food' ? (p.category || '').trim() || null : null, price: n(p.price), addl: n(p.addl), extra_price: n(p.extra_price), min_guests: n(p.min_guests),
  // One price per item: with a package price it's a supplement, without one it's the item's own price.
  courses: p.courses.map(c => ({ ...c, items: c.items.filter(it => it.name.trim()).map(it => {
    const v = n(it.supp) ?? n(it.price)
    return n(p.price) != null ? { ...it, supp: v, price: null } : { ...it, supp: null, price: v }
  }) })),
})
registerResolver('package', {
  save: e => { if (!e.data.name.trim()) throw new Error('The package needs a name.'); return savePackage(cleanPkg(e.data)) },
  discard: () => {},
})

function PackageSheet({ pkg, can, cats = CATEGORIES, onClose, onSaved }) {
  const [newCat, setNewCat] = useState(false)
  const [p, setP] = useState(() => JSON.parse(JSON.stringify(pkg)))
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [ask, setAsk] = useState(false)
  const set = (k, v) => setP(x => ({ ...x, [k]: v }))
  const setCourse = (ci, patch) => set('courses', p.courses.map((c, i) => (i === ci ? { ...c, ...patch } : c)))
  const based = num(p.price) != null // package has a base price: item prices are supplements
  const [tags, setTags] = useState(null) // { ci, ii } of the item whose Contains list is open
  const setItem = (ci, ii, patch) => setCourse(ci, { items: p.courses[ci].items.map((it, i) => (i === ii ? { ...it, ...patch } : it)) })
  const [start] = useState(() => JSON.stringify(pkg))
  const dirty = can && JSON.stringify(p) !== start
  const pid = 'package-' + (pkg.id || 'new')
  const save = async () => {
    if (!p.name.trim()) { setErr('Add a name.'); throw new Error('Add a name.') }
    setBusy(true); setErr('')
    try { await savePackage(cleanPkg(p)); dropLeft([pid]); onSaved() } catch (e) { setErr(e.message); setBusy(false); throw e }
  }
  useUnsaved(pid, { dirty: () => dirty, save, stash: () => ({ id: pid, kind: 'package', label: `Package: ${p.name.trim() || 'new package'}`, data: p }) })
  const del = async () => { setBusy(true); try { await removePackage(p.id); onSaved() } catch (e) { setErr(e.message); setBusy(false) } }

  if (ask) return (
    <Sheet title={`Remove ${p.name}?`} onClose={() => setAsk(false)}
      footer={<><button className="btn" onClick={() => setAsk(false)}>Cancel</button><button className="btn danger" disabled={busy} onClick={del}>Remove</button></>}>
      <p style={{ margin: 0 }}>Sheets already built with it keep their menus.</p>
    </Sheet>
  )
  if (!can) return (
    <Sheet title={p.name} onClose={onClose} wide footer={<button className="btn primary" onClick={onClose}>Done</button>}>
      <div className="libview">
        <p><b>{price(p)}</b> {p.includes}</p>
        {p.courses.map((c, i) => (
          <div key={i}><h3>{c.name} <small>{PICKS.find(x => x[0] === pickKey(c))?.[1]}</small></h3>
            <ul>{c.items.map((it, ii) => <li key={ii}><b>{it.name}</b>{it.desc ? ` | ${it.desc}` : ''}{num(it.supp) ? ` (+${it.supp})` : ''}{num(it.price) != null ? ` (${it.price}pp)` : ''}</li>)}</ul>
          </div>
        ))}
      </div>
    </Sheet>
  )
  const bev = p.kind === 'bev'
  return (
    <Sheet title={pkg.id ? pkg.name : 'New package'} onClose={onClose} wide dirty={dirty} onSave={() => save().catch(() => {})}
      footer={<>
        {pkg.id && <button className="btn danger" style={{ marginRight: 'auto' }} onClick={() => setAsk(true)}>Remove</button>}
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn primary" disabled={busy} onClick={() => save().catch(() => {})}>Save</button>
      </>}>
      <div className="stack">
        <div className="two">
          <Field label="Name"><input className="in" value={p.name} onChange={e => set('name', e.target.value)} /></Field>
          <Field label="Type"><select className="in" value={p.kind} onChange={e => set('kind', e.target.value)}><option value="food">Food</option><option value="bev">Bar</option></select></Field>
        </div>
        <div className="two">
          <Field label="Price pp"><input className="in" inputMode="decimal" value={p.price ?? ''} onChange={e => set('price', e.target.value)} /></Field>
          {bev
            ? <Field label="Each added hour pp"><input className="in" inputMode="decimal" value={p.addl ?? ''} onChange={e => set('addl', e.target.value)} /></Field>
            : <Field label="Extra selection pp"><input className="in" inputMode="decimal" value={p.extra_price ?? ''} onChange={e => set('extra_price', e.target.value)} /></Field>}
        </div>
        {!bev && (
          <Field label="Category">
            {newCat
              ? <input className="in" value={p.category || ''} autoFocus onChange={e => set('category', e.target.value)} />
              : <select className="in" value={p.category || ''} onChange={e => (e.target.value === '+' ? (setNewCat(true), set('category', '')) : set('category', e.target.value))}>
                  <option value="">Other</option>
                  {cats.map(c => <option key={c} value={c}>{c}</option>)}
                  <option value="+">New category</option>
                </select>}
          </Field>
        )}
        <Field label="Includes"><input className="in" value={p.includes} onChange={e => set('includes', e.target.value)} /></Field>
        {!bev && p.courses.map((c, ci) => (
          <fieldset key={ci} className="libcourse">
            <div className="libchead">
              <input className="in" value={c.name} aria-label="Course name" onChange={e => setCourse(ci, { name: e.target.value })} />
              <select className="in" value={pickKey(c)} aria-label="Selection" onChange={e => setCourse(ci, fromPick(e.target.value))}>{PICKS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
              <button className="btn sm danger" onClick={() => set('courses', p.courses.filter((_, i) => i !== ci))}>Remove</button>
            </div>
            {c.pick != null && (
              <div className="libflags">
                <label><input type="checkbox" checked={!!c.extra} onChange={e => setCourse(ci, { extra: e.target.checked })} /> Extra picks allowed</label>
                <label><input type="checkbox" checked={!!c.guest} onChange={e => setCourse(ci, { guest: e.target.checked })} /> Guests choose</label>
              </div>
            )}
            <div className="libitems">
              <div className="libitem hd"><span>Item</span><span>Description</span><span>{based ? 'Supplement' : 'Price pp'}</span><span>Contains</span><span /></div>
              {c.items.map((it, ii) => (
                <div key={ii} className="libitem">
                  <input className="in" value={it.name} aria-label="Item" onChange={e => setItem(ci, ii, { name: e.target.value })} />
                  <input className="in" value={it.desc || ''} aria-label="Description" onChange={e => setItem(ci, ii, { desc: e.target.value })} />
                  <input className="in" inputMode="decimal" value={(based ? it.supp ?? it.price : it.price ?? it.supp) ?? ''} aria-label={based ? 'Supplement' : 'Price pp'}
                    onChange={e => setItem(ci, ii, based ? { supp: e.target.value, price: null } : { price: e.target.value, supp: null })} />
                  <button className={'in libcont' + (it.contains?.length ? '' : ' none')} aria-label={`Contains, ${it.name || 'item'}`} onClick={() => setTags({ ci, ii })}>{it.contains?.length ? it.contains.join(', ') : 'None'}</button>
                  <button className="mini del" aria-label="Remove item" onClick={() => setCourse(ci, { items: c.items.filter((_, i) => i !== ii) })}>×</button>
                </div>
              ))}
              <button className="addln" onClick={() => setCourse(ci, { items: [...c.items, { name: '', desc: '', tags: '' }] })}>+ Item</button>
            </div>
          </fieldset>
        ))}
        {!bev && <button className="btn" style={{ alignSelf: 'flex-start' }} onClick={() => set('courses', [...p.courses, { name: 'Course', pick: 1, items: [] }])}>+ Course</button>}
        {err && <div className="formerr">{err}</div>}
      </div>
      {tags && (() => {
        const it = p.courses[tags.ci]?.items[tags.ii]
        if (!it) return null
        const cur = it.contains || []
        return (
          <Sheet title={it.name || 'Contains'} onClose={() => setTags(null)} footer={<button className="btn primary" onClick={() => setTags(null)}>Done</button>}>
            <div className="delpick">
              {CONTAINS.map(c => {
                const on = cur.includes(c)
                return <label key={c} className={on ? 'on' : ''}><input type="checkbox" checked={on} onChange={() => setItem(tags.ci, tags.ii, { contains: on ? cur.filter(x => x !== c) : [...cur, c] })} />{c}</label>
              })}
            </div>
          </Sheet>
        )
      })()}
    </Sheet>
  )
}
