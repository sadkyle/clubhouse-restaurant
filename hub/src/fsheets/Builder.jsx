import { useEffect, useRef, useState } from 'react'
import { Sheet, Stepper, Field, Switch } from '../ui.jsx'
import { listPackages, listEvents, searchMembers, memberName, memberPhone } from '../lib/club.js'
import { res } from '../lib/supabase.js'
import { fromMin, toMin, fmtTime } from '../lib/time.js'
import { DIET_DEFAULTS } from '../lib/rules.js'
import { packageLines, barLine, newBlock, newLine, num, money, uid, isBlank } from './model.js'
import { clock } from './hurricane.js'

// What a dish can contain (package editor tags) and which of those clash with each guest need.
export const CONTAINS = ['Dairy', 'Eggs', 'Fish', 'Shellfish', 'Tree nuts', 'Peanuts', 'Wheat', 'Gluten', 'Soy', 'Sesame', 'Meat']
const CLASH = {
  Gluten: ['Gluten', 'Wheat'], Wheat: ['Wheat', 'Gluten'],
  Vegan: ['Dairy', 'Eggs', 'Fish', 'Shellfish', 'Meat'], Vegetarian: ['Fish', 'Shellfish', 'Meat'],
}
const clashes = (need, contains = []) => (CLASH[need] || [need]).some(c => contains.includes(c))

// Package categories: these first in this order, any others A to Z, uncategorized last as Other.
export const CATEGORIES = ['Lunch', 'Dinner', "Hors d'Oeuvres", 'Meetings', 'Misc. Buffets']
const byName = (a, b) => a.name.localeCompare(b.name)
export function groupPackages(list) {
  const m = new Map()
  for (const p of list) { const c = (p.category || '').trim() || 'Other'; if (!m.has(c)) m.set(c, []); m.get(c).push(p) }
  const rank = c => (c === 'Other' ? 1e4 : CATEGORIES.includes(c) ? CATEGORIES.indexOf(c) : 100)
  return [...m.entries()].sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b)).map(([name, items]) => ({ name, items: items.sort(byName) }))
}
const STEP_NAMES = { setup: 'Setup', contact: 'Contact', rooms: 'Rooms', package: 'Package', diet: 'Dietary', bev: 'Beverages', needs: 'Additional needs' }

const plus3 = t => (t ? fromMin(Math.min(toMin(t) + 180, 1425)) : '')
const overlaps = (a, b) => {
  const s1 = a.start_time ? toMin(a.start_time.slice(0, 5)) : 0, e1 = a.end_time ? toMin(a.end_time.slice(0, 5)) : 1440
  const s2 = b.start_time ? toMin(b.start_time.slice(0, 5)) : 0, e2 = b.end_time ? toMin(b.end_time.slice(0, 5)) : 1440
  return s1 < e2 && s2 < e1
}

