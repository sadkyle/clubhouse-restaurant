import { useEffect, useRef, useState } from 'react'
import { Sheet, Stepper, Field, MultiPick } from '../ui.jsx'
import { TimeField } from '../Wheel.jsx'
import { listPackages, searchMembers, memberName, memberPhone } from '../lib/club.js'
import { fromMin, toMin } from '../lib/time.js'
import { packageLines, barLine, isBlank, newBlock, newLine, num, money } from './model.js'
import { clock } from './hurricane.js'

// Event Wizard: click-to-select steps that fill the same editable sheet.
// Steps: the event (name, date, times, rooms, guests), the sponsor and contact,
// then per time block: time and place, package, each course; then bar and setup.
// onDone(sheetData, eventPatch)
export function Builder({ ev, data, rooms = [], roomNames, places, onClose, onDone }) {
  const [pkgs, setPkgs] = useState(null)
  const [err, setErr] = useState('')
  useEffect(() => { listPackages().then(setPkgs).catch(e => { setErr(e.message); setPkgs([]) }) }, [])

  const multi = ev.start_date !== ev.end_date
  const [evf, setEvf] = useState(() => ({ title: ev.title || '', start_date: ev.start_date, start_time: (ev.start_time || '').slice(0, 5), end_time: (ev.end_time || '').slice(0, 5), rooms: ev.rooms || [] }))
  const [details, setDetails] = useState({ timing: data.timing, guests: data.guests || ev.guest_count || '' })
  const [who, setWho] = useState(() => ({ sponsor: ev.sponsor || '', member_id: ev.member_id || null, contact: ev.contact || '', phone: ev.phone || '', email: ev.email || '' }))
  const setE = (k, v) => setEvf(x => ({ ...x, [k]: v }))
  const setW = (k, v) => setWho(x => ({ ...x, [k]: v }))
  const firstPlace = isBlank(data) ? roomNames : ''
  const [blocks, setBlocks] = useState([{ time: '', place: firstPlace, pkg: null, picks: {} }])
  const [bar, setBar] = useState({ pkg: null, hours: 1 })
  const [setup, setSetup] = useState(data.setup || '')
  const [step, setStep] = useState({ k: 'event' })

  const food = (pkgs || []).filter(p => p.kind === 'food')
  const bev = (pkgs || []).filter(p => p.kind === 'bev')
  const guests = String(details.guests || '').match(/\d+/)?.[0] || ''
  const cur = step.b != null ? blocks[step.b] : null
  const curPkg = cur?.pkg ? food.find(p => p.id === cur.pkg) : null
  const courseSteps = pkg => (pkg?.courses || []).map((c, i) => ({ c, i })).filter(({ c }) => c.pick != null || c.optional)
  const setBlock = patch => setBlocks(bs => bs.map((b, i) => (i === step.b ? { ...b, ...patch } : b)))

  // The step after this one.
  const next = () => {
    const k = step.k
    if (k === 'event') return setStep({ k: 'sponsor' })
    if (k === 'sponsor') return setStep({ k: 'block', b: 0 })
    if (k === 'block') return setStep({ k: 'package', b: step.b })
    if (k === 'package') {
      const cs = courseSteps(curPkg)
      return setStep(cs.length ? { k: 'course', b: step.b, c: 0 } : { k: 'again', b: step.b })
    }
    if (k === 'course') {
      const cs = courseSteps(curPkg)
      return setStep(step.c + 1 < cs.length ? { ...step, c: step.c + 1 } : { k: 'again', b: step.b })
    }
    if (k === 'bar') return setStep({ k: 'setup' })
    if (k === 'setup') return finish()
  }
  const back = () => {
    const k = step.k
    if (k === 'sponsor') return setStep({ k: 'event' })
    if (k === 'block') return step.b > 0 ? setStep({ k: 'again', b: step.b - 1 }) : setStep({ k: 'sponsor' })
    if (k === 'package') return setStep({ k: 'block', b: step.b })
    if (k === 'course') return setStep(step.c > 0 ? { ...step, c: step.c - 1 } : { k: 'package', b: step.b })
    if (k === 'again') { const cs = courseSteps(curPkg); return setStep(cs.length ? { k: 'course', b: step.b, c: cs.length - 1 } : { k: 'package', b: step.b }) }
    if (k === 'bar') return setStep({ k: 'again', b: blocks.length - 1 })
    if (k === 'setup') return setStep({ k: 'bar' })
  }
  const anotherBlock = () => { setBlocks(bs => [...bs, { time: '', place: '', pkg: null, picks: {} }]); setStep({ k: 'block', b: blocks.length }) }

  const finish = () => {
    const made = blocks.filter(b => b.time || b.place || b.pkg).map(b => {
      const pkg = food.find(p => p.id === b.pkg)
      const lines = pkg ? packageLines(pkg, b.picks, guests).lines : [newLine('head'), newLine('item')]
      return { ...newBlock(), time: b.time, place: b.place, lines }
    })
    const barPkg = bev.find(p => p.id === bar.pkg)
    const bevLines = barPkg ? [barLine(barPkg, bar.hours, guests)] : []
    const fresh = isBlank(data)
    const keepBev = data.bev.filter(l => l.name || l.desc || l.price || l.qty)
    const timing = details.timing || (evf.start_time ? [clock(evf.start_time), evf.end_time && clock(evf.end_time)].filter(Boolean).join(' - ') : '')
    const patch = {
      title: evf.title.trim(), rooms: evf.rooms,
      start_time: evf.start_time || null, end_time: (evf.start_time && evf.end_time) || null,
      ...who,
      ...(!multi && evf.start_date !== ev.start_date ? { start_date: evf.start_date, end_date: evf.start_date } : {}),
      ...(!ev.guest_count && details.guests ? { guest_count: details.guests } : {}),
    }
    onDone({
      ...data,
      timing,
      guests: details.guests,
      location: data.location || (fresh ? roomNames : ''),
      blocks: fresh ? (made.length ? made : data.blocks) : [...data.blocks, ...made],
      bev: bevLines.length ? [...keepBev, ...bevLines] : data.bev,
      setup,
    }, patch)
  }

  let title = 'Event Wizard', body = null, canNext = true, nextLabel = 'Next'
  if (!pkgs) body = null
  else if (step.k === 'event') {
    title = 'Event'
    canNext = !!evf.title.trim() && !(evf.end_time && evf.start_time && evf.end_time <= evf.start_time)
    body = (
      <div className="stack">
        <Field label="Event"><input className="in" value={evf.title} onChange={e => setE('title', e.target.value)} autoFocus /></Field>
        {!multi && <Field label="Date"><input className="in" type="date" value={evf.start_date} onChange={e => e.target.value && setE('start_date', e.target.value)} /></Field>}
        <div className="timepair">
          <Field label="Start time"><TimeField label="Start time" value={evf.start_time} onChange={v => setE('start_time', v)} fallback="18:00" /></Field>
          <Field label="End time"><TimeField label="End time" value={evf.end_time} onChange={v => setE('end_time', v)} fallback={evf.start_time ? fromMin(Math.min(toMin(evf.start_time) + 180, 1425)) : '21:00'} /></Field>
        </div>
        <Field label="Rooms"><MultiPick label="Rooms" value={evf.rooms} options={rooms.map(r => ({ value: r.key, label: r.name }))} onChange={v => setE('rooms', v)} none="No rooms" /></Field>
        <Field label="Guest count"><input className="in" inputMode="numeric" value={details.guests} onChange={e => setDetails(d => ({ ...d, guests: e.target.value }))} /></Field>
      </div>
    )
  } else if (step.k === 'sponsor') {
    title = 'Sponsor and contact'
    body = (
      <div className="stack">
        <Field label="Member sponsor"><SponsorSearch value={who.sponsor} onText={v => setWho(x => ({ ...x, sponsor: v, member_id: null }))}
          onPick={(m, fill) => setWho(x => ({ ...x, sponsor: memberName(m), member_id: m.id, ...(fill ? { email: m.email || '', phone: memberPhone(m) } : {}) }))} /></Field>
        <Field label="Contact"><input className="in" value={who.contact} onChange={e => setW('contact', e.target.value)} /></Field>
        <div className="two">
          <Field label="Phone"><input className="in" value={who.phone} onChange={e => setW('phone', e.target.value)} /></Field>
          <Field label="Email"><input className="in" value={who.email} onChange={e => setW('email', e.target.value)} /></Field>
        </div>
      </div>
    )
  } else if (step.k === 'block') {
    title = blocks.length > 1 ? `Time block ${step.b + 1}` : 'Time block'
    body = (
      <div className="stack">
        <label><span className="lbl">Time</span><input className="in" value={cur.time} onChange={e => setBlock({ time: e.target.value })} autoFocus /></label>
        <label><span className="lbl">Location</span><input className="in" list="fsplaces-b" value={cur.place} onChange={e => setBlock({ place: e.target.value })} /></label>
        <datalist id="fsplaces-b">{places.map(p => <option key={p} value={p} />)}</datalist>
      </div>
    )
  } else if (step.k === 'package') {
    title = 'Package'
    body = (
      <div className="bpick">
        {food.map(p => (
          <button key={p.id} className={'bopt' + (cur.pkg === p.id ? ' on' : '')} onClick={() => setBlock({ pkg: cur.pkg === p.id ? null : p.id, picks: {} })}>
            <b>{p.name}</b><span>{num(p.price) != null ? `${p.price}pp` : ''}</span>
          </button>
        ))}
      </div>
    )
    nextLabel = cur.pkg ? 'Next' : 'Skip'
  } else if (step.k === 'course') {
    const { c, i } = courseSteps(curPkg)[step.c]
    const picked = cur.picks[i] || []
    const cap = c.pick != null && !c.extra ? c.pick : Infinity
    const toggle = ii => setBlock({ picks: { ...cur.picks, [i]: picked.includes(ii) ? picked.filter(x => x !== ii) : picked.length < cap ? [...picked, ii] : picked } })
    const extra = c.pick != null && c.extra ? Math.max(0, picked.length - c.pick) : 0
    title = c.name
    canNext = c.optional || c.pick == null || picked.length >= c.pick
    body = (
      <>
        <div className="bcount">
          {c.pick != null && <span className={'chip' + (picked.length >= c.pick ? ' ok' : '')}>{Math.min(picked.length, c.pick)} of {c.pick}</span>}
          {extra > 0 && <span className="chip brass">+{extra} extra at {curPkg.extra_price}pp</span>}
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
  } else if (step.k === 'again') {
    title = 'Another time block?'
    body = (
      <div className="bpick two-up">
        <button className="bopt" onClick={anotherBlock}><b>Add a time block</b></button>
        <button className="bopt" onClick={() => setStep({ k: 'bar' })}><b>On to the bar</b></button>
      </div>
    )
    canNext = false
  } else if (step.k === 'bar') {
    title = 'Bar'
    const bp = bev.find(p => p.id === bar.pkg)
    body = (
      <div className="stack">
        <div className="bpick">
          {bev.map(p => (
            <button key={p.id} className={'bopt' + (bar.pkg === p.id ? ' on' : '')} onClick={() => setBar(b => ({ ...b, pkg: b.pkg === p.id ? null : p.id }))}>
              <b>{p.name}</b><span>{num(p.price) != null ? `${p.price}pp, ${p.addl} each added hour` : ''}</span>
            </button>
          ))}
        </div>
        {bp && num(bp.price) != null && (
          <div className="bhours">
            <span className="lbl">Hours</span>
            <Stepper value={bar.hours} min={1} max={8} onChange={v => setBar(b => ({ ...b, hours: v }))} />
            <b className="bprice">{money(num(bp.price) + (bar.hours - 1) * (num(bp.addl) || 0))}pp</b>
          </div>
        )}
      </div>
    )
    nextLabel = bar.pkg ? 'Next' : 'Skip'
  } else if (step.k === 'setup') {
    title = 'Setup notes'
    body = <textarea className="in" rows={5} value={setup} onChange={e => setSetup(e.target.value)} autoFocus />
    nextLabel = 'Finish'
  }

  const first = step.k === 'event'
  return (
    <Sheet title={title} onClose={onClose} wide
      footer={<>
        {!first && <button className="btn" style={{ marginRight: 'auto' }} onClick={back}>Back</button>}
        <button className="btn" onClick={onClose}>Cancel</button>
        {step.k !== 'again' && <button className="btn primary" disabled={!canNext || !pkgs} onClick={next}>{nextLabel}</button>}
      </>}>
      {err && <div className="formerr">{err}</div>}
      {body}
    </Sheet>
  )
}

// Sponsor search inside the wizard: same member list and the same autofill question as the sheet.
function SponsorSearch({ value, onText, onPick }) {
  const [hits, setHits] = useState([])
  const [typing, setTyping] = useState(false)
  const [ask, setAsk] = useState(null)
  const seq = useRef(0)
  useEffect(() => {
    if (!typing || String(value || '').trim().length < 2) { setHits([]); return }
    const n = ++seq.current
    const t = setTimeout(() => searchMembers(value).then(r => n === seq.current && setHits(r)).catch(() => {}), 180)
    return () => clearTimeout(t)
  }, [value, typing])
  return (
    <div className="spons wide">
      <input className="in" value={value} aria-label="Member sponsor" onChange={e => { setTyping(true); onText(e.target.value) }} onBlur={() => setTimeout(() => setHits([]), 160)} />
      {!!hits.length && (
        <span className="spolist" role="listbox">
          {hits.map(m => (
            <button key={m.id} type="button" role="option" onMouseDown={e => e.preventDefault()} onClick={() => { setHits([]); setTyping(false); setAsk(m) }}>
              <b>{memberName(m)}</b><small>{m.member_number ? `#${m.member_number}` : ''}</small>
            </button>
          ))}
        </span>
      )}
      {ask && (
        <Sheet title={memberName(ask)} onClose={() => setAsk(null)}
          footer={<>
            <button className="btn" onClick={() => { onPick(ask, false); setAsk(null) }}>Add manually</button>
            <button className="btn primary" onClick={() => { onPick(ask, true); setAsk(null) }}>Autofill email and phone</button>
          </>} />
      )}
    </div>
  )
}
