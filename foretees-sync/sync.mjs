// ForeTees pull, run hourly 6am to 10pm: on the Pi by a systemd timer, on Windows by Task Scheduler.
// Opens a real Chrome (virtual screen on the Pi; headless or off-screen on Windows), signs in to ForeTees with the saved login,
// pulls the next DAYS days of golf tee times and dining reservations and events, and posts them to the hub.
// Phones, emails and birthdays are stripped here and never leave the Pi.
//
//   node sync.mjs           normal run
//   node sync.mjs --check   same run, prints what it found, saves screenshots to ./logs
import { chromium } from 'playwright-core'
import { mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { platform } from 'node:os'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
loadEnv(join(HERE, '.env'))
const E = process.env
const CHECK = process.argv.includes('--check')
const DAYS = Number(E.DAYS || 60)
const LOGIN_URL = E.LOGIN_URL || 'https://app.foretees.com/v5/servlet/LoginPrompt?proshop&cn=applebrookgc'
const GOLF_URL = E.GOLF_URL || 'https://app.foretees.com/v5/assets/legacy/proshop_welns2.htm'
const DINING_URL = E.DINING_URL || 'https://app.foretees.com/dining_applebrookgc/'
const INGEST_URL = E.INGEST_URL || 'https://rwwequdlmndyitlsyhjb.supabase.co/functions/v1/foretees-ingest'
const PROFILE = E.PROFILE_DIR || join(HERE, 'profile')
const LOGS = join(HERE, 'logs')
const WIN = platform() === 'win32'
const CHROME = E.CHROMIUM || (WIN
  ? [E.PROGRAMFILES, E['PROGRAMFILES(X86)'], E.LOCALAPPDATA].filter(Boolean).map(d => join(d, 'Google', 'Chrome', 'Application', 'chrome.exe'))
  : ['/usr/bin/chromium', '/usr/bin/chromium-browser']).find(p => existsSync(p))

function loadEnv(p) {
  if (!existsSync(p)) return
  for (const line of readFileSync(p, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/)
    if (m && !(m[1] in process.env)) process.env[m[1]] = /^(['"]).*\1$/.test(m[2]) ? m[2].slice(1, -1) : m[2]
  }
}
const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const log = (...a) => console.log(new Date().toLocaleTimeString(), ...a)
const sleep = ms => new Promise(r => setTimeout(r, ms))

const today = new Date()
const FROM = ymd(today)
const TO = ymd(new Date(today.getTime() + DAYS * 864e5))
const AFTER = ymd(new Date(today.getTime() + (DAYS + 1) * 864e5))

async function post(body) {
  const r = await fetch(INGEST_URL, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-sync-key': E.SYNC_KEY }, body: JSON.stringify(body) })
  const t = await r.text()
  if (!r.ok) throw new Error(`hub said ${r.status}: ${t.slice(0, 300)}`)
  return JSON.parse(t)
}

async function shot(page, name) {
  try { mkdirSync(LOGS, { recursive: true }); await page.screenshot({ path: join(LOGS, `${ymd(new Date())}-${name}.png`), fullPage: true }) } catch { /* page gone */ }
}

// Sign in when ForeTees shows a password box (in the page or any frame). Same login for golf and dining.
async function signIn(page, label, user = E.FT_USER, pass = E.FT_PASS) {
  const findPw = async () => {
    for (const f of page.frames()) {
      const pw = f.locator('input[type=password]:visible').first()
      if (await pw.count().catch(() => 0)) return { f, pw }
    }
    return null
  }
  let hit = null
  for (let i = 0; i < 8 && !hit; i++) { hit = await findPw(); if (!hit) await sleep(1000) }
  if (!hit) return false
  if (!user || !pass) throw new Error(`${label}: ForeTees asked to sign in and no login is saved in .env`)
  log(`${label}: signing in`)
  const box = hit.f.locator('input[type=text]:visible, input[type=email]:visible, input:not([type]):visible').first()
  await box.fill(user)
  await hit.pw.fill(pass)
  await hit.pw.press('Enter')
  await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {})
  await sleep(2500)
  if (await findPw()) { await shot(page, `${label}-signin`); throw new Error(`${label}: sign in did not take (wrong password, or ForeTees changed its sign in page)`) }
  return true
}

// Golf: Reports > Tee Time Export, every day of the range, read straight from the report table.
async function golf(ctx) {
  const page = await ctx.newPage()
  // Start at the staff sign-in page and let ForeTees land wherever it goes after sign in.
  // Jumping to a pro shop page directly gets "Access Error" (no session) or "Unexpected Condition".
  await page.goto(LOGIN_URL, { waitUntil: 'domcontentloaded' })
  if (CHECK) await shot(page, 'golf-1-login')
  const signed = await signIn(page, 'golf')
  log(signed ? 'golf: signed in' : 'golf: no sign in box, using the saved session')
  await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {})
  if (CHECK) await shot(page, 'golf-2-landing')
  // Admin logins land on the Super Admin Menu: press its Golf button to get to the pro shop side.
  for (const f of page.frames()) {
    const went = await f.evaluate(() => {
      const fm = [...document.forms].find(x => x.activity_name?.value === 'Golf')
      if (!fm) return false
      fm.submit()
      return true
    }).catch(() => false)
    if (went) {
      log('golf: opened Golf from the admin menu')
      await sleep(2000)
      await page.waitForLoadState('domcontentloaded').catch(() => {})
      await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {})
      if (CHECK) await shot(page, 'golf-3-proshop')
      break
    }
  }
  const findExport = async tries => {
    for (let i = 0; i < tries; i++) {
      for (const f of page.frames()) {
        const h = await f.evaluate(() => [...document.querySelectorAll('a')].find(a => /tee\s*time\s*export/i.test(a.innerText))?.href || null).catch(() => null)
        if (h) return h
      }
      await sleep(1000)
    }
    return null
  }
  let href = await findExport(10)
  // Not on the landing page: try the pro shop menu pages.
  for (const url of [GOLF_URL, 'https://app.foretees.com/v5/servlet/Proshop_maintop']) {
    if (href) break
    await page.goto(url, { waitUntil: 'domcontentloaded' }).catch(() => {})
    await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {})
    href = await findExport(5)
  }
  if (!href) {
    await shot(page, 'golf-menu')
    const text = await page.locator('body').innerText().catch(() => '')
    if (/access error|log in before/i.test(text)) throw new Error('golf: ForeTees did not keep the sign in (check the login in .env)')
    throw new Error('golf: could not find Tee Time Export in the menu')
  }
  await page.goto(href, { waitUntil: 'domcontentloaded' })
  const ok = await page.evaluate(([from, to]) => {
    const fm = [...document.forms].find(f => f.start_date && f.end_date)
    if (!fm) return false
    fm.start_date.value = from; fm.end_date.value = to
    if (fm.excel) fm.excel.value = ''
    for (const d of ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']) if (fm[d]) fm[d].checked = true
    const want = ['date', 'time', 'course_name', 'front_back', '9_18_hole_indicator', 'event_name', 'player_1', 'player_2', 'player_3', 'player_4', 'player_5', 'member_numbers', 'modes_of_transportation']
    for (const el of fm.querySelectorAll('input[type=checkbox]')) if (!['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].includes(el.name)) el.checked = want.includes(el.name)
    const btn = [...fm.querySelectorAll('input, button')].find(b => /view via webpage/i.test(b.value || b.innerText || ''))
    if (!btn) return false
    btn.click()
    return true
  }, [FROM, TO])
  if (!ok) { await shot(page, 'golf-form'); throw new Error('golf: the Tee Time Export form has changed') }
  await page.waitForSelector('#tee_time_report', { timeout: 60000 }).catch(() => {})
  await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {})
  const table = await page.evaluate(() => {
    const t = document.querySelector('#tee_time_report')
    if (!t) return null
    const strip = h => { const d = document.createElement('div'); d.innerHTML = String(h ?? ''); return d.innerText.replace(/\s+/g, ' ').trim() }
    const heads = [...t.querySelectorAll('thead th')].map(th => th.innerText.replace(/\s+/g, ' ').trim())
    let rows
    const $ = window.jQuery
    if ($ && $.fn?.dataTable?.isDataTable?.(t)) rows = $(t).DataTable().rows().data().toArray().map(r => (Array.isArray(r) ? r : Object.values(r)).map(strip))
    else rows = [...t.tBodies[0].rows].filter(r => !r.querySelector('.dataTables_empty')).map(r => [...r.cells].map(c => c.innerText.replace(/\s+/g, ' ').trim()))
    return { heads, rows }
  })
  if (!table) { await shot(page, 'golf-report'); throw new Error('golf: the report table did not load') }
  // Headers run Date, Time, Course Name, Front/Back, Event Name, Player 1, Member Number, Mode of Transportation, Player 2, ...
  const rows = table.rows.map(cells => {
    const r = { golfers: [] }
    table.heads.forEach((h, i) => {
      const v = cells[i] ?? ''
      if (/^date$/i.test(h)) r.date = v
      else if (/^time$/i.test(h)) r.time = v
      else if (/course/i.test(h)) r.course = v
      else if (/front|back/i.test(h)) r.side = v
      else if (/9\/18|hole/i.test(h)) r.holes = v
      else if (/event/i.test(h)) r.event = v
      else if (/^player/i.test(h)) r.golfers.push({ name: v })
      else if (/member/i.test(h) && r.golfers.length) r.golfers[r.golfers.length - 1].mem = v
      else if (/transport/i.test(h) && r.golfers.length) r.golfers[r.golfers.length - 1].mot = v
    })
    return r
  })
  if (CHECK) await shot(page, 'golf-report')
  await page.close()
  log(`golf: ${rows.length} tee times`)
  return { rows }
}

// Dining: open Upcoming Reservations and widen the app's own request to the whole range (cancellations and
// waitlist included), with the range's events added to the same batch. The app signs its own request.
async function dining(ctx) {
  const page = await ctx.newPage()
  let got = null
  let marked = false
  let refused = ''
  // Watch the whole browser, since Continue to Dining may open the dining site in a new tab.
  const API = '**/v5/servlet/API**'
  await ctx.route(API, async route => {
    const req = route.request()
    let cmds
    try { cmds = JSON.parse(req.postData() || '') } catch { return route.continue() }
    let i = Array.isArray(cmds) ? cmds.findIndex(c => c?.command === 'diningReservation') : -1
    if (i < 0 || marked) return route.continue()
    marked = true
    // Ask for only what the hub needs (reservations and events). The page's own batch also reads
    // things like Guest Type records, which some logins can't, and one refusal fails the whole batch.
    const keep = (cmds[i].include_fields || []).filter(f => !/guest_?type/i.test(f))
    cmds = [{
      ...cmds[i], limit: 5000, limit_offset: 0, row_count: true,
      filter: [
        { field: 'dateTime', operator: 'GREATER_OR_EQUAL', values: [`${FROM} 00:00:00`] },
        { field: 'dateTime', operator: 'LESS_THAN', values: [`${AFTER} 00:00:00`] },
      ],
      order_by: ['dateTime:ASC'],
      include_fields: [...new Set([...keep, 'eventName', 'locationName', 'details', 'diningReservationDetail.member'])],
    }, { command: 'diningEvent', filter: [{ field: 'date', operator: 'GREATER_OR_EQUAL', values: [FROM] }, { field: 'date', operator: 'LESS_OR_EQUAL', values: [TO] }] }]
    i = 0
    const resp = await route.fetch({ postData: JSON.stringify(cmds) })
    try {
      const j = await resp.json()
      // Refused (wrong login still loaded): forget it and wait for the next request after signing in.
      if (j?.success === false && /do not have access/i.test(j.error || '')) { refused = j.error; marked = false }
      else got = { j, resIdx: i, evIdx: cmds.length - 1 }
    } catch { got = { error: `status ${resp.status()}` } }
    return route.fulfill({ response: resp })
  })
  const base = DINING_URL.replace(/#.*$/, '')
  // Same path as by hand: sign in, then Continue to Dining on the admin menu, which hands the dining site its login.
  await page.goto(LOGIN_URL, { waitUntil: 'domcontentloaded' })
  await signIn(page, 'dining')
  await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {})
  // An old saved dining login would win over the handoff, so clear it first.
  await page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('ft-dining-token')).forEach(k => localStorage.removeItem(k))).catch(() => {})
  let went = false
  for (const f of page.frames()) {
    went = await f.evaluate(() => {
      const fm = [...document.forms].find(x => x.todo?.value === 'dining2')
      if (!fm) return false
      fm.target = '_top'
      fm.submit()
      return true
    }).catch(() => false)
    if (went) break
  }
  if (!went) { await shot(page, 'dining-1-menu'); throw new Error('dining: no Dining Admin button on the admin menu') }
  await sleep(2000)
  await page.waitForLoadState('domcontentloaded').catch(() => {})
  // Next page: "This will connect you with the ForeTees Dining system" and a Continue to Dining button.
  // It may open dining in this tab or a new one; follow whichever happens.
  let dpage = page
  if (!/dining_/.test(page.url())) {
    const btn = page.locator('input[type=submit], input[type=button], button, a').filter({ hasText: /continue to dining/i })
      .or(page.locator('input[value*="Continue to Dining" i]')).first()
    if (!(await btn.count())) { await shot(page, 'dining-1-connect'); throw new Error('dining: no Continue to Dining button') }
    const popup = ctx.waitForEvent('page', { timeout: 45000 }).catch(() => null)
    await btn.click()
    const hit = await Promise.race([
      page.waitForURL(/dining_/, { timeout: 45000 }).then(() => page).catch(() => null),
      popup.then(async p => { if (p) await p.waitForURL(/dining_/, { timeout: 45000 }).catch(() => {}); return p }),
    ])
    if (hit) dpage = hit
  }
  await dpage.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {})
  if (CHECK) await shot(dpage, 'dining-2-dashboard')
  if (!/dining_/.test(dpage.url())) throw new Error('dining: Continue to Dining did not open the dining site')
  log('dining: opened the dining site')
  await dpage.evaluate(() => { location.hash = '#/reservations/upcoming' })
  for (let i = 0; i < 45 && !got; i++) await sleep(1000)
  if (CHECK) await shot(dpage, 'dining')
  await ctx.unroute(API).catch(() => {})
  if (dpage !== page) await dpage.close().catch(() => {})
  await page.close()
  if (!got) throw new Error(refused ? `dining: ForeTees said ${refused}` : 'dining: the reservations list never loaded')
  if (got.error) throw new Error(`dining: ${got.error}`)
  // A refusal on one part still returns the others; only stop when the reservations themselves are missing.
  if (got.j?.success === false && !Array.isArray(got.j.results?.[got.resIdx]) && !Array.isArray(got.j.results?.[got.resIdx]?.results)) {
    throw new Error(`dining: ForeTees said ${got.j.error || 'no'}`)
  }
  const pick = x => (Array.isArray(x) ? x : Array.isArray(x?.results) ? x.results : [])
  const raw = pick(got.j.results?.[got.resIdx])
  const events = pick(got.j.results?.[got.evIdx])
  const KEEP = ['memNum', 'allergyInformation', 'drinkPreference', 'foodPreference', 'diningSpecialRequests']
  const reservations = raw.map(r => ({
    id: r.id, eventId: r.eventId, eventName: r.eventName, locationName: r.locationName, mealPeriodName: r.mealPeriodName,
    dateTime: r.dateTime, date: r.date, time: r.time, covers: r.covers, cancelled: r.cancelled, waitlist: r.waitlist,
    notes: r.notes, specialRequests: r.specialRequests, memberSpecialRequests: r.memberSpecialRequests,
    details: (r.details || []).map(d => ({
      memberId: d.memberId, guestId: d.guestId, name: d.name, nameProper: d.nameProper, cancelled: d.cancelled,
      member: d.member ? Object.fromEntries(KEEP.map(k => [k, d.member[k] ?? ''])) : null,
    })),
  }))
  const evs = events.map(e => ({ id: e.id, name: e.name, date: e.date, endDate: e.endDate, startTime: e.startTime, endTime: e.endTime, time: e.time }))
  log(`dining: ${reservations.length} reservations, ${evs.length} events`)
  return { reservations, events: evs, complete: raw.length < 5000 }
}