// Event Wizard. Clubhouse or Private first; the private path is
// setup (contact, sponsor, name, date, times) > contact details > rooms > package and add-ons > dishes >
// dietary needs > beverages > additional needs, then the sheet opens in review.
// onDone(sheetData, eventPatch); onClubhouse() leaves a blank sheet.
// isNew: started from + New event, so Cancel asks first and onDiscard throws the draft away.
export function Builder({ ev, data, st, rooms = [], onClose, onDone, onClubhouse, isNew, onDiscard }) {
  const [ask, setAsk] = useState(false)
  const cancel = () => (isNew ? setAsk(true) : onClose())
  const [pkgs, setPkgs] = useState(null)
  const [err, setErr] = useState('')
  const [booked, setBooked] = useState([]) // other events that day
  const [diets, setDiets] = useState(DIET_DEFAULTS)
  useEffect(() => { listPackages().then(setPkgs).catch(e => { setErr(e.message); setPkgs([]) }) }, [])
  useEffect(() => { res.from('settings').select('data').eq('id', 1).maybeSingle().then(({ data: d }) => { if (d?.data?.dietaryList?.length) setDiets(d.data.dietaryList) }) }, [])

  const multi = ev.start_date !== ev.end_date
  const [step, setStep] = useState({ k: 'kind' })
  const [f, setF] = useState(() => {
    const start = (ev.start_time || '').slice(0, 5)
    return {
      sponsored: false, contact: ev.contact || '', contactId: null, contactMember: null, sponsor: ev.sponsor || '', sponsorId: ev.member_id || null,
      title: ev.title || '', date: ev.start_date, start, end: (ev.end_time || '').slice(0, 5) || plus3(start), endTouched: !!ev.end_time,
      phone: ev.phone || '', email: ev.email || '', rooms: ev.rooms || [], guests: data.guests || ev.guest_count || '',
      main: null, scratch: false, addons: [], picks: {}, needs: [], notes: {},
      bar: null, hours: 1, bevNote: '', extras: [], setup: data.setup || '',
    }
  })
  const set = patch => setF(x => ({ ...x, ...patch }))
  useEffect(() => {
    if (!f.date) return
    listEvents(f.date, f.date).then(list => setBooked(list.filter(e => e.id !== ev.id && !e.draft))).catch(() => setBooked([]))
  }, [f.date, ev.id])

  const food = (pkgs || []).filter(p => p.kind === 'food')
  const bev = (pkgs || []).filter(p => p.kind === 'bev')
  const main = food.find(p => p.id === f.main)
  const guests = String(f.guests || '').match(/\d+/)?.[0] || ''
  const courses = (main?.courses || []).map((c, i) => ({ c, i })).filter(({ c }) => c.pick != null || c.optional)
  // Dishes on the sheet from the main package (picked, or every dish of a course with no pick).
  const dishes = (main?.courses || []).flatMap((c, ci) => (c.pick == null && !c.optional ? c.items.map((_, i) => i) : f.picks[ci] || []).map(i => c.items[i]).filter(Boolean))
  const flagged = dishes.filter(d => f.needs.some(n => clashes(n, d.contains)))

  const order = ['kind', 'setup', 'contact', 'rooms', 'package', ...courses.map((_, n) => 'course' + n), 'diet', 'bev', 'needs']
  const at = Math.max(0, order.indexOf(step.k))
  const next = () => (at + 1 < order.length ? setStep({ k: order[at + 1] }) : finish())
  const back = () => setStep({ k: order[Math.max(0, at - 1)] })

  const finish = () => {
    const blocks = []
    const time = f.start ? clock(f.start) : ''
    for (const id of f.addons) {
      const p = food.find(x => x.id === id)
      if (p) blocks.push({ ...newBlock(), time: blocks.length ? '' : time, place: '', lines: packageLines(p, {}, guests).lines })
    }
    if (main) {
      const lines = packageLines(main, f.picks, guests).lines.map(l => {
        const note = l.kind === 'item' && f.notes[l.name]
        return note ? { ...l, desc: [l.desc, note].filter(Boolean).join('\n') } : l
      })
      blocks.push({ ...newBlock(), time: blocks.length ? '' : time, place: '', lines })
    }
    if (!blocks.length) blocks.push({ ...newBlock(), time, place: '', lines: [] })
    const barPkg = bev.find(p => p.id === f.bar)
    const bevLines = [
      ...(barPkg ? [barLine(barPkg, f.hours, guests)] : []),
      ...(f.bevNote.trim() ? [newLine('item', { name: 'Special Requests', desc: f.bevNote.trim() })] : []),
    ]
    const charges = [...data.charges, ...f.extras.map(i => st.presets[i]).filter(Boolean).map(p => ({ id: uid(), label: p.label, src: 'fixed', amount: p.amount == null ? '' : String(p.amount), house: !!p.house, tax: p.tax || 0 }))]
    const diet = f.needs.length ? `Dietary needs: ${f.needs.join(', ')}` : ''
    const roomNames = f.rooms.map(k => rooms.find(r => r.key === k)?.name || k).join(', ')
    const timing = f.start ? [clock(f.start), f.end && clock(f.end)].filter(Boolean).join(' - ') : ''
    onDone({
      ...data, timing, guests: f.guests, location: data.location || '',
      // A sheet that already has menus keeps them; the wizard's land after.
      blocks: isBlank(data) ? blocks : [...data.blocks, ...blocks],
      bev: [...data.bev.filter(l => l.name || l.desc || l.price || l.qty), ...bevLines], charges,
      setup: [f.setup.trim(), diet].filter(Boolean).join('\n'),
    }, {
      title: f.title.trim(), rooms: f.rooms, contact: f.contact.trim(), phone: f.phone.trim(), email: f.email.trim(),
      sponsor: f.sponsor.trim(), member_id: f.sponsorId, start_time: f.start || null, end_time: (f.start && f.end && f.end > f.start && f.end) || null,
      guest_count: f.guests || null,
      ...(!multi && f.date !== ev.start_date ? { start_date: f.date, end_date: f.date } : {}),
    }, roomNames)
  }

  let title = 'Event Wizard', body = null, nextLabel = 'Next', foot = true, contactField = null
  // Nothing is locked: any step can be opened from the bar; blanks are flagged on the review screen.
  const k = step.k.startsWith('course') && !courses[Number(step.k.slice(6))] ? 'package' : step.k
  if (!pkgs) body = null
  else if (k === 'kind') {
    foot = false
    body = (
      <div className="bpick two-up">
        <button className="bopt" onClick={next}><b>Private event</b></button>
        <button className="bopt" onClick={onClubhouse}><b>Clubhouse event</b></button>
      </div>
    )
  } else if (k === 'setup' || k === 'contact') {
    // The primary contact shows on both panels; it's one field.
    contactField = (
      <Field label={f.sponsored ? 'Primary contact (non-member)' : 'Primary contact'}>
        {f.sponsored
          ? <input className="in" value={f.contact} onChange={e => set({ contact: e.target.value })} autoFocus={k === 'setup'} />
          : <MemberSearch label="Primary contact" value={f.contact} onText={v => set({ contact: v, contactId: null, contactMember: null, sponsor: v, sponsorId: null })}
              onPick={m => set({ contact: memberName(m), contactId: m.id, contactMember: m, sponsor: memberName(m), sponsorId: m.id, phone: memberPhone(m) || '', email: m.email || '' })} />}
      </Field>
    )
  }
  if (!pkgs || k === 'kind') { /* set above */ }
  else if (k === 'setup') {
    title = 'Private event'
    body = (
      <div className="stack wzhalf">
        {contactField}
        <div className="swrow"><span>Sponsored event</span>
          <Switch on={f.sponsored} label="Sponsored event" onChange={v => set(v ? { sponsored: true, contactId: null, contactMember: null, sponsor: '', sponsorId: null, phone: '', email: '' } : { sponsored: false, contact: '', sponsor: '', sponsorId: null })} />
        </div>
        {f.sponsored && (
          <Field label="Sponsoring member">
            <MemberSearch label="Sponsoring member" value={f.sponsor} onText={v => set({ sponsor: v, sponsorId: null })} onPick={m => set({ sponsor: memberName(m), sponsorId: m.id })} />
          </Field>
        )}
        <Field label="Event name"><input className="in" value={f.title} onChange={e => set({ title: e.target.value })} /></Field>
        {!multi && <Field label="Date"><input className="in" type="date" value={f.date} onChange={e => e.target.value && set({ date: e.target.value })} /></Field>}
        <div className="timepair">
          <Field label="Start time"><TimeText label="Start time" value={f.start} onChange={v => set({ start: v, ...(f.endTouched ? {} : { end: plus3(v) }) })} /></Field>
          <Field label="End time"><TimeText label="End time" value={f.end} after={f.start} onChange={v => set({ end: v, endTouched: true })} /></Field>
        </div>
      </div>
    )
  } else if (k === 'contact') {
    title = 'Contact'
    body = (
      <div className="stack wzhalf">
        {contactField}
        <Field label="Phone"><input className="in" type="tel" value={f.phone} onChange={e => set({ phone: e.target.value })} /></Field>
        <Field label="Email"><input className="in" type="email" value={f.email} onChange={e => set({ email: e.target.value })} /></Field>
      </div>
    )
  } else if (k === 'rooms') {
    title = 'Rooms'
    const taken = key => booked.find(e => (e.rooms || []).includes(key) && overlaps(e, { start_time: f.start, end_time: f.end }))
    body = (
      <div className="stack">
        <div className="wzlist">
          {[...rooms].sort(byName).map(r => {
            const t = taken(r.key), on = f.rooms.includes(r.key)
            return (
              <Row key={r.key} multi on={on} disabled={!!t && !on} name={r.name} right={t && <span className="wzbooked">Booked: {t.title}</span>}
                onClick={() => set({ rooms: on ? f.rooms.filter(x => x !== r.key) : [...f.rooms, r.key] })} />
            )
          })}
        </div>
        <Field label="Guest count"><input className="in" inputMode="numeric" value={f.guests} onChange={e => set({ guests: e.target.value })} /></Field>
      </div>
    )
  } else if (k === 'package') {
    title = 'Package'
    body = (
      <div className="stack">
        <div className="wzlist">
          <Row on={f.scratch} name="Start from scratch" onClick={() => set({ scratch: !f.scratch, main: null, picks: {}, notes: {} })} />
        </div>
        <Groups list={food} label="Package" isOn={p => f.main === p.id}
          onPick={p => set({ main: f.main === p.id ? null : p.id, scratch: false, picks: {}, notes: {}, addons: f.addons.filter(a => a !== p.id) })} />
        {(f.main || f.scratch) && (
          <>
            <h4 className="wzsub">Add-ons</h4>
            <Groups multi list={food.filter(p => p.id !== f.main)} label="Add-on" isOn={p => f.addons.includes(p.id)}
              onPick={p => set({ addons: f.addons.includes(p.id) ? f.addons.filter(a => a !== p.id) : [...f.addons, p.id] })} />
          </>
        )}
      </div>
    )
  } else if (k.startsWith('course')) {
    const { c, i } = courses[Number(k.slice(6))]
    const picked = f.picks[i] || []
    const cap = c.pick != null && !c.extra ? c.pick : Infinity
    const toggle = ii => set({ picks: { ...f.picks, [i]: picked.includes(ii) ? picked.filter(x => x !== ii) : picked.length < cap ? [...picked, ii] : picked } })
    const extra = c.pick != null && c.extra ? Math.max(0, picked.length - c.pick) : 0
    title = c.name
    body = (
      <>
        <div className="bcount">
          {c.pick != null && <span className={'chip' + (picked.length >= c.pick ? ' ok' : '')}>{Math.min(picked.length, c.pick)} of {c.pick}</span>}
          {extra > 0 && <span className="chip brass">+{extra} extra at {main.extra_price}pp</span>}
        </div>
        <div className="bpick">
          {c.items.map((it, ii) => (
            <button key={ii} className={'bopt' + (picked.includes(ii) ? ' on' : '')} onClick={() => toggle(ii)}>
              <b>{it.name}</b>
              <span>{[num(it.price) != null && `${it.price}pp`, num(it.supp) && `+${it.supp}`, it.tags].filter(Boolean).join(' · ')}</span>
              {it.desc && <small>{it.desc}</small>}
            </button>
          ))}
        </div>
      </>
    )
  } else if (k === 'diet') {
    title = 'Dietary needs'
    nextLabel = f.needs.length ? 'Next' : 'Skip'
    body = (
      <div className="stack">
        <div className="wzchips">
          {diets.map(d => {
            const on = f.needs.includes(d)
            return <button key={d} className={'chipbtn' + (on ? ' on' : '')} aria-pressed={on} onClick={() => set({ needs: on ? f.needs.filter(x => x !== d) : [...f.needs, d] })}>{d}</button>
          })}
        </div>
        {flagged.length > 0 && (
          <div className="wzflags">
            {flagged.map(d => (
              <div key={d.name} className="wzflag">
                <b>{d.name}</b>
                <span className="chip red">{f.needs.filter(n => clashes(n, d.contains)).join(', ')}</span>
                <input className="in" value={f.notes[d.name] || ''} aria-label={`Special prep for ${d.name}`} onChange={e => set({ notes: { ...f.notes, [d.name]: e.target.value } })} />
              </div>
            ))}
          </div>
        )}
      </div>
    )
  } else if (k === 'bev') {
    title = 'Beverages'
    const bp = bev.find(p => p.id === f.bar)
    body = (
      <div className="stack">
        {main?.includes && <p className="wzinc"><span className="lbl">Included</span>{main.includes}</p>}
        <div className="wzlist">
          <Row on={!f.bar} name="No bar package" onClick={() => set({ bar: null })} />
          {[...bev].sort(byName).map(p => (
            <Row key={p.id} on={f.bar === p.id} name={p.name} onClick={() => set({ bar: p.id })}
              right={num(p.price) != null ? `${p.price}pp${num(p.addl) != null ? `, ${p.addl} each added hour` : ''}` : ''} />
          ))}
        </div>
        {bp && num(bp.price) != null && (
          <div className="bhours">
            <span className="lbl">Hours</span>
            <Stepper value={f.hours} min={1} max={8} onChange={v => set({ hours: v })} />
            <b className="bprice">{money(num(bp.price) + (f.hours - 1) * (num(bp.addl) || 0))}pp</b>
          </div>
        )}
        <Field label="Special requests"><textarea className="in" rows={2} value={f.bevNote} onChange={e => set({ bevNote: e.target.value })} /></Field>
      </div>
    )
  } else if (k === 'needs') {
    title = 'Additional needs'
    nextLabel = 'Review'
    const list = st.presets || []
    body = (
      <div className="stack">
        {list.length > 0 && (
          <div className="delpick">
            {list.map((p, i) => {
              const on = f.extras.includes(i)
              return (
                <label key={i} className={on ? 'on' : ''}>
                  <input type="checkbox" checked={on} onChange={() => set({ extras: on ? f.extras.filter(x => x !== i) : [...f.extras, i] })} />
                  <span className="grow">{p.label}</span><small>{num(p.amount) != null ? money(num(p.amount)) : ''}</small>
                </label>
              )
            })}
          </div>
        )}
        <Field label="Setup notes"><textarea className="in" rows={4} value={f.setup} onChange={e => set({ setup: e.target.value })} /></Field>
      </div>
    )
  }

  const steps = order.slice(1)
  const pos = steps.indexOf(k)
  return (
    <>
    {ask && (
      <Sheet title="Cancel event" onClose={() => setAsk(false)}
        footer={<><button className="btn" onClick={() => setAsk(false)}>No</button><button className="btn primary" onClick={onDiscard}>Yes</button></>}>
        <p>Are you sure you want to cancel this event?</p>
      </Sheet>
    )}
    <Sheet title={title} onClose={cancel} wide
      footer={foot ? <>
        <button className="btn" style={{ marginRight: 'auto' }} onClick={back}>Back</button>
        <button className="btn" onClick={cancel}>Cancel</button>
        <button className="btn primary" disabled={!pkgs} onClick={next}>{nextLabel}</button>
      </> : undefined}>
      {k !== 'kind' && pkgs && (
        <nav className="wzbar" aria-label="Steps" style={{ '--n': steps.length }}>
          <i className="wzfill" style={{ width: `${((pos + 1) / steps.length) * 100}%` }} />
          {steps.map((s, i) => (
            <button key={s} type="button" className={'wzseg' + (i === pos ? ' cur' : i < pos ? ' done' : '')} aria-current={i === pos ? 'step' : undefined}
              onClick={() => setStep({ k: s })}>
              {STEP_NAMES[s] || courses[Number(s.slice(6))]?.c.name}
            </button>
          ))}
        </nav>
      )}
      {err && <div className="formerr">{err}</div>}
      {body}
    </Sheet>
    </>
  )
}

