// A person's profile, opened from the Directory or by tapping a diner.
// Managers see everything and can edit. Everyone else sees name, dietary, preferences and celebrations.
// Family: short profiles (name, birth date, dietary, preferences) linked to a member with family_of.
import { useEffect, useState } from 'react'
import { res, must } from './lib/supabase.js'
import { Sheet, Field } from './ui.jsx'
import { PersonSheet } from './Sheets.jsx'
import { PersonPicker, STATUS_NOTE } from './People.jsx'
import { can } from './lib/service.js'
import { dayFlag, today } from './lib/time.js'
import { firstName, dietOf, dietRow } from './lib/rules.js'
import { DietChips, DietPicker } from './Diet.jsx'

const lf = p => `${p.last_name || ''}${firstName(p) ? ', ' + firstName(p) : ''}`
const fmtD = d => (d ? new Date(d + 'T12:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '')

// The head of a family and everyone linked to them, head first.
export async function loadFamily(p) {
  if (!p?.id) return []
  const head = p.family_of || p.id
  const rows = await must(res.from('people').select('*').or(`id.eq.${head},family_of.eq.${head}`))
  return rows.sort((a, b) => (a.id === head ? -1 : b.id === head ? 1 : lf(a).localeCompare(lf(b))))
}

export function celebrations(p, date = today()) {
  const out = []
  const b = dayFlag(p.birthday, date), a = dayFlag(p.anniversary, date)
  if (b) out.push(`Birthday ${b === 'today' ? 'today' : b}`)
  if (a) out.push(`Anniversary ${a === 'today' ? 'today' : a}`)
  return out
}

export function ProfileSheet({ person, ctx, onClose, onChanged }) {
  const [p, setP] = useState(person)
  const [fam, setFam] = useState([])
  const [edit, setEdit] = useState(false)
  const [addFam, setAddFam] = useState(null)   // {} for new family member, or a family row to edit
  const [linking, setLinking] = useState(false)
  const [err, setErr] = useState('')
  const [tick, setTick] = useState(0)
  const mgr = can(ctx.role, 'personal')
  const canFam = can(ctx.role, 'book')

  useEffect(() => {
    let live = true
    ;(async () => {
      try {
        const fresh = await must(res.from('people').select('*').eq('id', person.id))
        if (live && fresh[0]) setP(fresh[0])
        const f = await loadFamily(fresh[0] || person)
        if (live) setFam(f)
      } catch (e) { if (live) setErr(e.message) }
    })()
    return () => { live = false }
  }, [person.id, tick])
  const changed = () => { setTick(t => t + 1); onChanged?.() }

  if (edit) return <PersonSheet person={p} ctx={ctx} onClose={() => setEdit(false)} onSaved={changed} />
  if (addFam) return <FamilySheet row={addFam} head={fam[0] || p} canDelete={mgr} list={ctx.settings?.dietaryList} onClose={() => setAddFam(null)} onSaved={changed} />

  const isFamily = p.status === 'family'
  const cel = celebrations(p)
  const others = fam.filter(x => x.id !== p.id)
  const head = fam[0]
  const rows = mgr
    ? [
        ['Member #', p.member_number], ['Type', isFamily ? `Family of ${head && head.id !== p.id ? lf(head) : ''}` : p.membership_type || STATUS_NOTE[p.status]],
        !isFamily && ['Phone', p.phone ? `${p.phone}${p.alt_phone && !p.prefer_alt_phone ? ' (preferred)' : ''}` : ''],
        !isFamily && ['Cell', p.alt_phone ? `${p.alt_phone}${p.prefer_alt_phone ? ' (preferred)' : ''}` : ''], !isFamily && ['Email', p.email],
        p.preferred_name && ['Legal first name', p.first_name],
        ['Birth date', fmtD(p.birthday)], !isFamily && ['Anniversary', fmtD(p.anniversary)],
        ['Alert', p.alert],
      ]
    : [['Member #', p.member_number]]
  const open = x => { setP(x); setTick(t => t + 1) }

  return (
    <Sheet title={lf(p)} sub={isFamily ? 'Family' : p.member_number ? `#${p.member_number}` : STATUS_NOTE[p.status]} onClose={onClose}
      footer={<>{err && <span className="err" style={{ marginRight: 'auto' }}>{err}</span>}
        {mgr && <button className="btn" onClick={() => (isFamily ? setAddFam(p) : setEdit(true))}>Edit</button>}
        {!mgr && isFamily && canFam && <button className="btn" onClick={() => setAddFam(p)}>Edit</button>}
        <button className="btn primary" onClick={onClose}>Done</button></>}>
      <div className="stack">
        {p.allergens?.length > 0 && <div className="allergy"><small>ALLERGIES</small><b>{p.allergens.join(', ')}</b></div>}
        {dietOf(p).some(i => i.level !== 'allergy') && <div className="dchips"><DietChips items={dietOf(p).filter(i => i.level !== 'allergy')} /></div>}
        {cel.length > 0 && <div className="row" style={{ gap: 6 }}>{cel.map(c => <span key={c} className="chip brass">{c}</span>)}</div>}
        {(() => {
          const box = [['Preferences', p.preferences, true], ['Notes', p.notes, mgr], ['From ForeTees', p.ft_notes, mgr]].filter(([, v, show]) => show && String(v || '').trim())
          return box.length > 0 && <div className="notesbox">{box.map(([k, v]) => <div key={k}><small>{k}</small><div style={{ whiteSpace: 'pre-line' }}>{v}</div></div>)}</div>
        })()}
        {rows.filter(r => r && r[1]).length > 0 && (
          <dl className="kv">{rows.filter(r => r && r[1]).map(([k, v]) => <div key={k} style={{ display: 'contents' }}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
        )}

        <div className="famsec">
          <div className="dhd"><span className="lbl" style={{ margin: 0 }}>Family</span>
            {canFam && <span className="row" style={{ gap: 10 }}>
              {mgr && <button className="linkbtn" onClick={() => setLinking(!linking)}>{linking ? 'Cancel' : 'Link member'}</button>}
              <button className="linkbtn" onClick={() => setAddFam({})}>+ Add</button>
            </span>}
          </div>
          {linking && (
            <div style={{ padding: '6px 10px' }}>
              <PersonPicker autoFocus search={{ status: 'member' }} placeholder="Search members"
                onPick={async m => {
                  try { await must(res.from('people').update({ family_of: (fam[0] || p).id }).eq('id', m.id).select()); setLinking(false); changed() } catch (e) { setErr(e.message) }
                }} />
            </div>
          )}
          {others.map(x => (
            <button key={x.id} className="famrow" onClick={() => open(x)}>
              <b>{lf(x)}</b>
              <span className="note">{x.id === head?.id ? 'Member' : x.status === 'family' ? (x.birthday && mgr ? fmtD(x.birthday) : 'Family') : x.member_number ? `#${x.member_number}` : STATUS_NOTE[x.status]}</span>
              <DietChips p={x} small />
              {celebrations(x).map(c => <span key={c} className="chip brass">{c}</span>)}
            </button>
          ))}
          {!others.length && !linking && <div className="famempty">None linked</div>}
        </div>
      </div>
    </Sheet>
  )
}

// Short profile for a family member: name, birth date, allergens, preferences.
function FamilySheet({ row, head, canDelete, list, onClose, onSaved }) {
  const [f, setF] = useState({ first_name: '', last_name: row.id ? row.last_name : head.last_name || '', birthday: '', preferences: '', ...row })
  const [diet, setDiet] = useState(dietOf(row))
  const [err, setErr] = useState('')
  const set = patch => setF(x => ({ ...x, ...patch }))
  const save = async () => {
    if (!f.first_name.trim()) { setErr('Add a first name.'); return }
    const data = { first_name: f.first_name.trim(), last_name: f.last_name.trim(), birthday: f.birthday || null, preferences: f.preferences || '',
      ...dietRow(diet) }
    try {
      if (row.id) await must(res.from('people').update(data).eq('id', row.id).select())
      else await must(res.from('people').insert({ ...data, status: 'family', family_of: head.family_of || head.id }).select())
      onSaved(); onClose()
    } catch (e) { setErr(e.message) }
  }
  const unlink = async () => {
    try { await must(res.from('people').update({ family_of: null }).eq('id', row.id).select()); onSaved(); onClose() } catch (e) { setErr(e.message) }
  }
  return (
    <Sheet title={row.id ? `${f.first_name} ${f.last_name}`.trim() : `Family of ${head.first_name || ''} ${head.last_name || ''}`.trim()} onClose={onClose}
      footer={<>{err && <span className="err" style={{ marginRight: 'auto' }}>{err}</span>}
        {row.id && canDelete && <button className="btn danger" style={{ marginRight: 'auto' }} onClick={unlink}>Remove from family</button>}
        <button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={save}>Save</button></>}>
      <div className="stack">
        <div className="grid2">
          <Field label="First name"><input className="in" autoFocus value={f.first_name} onChange={e => set({ first_name: e.target.value })} /></Field>
          <Field label="Last name"><input className="in" value={f.last_name} onChange={e => set({ last_name: e.target.value })} /></Field>
        </div>
        <Field label="Birth date"><input className="in" type="date" value={f.birthday || ''} onChange={e => set({ birthday: e.target.value })} /></Field>
        <Field label="Dietary"><DietPicker value={diet} onChange={setDiet} list={list} /></Field>
        <Field label="Preferences or notes"><textarea className="in" value={f.preferences || ''} onChange={e => set({ preferences: e.target.value })} /></Field>
      </div>
    </Sheet>
  )
}
