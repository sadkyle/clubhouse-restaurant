// Member import: reads the Clubessential export in the browser and writes straight to the guest book.
// Matches on member number. Only the fields in the file change; allergens, notes, preferences,
// alerts and table likes stay as they are. Terminated or cancelled members move to Former.
import { useState } from 'react'
import { Field, Sheet } from './ui.jsx'
import { res, must } from './lib/supabase.js'
import { splitSuffix } from './lib/names.js'

const FIELDS = [
  { key: 'member_number', label: 'Member number', match: /^(member\s*(#|no|num|number|id)|mbr\s*(#|no)|account\s*(#|no|number)|id)$/i, need: true },
  { key: 'first_name', label: 'First name', match: /^(first(\s*name)?|given\s*name)$/i },
  { key: 'last_name', label: 'Last name', match: /^(last(\s*name)?|surname|family\s*name)$/i },
  { key: 'full_name', label: 'Full name (Last, First)', match: /^(name|full\s*name|member\s*name|display\s*name)$/i },
  { key: 'email', label: 'Email', match: /e-?mail/i },
  { key: 'phone', label: 'Phone', match: /(cell|mobile|phone)/i },
  { key: 'membership_type', label: 'Membership type', match: /(type|category|class|classification)/i },
  { key: 'status', label: 'Status', match: /status/i },
  { key: 'birthday', label: 'Birthday', match: /(birth|dob)/i },
  { key: 'anniversary', label: 'Anniversary', match: /anniv/i },
]
const GONE = /(terminat|cancel|resign|inactive|deceased|expired|suspend|former|withdrawn)/i

function autoMap(headers) {
  const m = {}
  for (const f of FIELDS) {
    const h = headers.find(h => f.match.test(String(h).trim()) && !Object.values(m).includes(h))
    if (h) m[f.key] = h
  }
  return m
}

function toDate(v) {
  if (v == null || v === '') return null
  if (v instanceof Date && !isNaN(v)) return v.toISOString().slice(0, 10)
  if (typeof v === 'number') { const d = new Date(Math.round((v - 25569) * 86400000)); return isNaN(d) ? null : d.toISOString().slice(0, 10) }
  const s = String(v).trim()
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/)
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/)
  if (m) { const y = m[3].length === 2 ? (+m[3] > 30 ? '19' : '20') + m[3] : m[3]; return `${y}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}` }
  return null
}

function rowToPerson(r, map) {
  const get = k => (map[k] ? String(r[map[k]] ?? '').trim() : '')
  let first = get('first_name'), last = get('last_name')
  if ((!first || !last) && map.full_name) {
    const full = get('full_name')
    if (full.includes(',')) { const [l, f] = full.split(','); last = last || l.trim(); first = first || f.trim() }
    else { const parts = full.split(/\s+/); const suf = parts.length > 2 && /^(jr|sr|ii|iii|iv|v)\.?$/i.test(parts[parts.length - 1]) ? ' ' + parts.pop() : ''; last = last || (parts.pop() || '') + suf; first = first || parts.join(' ') }
  }
  const nm = splitSuffix(first, last)
  const p = { member_number: get('member_number'), first_name: nm.first, last_name: nm.last, last_import_at: new Date().toISOString() }
  if (map.email) p.email = get('email') || null
  if (map.phone) p.phone = get('phone') || null
  if (map.membership_type) p.membership_type = get('membership_type') || null
  if (map.birthday) p.birthday = toDate(r[map.birthday])
  if (map.anniversary) p.anniversary = toDate(r[map.anniversary])
  p.status = map.status && GONE.test(get('status')) ? 'former' : 'member'
  return p
}

async function allNumbered() {
  const out = []
  for (let from = 0; ; from += 1000) {
    const page = await must(res.from('people').select('id,member_number,status').not('member_number', 'is', null).range(from, from + 999))
    out.push(...page)
    if (page.length < 1000) return out
  }
}

export function ImportPanel({ onDone }) {
  const [file, setFile] = useState(null)
  const [rows, setRows] = useState([])
  const [headers, setHeaders] = useState([])
  const [map, setMap] = useState({})
  const [plan, setPlan] = useState(null)
  const [busy, setBusy] = useState('')
  const [msg, setMsg] = useState('')
  const [clearOpen, setClearOpen] = useState(false)

  async function read(f) {
    setMsg(''); setPlan(null); setBusy('Reading file…')
    try {
      const XLSX = await import('xlsx')
      const wb = XLSX.read(await f.arrayBuffer(), { type: 'array', cellDates: true })
      const ws = wb.Sheets[wb.SheetNames[0]]
      const data = XLSX.utils.sheet_to_json(ws, { defval: '', raw: true })
      const hs = data.length ? Object.keys(data[0]) : []
      setFile(f); setRows(data); setHeaders(hs); setMap(autoMap(hs))
    } catch (e) { setMsg('Could not read that file: ' + e.message) }
    setBusy('')
  }

  async function preview() {
    if (!map.member_number) { setMsg('Pick the member number column.'); return }
    setBusy('Checking against the guest book…'); setMsg('')
    try {
      const people = rows.map(r => rowToPerson(r, map)).filter(p => p.member_number)
      const seen = new Set(), dupes = []
      const clean = people.filter(p => { if (seen.has(p.member_number)) { dupes.push(p.member_number); return false } seen.add(p.member_number); return true })
      const existing = new Map((await allNumbered()).map(p => [p.member_number, p]))
      const counts = { add: 0, update: 0, archive: 0, back: 0 }
      for (const p of clean) {
        const cur = existing.get(p.member_number)
        if (!cur) counts.add++
        else counts.update++
        if (p.status === 'former' && cur?.status !== 'former') counts.archive++
        if (p.status === 'member' && cur?.status === 'former') counts.back++
      }
      setPlan({ people: clean, counts, skipped: rows.length - people.length, dupes })
    } catch (e) { setMsg(e.message) }
    setBusy('')
  }

  async function run() {
    setBusy('Importing…'); setMsg('')
    try {
      const list = plan.people
      for (let i = 0; i < list.length; i += 500) {
        setBusy(`Importing ${Math.min(i + 500, list.length)} of ${list.length}…`)
        await must(res.from('people').upsert(list.slice(i, i + 500), { onConflict: 'member_number' }))
      }
      setMsg(`Imported ${list.length} members.`)
      setPlan(null); setFile(null); setRows([]); onDone?.()
    } catch (e) { setMsg('Import stopped: ' + e.message) }
    setBusy('')
  }

  async function clearSamples() {
    setBusy('Removing sample entries…')
    try {
      const sample = await must(res.from('people').select('id').like('member_number', 'SAMPLE-%'))
      const ids = sample.map(p => p.id)
      if (ids.length) {
        await must(res.from('reservations').delete().in('account_id', ids))
        await must(res.from('people').delete().in('id', ids))
      }
      await must(res.from('servers').delete().like('name', 'Sample Server%'))
      setMsg('Sample entries removed.'); onDone?.()
    } catch (e) { setMsg(e.message) }
    setBusy(''); setClearOpen(false)
  }

  return (
    <div className="panel">
      <h3>Member import</h3>
      <div className="stack">
        <div className="row">
          <label className="btn">
            {file ? 'Choose a different file' : 'Choose export file'}
            <input type="file" accept=".csv,.xlsx,.xls" hidden onChange={e => e.target.files[0] && read(e.target.files[0])} />
          </label>
          {file && <span className="note">{file.name} · {rows.length} rows</span>}
          <button className="btn danger" style={{ marginLeft: 'auto' }} onClick={() => setClearOpen(true)}>Remove sample data</button>
        </div>
        {headers.length > 0 && (
          <>
            <div className="grid3">
              {FIELDS.map(f => (
                <Field key={f.key} label={f.label}>
                  <select className="in" value={map[f.key] || ''} onChange={e => { setMap({ ...map, [f.key]: e.target.value || undefined }); setPlan(null) }}>
                    <option value="">Not in file</option>
                    {headers.map(h => <option key={h} value={h}>{h}</option>)}
                  </select>
                </Field>
              ))}
            </div>
            {!plan && <div className="row end"><button className="btn primary" disabled={!!busy} onClick={preview}>Check file</button></div>}
          </>
        )}
        {plan && (
          <div className="brassbox">
            <div><b>{plan.counts.add}</b> new · <b>{plan.counts.update}</b> updated · <b>{plan.counts.archive}</b> moving to former members · <b>{plan.counts.back}</b> returning</div>
            {plan.skipped > 0 && <div>{plan.skipped} rows have no member number and will be skipped.</div>}
            {plan.dupes.length > 0 && <div>Repeated member numbers (first row kept): {plan.dupes.slice(0, 8).join(', ')}{plan.dupes.length > 8 ? '…' : ''}</div>}
            <div className="row end" style={{ marginTop: 8 }}><button className="btn" onClick={() => setPlan(null)}>Back</button><button className="btn primary" disabled={!!busy} onClick={run}>Import {plan.people.length} members</button></div>
          </div>
        )}
        {(busy || msg) && <div className="note">{busy || msg}</div>}
      </div>
      {clearOpen && (
        <Sheet title="Remove sample data" onClose={() => setClearOpen(false)}
          footer={<><button className="btn" onClick={() => setClearOpen(false)}>Keep it</button><button className="btn primary" disabled={!!busy} onClick={clearSamples}>Remove</button></>}>
          <p>This deletes the guest book entries with member numbers starting SAMPLE-, their bookings, and the two sample servers.</p>
        </Sheet>
      )}
    </div>
  )
}