// Typed time: 6, 6pm, 630, 6:30 am, 18:30. Without am or pm, 7 to 11 read as morning, 12 and 1 to 6 as afternoon or evening;
// an end time (after) takes whichever of am or pm comes first after the start.
export function parseTime(s, after) {
  const m = String(s || '').trim().toLowerCase().replace(/\./g, '').match(/^(\d{1,2})(?::?(\d{2}))?\s*(a|am|p|pm)?$/)
  if (!m) return null
  let h = Number(m[1]), mm = Number(m[2] || 0)
  if (mm > 59) return null
  if (m[3]) { if (h < 1 || h > 12) return null; h = (h % 12) + (m[3][0] === 'p' ? 12 : 0) }
  else if (h > 23) return null
  else if (h >= 1 && h <= 11 && after) { if (h * 60 + mm <= toMin(after)) h += 12 }
  else if (h >= 1 && h <= 6) h += 12
  return `${String(h).padStart(2, '0')}:${String(mm).padStart(2, '0')}`
}
const showTime = v => (v ? fmtTime(v).toLowerCase() : '')
function TimeText({ label, value, onChange, after }) {
  const [t, setT] = useState(showTime(value))
  const [bad, setBad] = useState(false)
  useEffect(() => { setT(showTime(value)); setBad(false) }, [value])
  const done = () => {
    if (!t.trim()) { setBad(false); return value && onChange('') }
    const v = parseTime(t, after)
    if (!v) return setBad(true)
    setBad(false); setT(showTime(v)); if (v !== value) onChange(v)
  }
  return <input className={'in wztime' + (bad ? ' bad' : '')} aria-label={label} value={t} onChange={e => setT(e.target.value)} onBlur={done}
    onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }} />
}

