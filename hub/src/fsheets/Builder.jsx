import { useEffect, useState } from 'react'
import { Sheet, Stepper } from '../ui.jsx'
import { listPackages } from '../lib/club.js'
import { packageLines, barLine, isBlank, newBlock, newLine, num, money } from './model.js'

// Package Builder: click-to-select steps that fill the same editable sheet.
// Steps: details (only what's missing), then per time block: time and place, package, each course; then bar and setup.
export function Builder({ ev, data, roomNames, places, onClose, onDone }) {
  const [pkgs, setPkgs] = useState(null)
  const [err, setErr] = useState('')
  useEffect(() => { listPackages().then(setPkgs).catch(e => { setErr(e.message); setPkgs([]) }) }, [])

  const needDetails = !data.timing || !(data.guests || ev.guest_count)
  const [details, setDetails] = useState({ timing: data.timing, guests: data.guests || ev.guest_count || '' })
  const firstPlace = isBlank(data) ? roomNames : ''
  const [blocks, setBlocks] = useState([{ time: '', place: firstPlace, pkg: null, picks: {} }])
  const [bar, setBar] = useState({ pkg: null, hours: 1 })
  const [setup, setSetup] = useState(data.setup || '')
  const [step, setStep] = useState(needDetails ? { k: 'details' } : { k: 'block', b: 0 })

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
    if (k === 'details') return setStep({ k: 'block', b: 0 })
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
    if (k === 'block') return step.b > 0 ? setStep({ k: 'again', b: step.b - 1 }) : needDetails && setStep({ k: 'details' })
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
    onDone({
      ...data,
      timing: details.timing,
      guests: details.guests,
      location: data.location || (fresh ? roomNames : ''),
      blocks: fresh ? (made.length ? made : data.blocks) : [...data.blocks, ...made],
      bev: bevLines.length ? [...keepBev, ...bevLines] : data.bev,
      setup,
    })
  }

  let title = 'Package Builder', body = null, canNext = true, nextLabel = 'Next'
  if (!pkgs) body = null
  else if (step.k === 'details') {
    title = 'Details'
    body = (
      <div className="stack">
        <label><span className="lbl">Timing</span><input className="in" value={details.timing} onChange={e => setDetails(d => ({ ...d, timing: e.target.value }))} autoFocus /></label>
        <label><span className="lbl">Guest count</span><input className="in" inputMode="numeric" value={details.guests} onChange={e => setDetails(d => ({ ...d, guests: e.target.value }))} /></label>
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

  const first = step.k === 'details' || (step.k === 'block' && step.b === 0 && !needDetails)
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
