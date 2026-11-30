// Name suffixes ride with the first name: John Diederich Jr. → last "Diederich", first "John Jr.".
const SUFFIX = /^(jr|sr|ii|iii|iv|v)\.?$/i

export function splitSuffix(first, last) {
  const parts = String(last || '').trim().split(/\s+/)
  if (parts.length > 1 && SUFFIX.test(parts[parts.length - 1])) {
    const suf = parts.pop()
    return { first: `${String(first || '').trim()} ${suf}`.trim(), last: parts.join(' ').replace(/,\s*$/, '') }
  }
  return { first: String(first || '').trim(), last: String(last || '').trim() }
}

// "First Last" or "First Last Jr." → "Last, First" / "Last, First Jr.".
export function lastFirst(name) {
  const p = String(name || '').trim().split(/\s+/).filter(Boolean)
  if (p.length < 2) return name || ''
  let suf = ''
  if (p.length > 2 && SUFFIX.test(p[p.length - 1])) suf = ' ' + p.pop()
  const last = p.pop()
  return `${last}, ${p.join(' ')}${suf}`
}