// One line of a vertical pick list: a check (multi) or dot (single), the name, and a note on the right.
function Row({ on, multi, disabled, name, right, onClick }) {
  return (
    <button type="button" className={'wzrow' + (on ? ' on' : '')} role={multi ? 'checkbox' : 'radio'} aria-checked={!!on} disabled={disabled} onClick={onClick}>
      <i className={'mk' + (multi ? ' sq' : '')} /><span className="nm">{name}</span>{right ? <span className="r">{right}</span> : null}
    </button>
  )
}

// Packages grouped by category, each group folded until opened. A group holding a picked package opens on its own.
function Groups({ list, isOn, onPick, multi, label }) {
  const groups = groupPackages(list)
  const [open, setOpen] = useState(() => new Set(groups.filter(g => g.items.some(isOn)).map(g => g.name)))
  const flip = n => setOpen(s => { const x = new Set(s); x.has(n) ? x.delete(n) : x.add(n); return x })
  return (
    <div className="wzlist">
      {groups.map(g => {
        const picked = g.items.filter(isOn).length
        const shown = open.has(g.name)
        return (
          <div key={g.name} className={'wzgrp' + (shown ? ' open' : '')}>
            <button type="button" className="wzgh" aria-expanded={shown} aria-label={`${label}s: ${g.name}`} onClick={() => flip(g.name)}>
              <span className="chev">›</span><span className="nm">{g.name}</span>{picked > 0 && <span className="chip ok">{picked}</span>}
            </button>
            {shown && g.items.map(p => (
              <Row key={p.id} multi={multi} on={isOn(p)} name={p.name} onClick={() => onPick(p)} right={num(p.price) != null ? `${p.price}pp` : ''} />
            ))}
          </div>
        )
      })}
    </div>
  )
}

// Member search: type a name, pick from the shared member list.
function MemberSearch({ label, value, onText, onPick }) {
  const [hits, setHits] = useState([])
  const [typing, setTyping] = useState(false)
  const seq = useRef(0)
  useEffect(() => {
    if (!typing || String(value || '').trim().length < 2) { setHits([]); return }
    const n = ++seq.current
    const t = setTimeout(() => searchMembers(value).then(r => n === seq.current && setHits(r)).catch(() => {}), 180)
    return () => clearTimeout(t)
  }, [value, typing])
  return (
    <div className="spons wide">
      <input className="in" value={value} aria-label={label} onChange={e => { setTyping(true); onText(e.target.value) }} onBlur={() => setTimeout(() => setHits([]), 160)} />
      {!!hits.length && (
        <span className="spolist" role="listbox">
          {hits.map(m => (
            <button key={m.id} type="button" role="option" onMouseDown={e => e.preventDefault()} onClick={() => { setHits([]); setTyping(false); onPick(m) }}>
              <b>{memberName(m)}</b><small>{m.member_number ? `#${m.member_number}` : ''}</small>
            </button>
          ))}
        </span>
      )}
    </div>
  )
}
