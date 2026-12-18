import { useEffect, useRef, useState } from 'react'
import { Sheet, Stepper, Field, Switch } from '../ui.jsx'
import { TimeField } from '../Wheel.jsx'
import { listPackages, listEvents, searchMembers, memberName, memberPhone } from '../lib/club.js'
import { res } from '../lib/supabase.js'
import { fromMin, toMin } from '../lib/time.js'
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
export function Builder({ ev, data, st, rooms = [], onClose, onDone, onClubhouse }) {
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
  const at = order.indexOf(step.k)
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
      sponsor: f.sponsor.trim(), member_id: f.sponsorId, start_time: f.start || null, end_time: (f.start && f.end) || null,
      guest_count: f.guests || null,
      ...(!multi && f.date !== ev.start_date ? { start_date: f.date, end_date: f.date } : {}),
    }, roomNames)
  }

  let title = 'Event Wizard', body = null, canNext = true, nextLabel = 'Next', foot = true
  const k = step.k
  if (!pkgs) body = null
  else if (k === 'kind') {
    foot = false
    body = (
      <div className="bpick two-up">
        <button className="bopt" onClick={onClubhouse}><b>Clubhouse event</b></button>
        <button className="bopt" onClick={next}><b>Private event</b></button>
      </div>
    )
  } else if (k === 'setup') {
    title = 'Private event'
    canNext = !!f.title.trim() && !!f.contact.trim() && (!f.sponsored || !!f.sponsorId) && !(f.start && f.end && f.end <= f.start)
    body = (
      <div className="stack">
        <Field label={f.sponsored ? 'Primary contact (non-member)' : 'Primary contact'}>
          {f.sponsored
            ? <input className="in" value={f.contact} onChange={e => set({ contact: e.target.value })} autoFocus />
            : <MemberSearch label="Primary contact" value={f.contact} onText={v => set({ contact: v, contactId: null, contactMember: null, sponsor: v, sponsorId: null })}
                onPick={m => set({ contact: memberName(m), contactId: m.id, contactMember: m, sponsor: memberName(m), sponsorId: m.id, phone: memberPhone(m) || '', email: m.email || '' })} />}
        </Field>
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
          <Field label="Start time"><TimeField label="Start time" value={f.start} fallback="18:00" onChange={v => set({ start: v, ...(f.endTouched ? {} : { end: plus3(v) }) })} /></Field>
          <Field label="End time"><TimeField label="End time" value={f.end} fallback={plus3(f.start) || '21:00'} onChange={v => set({ end: v, endTouched: true })} /></Field>
        </div>
      </div>
    )
  } else if (k === 'contact') {
    title = 'Contact'
    body = (
      <div className="stack">
        <p className="wzwho"><b>{f.contact}</b>{f.contactMember?.member_number ? <small>#{f.contactMember.member_number}</small> : null}</p>
        <div className="two">
          <Field label="Phone"><input className="in" type="tel" value={f.phone} onChange={e => set({ phone: e.target.value })} autoFocus={f.sponsored} /></Field>
          <Field label="Email"><input className="in" type="email" value={f.email} onChange={e => set({ email: e.target.value })} /></Field>
        </div>
      </div>
    )
  } else if (k === 'rooms') {
    title = 'Rooms'
    const taken = key => booked.find(e => (e.rooms || []).includes(key) && overlaps(e, { start_time: f.start, end_time: f.end }))
    canNext = f.rooms.length > 0
    body = (
      <div className="stack">
        <div className="bpick">
          {rooms.map(r => {
            const t = taken(r.key), on = f.rooms.includes(r.key)
            return (
              <button key={r.key} className={'bopt' + (on ? ' on' : '')} disabled={!!t && !on}
                onClick={() => set({ rooms: on ? f.rooms.filter(x => x !== r.key) : [...f.rooms, r.key] })}>
                <b>{r.name}</b>{t && <span className="wzbooked">Booked: {t.title}</span>}
              </button>
            )
          })}
        </div>
        <Field label="Guest count"><input className="in" inputMode="numeric" value={f.guests} onChange={e => set({ guests: e.target.value })} /></Field>
      </div>
    )
  } else if (k === 'package') {
    title = 'Package'
    canNext = !!f.main || f.scratch
    body = (
      <div className="stack">
        <div className="bpick">
          {food.map(p => (
            <button key={p.id} className={'bopt' + (f.main === p.id ? ' on' : '')} onClick={() => set({ main: f.main === p.id ? null : p.id, scratch: false, picks: {}, notes: {}, addons: f.addons.filter(a => a !== p.id) })}>
              <b>{p.name}</b><span>{num(p.price) != null ? `${p.price}pp` : ''}</span>
            </button>
          ))}
          <button className={'bopt' + (f.scratch ? ' on' : '')} onClick={() => set({ scratch: !f.scratch, main: null, picks: {}, notes: {} })}><b>Start from scratch</b></button>
        </div>
        {(f.main || f.scratch) && (
          <>
            <h4 className="wzsub">Add-ons</h4>
            <div className="bpick">
              {food.filter(p => p.id !== f.main).map(p => {
                const on = f.addons.includes(p.id)
                return (
                  <button key={p.id} className={'bopt sm' + (on ? ' on' : '')} onClick={() => set({ addons: on ? f.addons.filter(a => a !== p.id) : [...f.addons, p.id] })}>
                    <b>{p.name}</b><span>{num(p.price) != null ? `${p.price}pp` : ''}</span>
                  </button>
                )
              })}
            </div>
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
    canNext = c.optional || c.pick == null || picked.length >= c.pick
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
        <div className="bpick">
          <button className={'bopt sm' + (!f.bar ? ' on' : '')} onClick={() => set({ bar: null })}><b>No bar package</b></button>
          {bev.map(p => (
            <button key={p.id} className={'bopt sm' + (f.bar === p.id ? ' on' : '')} onClick={() => set({ bar: p.id })}>
              <b>{p.name}</b><span>{num(p.price) != null ? `${p.price}pp${num(p.addl) != null ? `, ${p.addl} each added hour` : ''}` : ''}</span>
            </button>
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

  return (
    <Sheet title={title} onClose={onClose} wide
      footer={foot ? <>
        <button className="btn" style={{ marginRight: 'auto' }} onClick={back}>Back</button>
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn primary" disabled={!canNext || !pkgs} onClick={next}>{nextLabel}</button>
      </> : undefined}>
      {err && <div className="formerr">{err}</div>}
      {body}
    </Sheet>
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