async function main() {
  if (!E.SYNC_KEY) throw Object.assign(new Error('SYNC_KEY missing from .env'), { step: 'setup' })
  if (!CHROME) throw Object.assign(new Error(WIN ? 'Chrome not found' : 'Chromium not found (apt install chromium)'), { step: 'setup' })
  log(`pulling ${FROM} to ${TO}`)
  const open = dir => chromium.launchPersistentContext(dir, {
    executablePath: CHROME, headless: E.HEADLESS === '1', viewport: { width: 1280, height: 900 },
    // On Windows with a visible window, park it off-screen so it never shows up while someone's working.
    args: ['--no-first-run', '--disable-dev-shm-usage', ...(WIN && E.HEADLESS !== '1' ? ['--window-position=-32000,-32000'] : [])],
  })
  let ctx = await open(PROFILE)
  let step = 'golf'
  try {
    const g = await golf(ctx)
    step = 'dining'
    const d = await dining(ctx)
    step = 'upload'
    const out = await post({ range: { from: FROM, to: TO }, golf: g, dining: d })
    log('hub:', JSON.stringify(out.stats || out))
  } catch (e) {
    e.step = e.step || step
    throw e
  } finally {
    await ctx.close().catch(() => {})
  }
}

main().catch(async e => {
  console.error(`failed at ${e.step || '?'}: ${e.message}`)
  mkdirSync(LOGS, { recursive: true })
  writeFileSync(join(LOGS, 'last-error.txt'), `${new Date().toISOString()} ${e.step || ''}\n${e.stack || e.message}\n`)
  if (E.SYNC_KEY) await post({ error: e.message, step: e.step || '' }).catch(() => {})
  // Let Node exit on its own (process.exit mid-cleanup trips a libuv assertion on Windows).
  process.exitCode = 1
  setTimeout(() => process.exit(1), 5000).unref()
})
