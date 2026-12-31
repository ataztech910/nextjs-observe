// Takes the docs' screenshots of the observer UI: starts the observer built in this repo with its demo data (the
// workshop "shop" scenario), opens each page in headless Chromium and writes static/img/docs/<name>.png.
// Run `npm run build` in packages/next-observer first, then `npm run screenshots` here: all shots, or only the ones
// named, as in `npm run screenshots -- goals board`.
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const bin = fileURLToPath(new URL('../../packages/next-observer/dist/bin.js', import.meta.url))
const out = fileURLToPath(new URL('../static/img/docs/', import.meta.url))
if (!existsSync(bin)) throw new Error(`no observer build at ${bin}: run npm run build in packages/next-observer`)

const checkout = 'POST /api/checkout'
/**
 * One entry per shot: the page (from the ids of the demo's trace, goal and board), what shows it has loaded, what to
 * do before the shot, and whether the regression banner stays in it.
 */
const shots = [
  // The request charts, which the page describes, sit below Recorded traffic once the demo records visits.
  { name: 'overview', path: () => '/', ready: 'text=Activity over time', banner: true, act: async page => {
    await page.getByText('Slowest').first().waitFor()
    await page.waitForTimeout(500) // Recorded traffic settles above the charts
    await page.getByText('Requests', { exact: true }).first().evaluate(title => window.scrollBy(0, title.getBoundingClientRect().top - 24))
  } },
  { name: 'errors', path: () => '/errors', ready: 'text=occurrences' },
  { name: 'traces', path: () => '/traces', ready: 'role=columnheader[name="Trace"]' },
  { name: 'trace', path: ids => `/traces/${ids.trace}`, ready: 'text=Where the time went' },
  { name: 'operation', path: () => `/operation?name=${encodeURIComponent(checkout)}&service=shop`, ready: 'text=Latency distribution' },
  { name: 'goals', path: () => '/goals', ready: 'text=Purchase funnel' },
  {
    name: 'goal-new', path: () => '/goals', ready: 'text=Purchase funnel',
    act: async page => {
      await page.getByRole('button', { name: 'New goal' }).click()
      await page.getByLabel('Reached when').selectOption('steps')
    },
  },
  { name: 'goal-funnel', path: ids => `/goals/${ids.goal}`, ready: 'text=Visits that stopped here' },
  { name: 'goal-traces', path: ids => `/goals/${ids.goal}`, ready: 'text=Where visits dropped off', act: page => page.getByText('Next to the traces').scrollIntoViewIfNeeded() },
  { name: 'board', path: ids => `/boards/${ids.board}`, ready: 'text=Checkout p95 by version' },
  { name: 'board-edit', path: ids => `/boards/${ids.board}`, ready: 'text=Checkout p95 by version', act: page => page.getByRole('button', { name: 'Edit layout' }).click() },
  // The demo's detector starts these on its own, with the mock model: they need a minute of live traffic.
  { name: 'investigations', path: () => '/chat', ready: 'text=Pin to board', timeout: 90_000 },
  { name: 'investigation-cards', path: () => '/chat', ready: 'text=Pin to board', timeout: 90_000, act: page => page.getByText('Recent traces').first().evaluate(card => card.scrollIntoView({ block: 'start' })) },
  {
    // Not saved: a provider chosen, its models from the public reference catalog, a model's rates filled in.
    name: 'settings-ai', path: () => '/settings', ready: 'role=button[name="AI models"]',
    act: async page => {
      await page.getByLabel('Provider').selectOption('anthropic')
      const model = page.locator('select:has(option[value^="claude"])')
      await model.waitFor({ timeout: 15_000 })
      await model.selectOption(await model.locator('option[value^="claude"]').first().getAttribute('value'))
    },
  },
]
const named = process.argv.slice(2)
const unknown = named.filter(name => !shots.some(shot => shot.name === name))
if (unknown.length) throw new Error(`no shot named ${unknown.join(', ')}; the shots are ${shots.map(shot => shot.name).join(', ')}`)
const chosen = named.length ? shots.filter(shot => named.includes(shot.name)) : shots

const port = await new Promise((resolve, reject) => {
  const probe = createServer().once('error', reject).listen(0, '127.0.0.1', () => {
    const { port } = probe.address()
    probe.close(() => resolve(port))
  })
})
const base = `http://127.0.0.1:${port}`
// The demo records sample visits (and goals over them) only with a semantic database; both files go with the run.
const data = await mkdtemp(join(tmpdir(), 'observer-screenshots-'))
// A real install always has an owner, and Settings needs one: created at startup, signed in below.
const owner = { email: 'owner@example.com', password: `${randomBytes(18).toString('base64url')}Aa1` }
await writeFile(join(data, 'owner-password'), owner.password, { mode: 0o600 })
const observer = spawn(process.execPath, [bin, 'collector', '--demo', '--host', '127.0.0.1', '--port', String(port),
  '--trace-db', join(data, 'traces.sqlite'), '--semantic-db', join(data, 'sessions.sqlite'), '--auth-db', join(data, 'auth.sqlite')], {
  env: { ...process.env, OBSERVE_AI: 'mock', BROWSER: 'none', OBSERVE_OWNER_EMAIL: owner.email, OBSERVE_OWNER_PASSWORD_FILE: join(data, 'owner-password') },
  stdio: ['ignore', 'ignore', 'inherit'],
})
let cookie
const exited = new Promise(resolve => observer.once('exit', resolve))
const stop = () => { if (observer.exitCode === null && observer.signalCode === null) observer.kill('SIGTERM') }
process.once('SIGINT', () => { stop(); process.exit(130) })

let browser
try {
  await waitForHealth()
  const login = await fetch(`${base}/api/auth/login`, {
    method: 'POST', headers: { origin: base, 'content-type': 'application/json' }, body: JSON.stringify(owner),
  })
  if (!login.ok) throw new Error(`sign-in failed: ${login.status} ${await login.text()}`)
  cookie = login.headers.get('set-cookie').split(';')[0]
  const ids = {}
  // A slow checkout of v2 that also failed to send its receipt: the critical path and an error in one trace.
  const slow = await api(`/api/traces?operation=${encodeURIComponent(checkout)}&minDurationMs=2000&limit=20`)
  ids.trace = (slow.find(t => t.errorCount > 0) ?? slow[0])?.traceId
  ids.goal = (await api('/api/analytics/goals?app=shop')).find(goal => goal.name === 'Purchase funnel')?.id
  if (!ids.trace || !ids.goal) throw new Error('the demo data has no slow checkout trace or no purchase funnel')
  // Building a board by chat needs a real model; this adds the blocks the way the builder does.
  if (chosen.some(shot => shot.name.startsWith('board'))) {
    ids.board = (await api('/api/boards', { title: 'Checkout after v2', description: 'Did v2 cost us sales?' })).id
    await api(`/api/boards/${ids.board}`, { action: 'add', blocks: [
      { title: 'Paid conversion', source: { kind: 'goal', goalId: ids.goal, window: '7d' } },
      { title: 'Purchase funnel', source: { kind: 'funnel', goalId: ids.goal, window: '7d' } },
      { title: 'Checkout p95 by version', source: { kind: 'series', service: 'shop', operation: checkout, window: '1h', metric: 'p95', byVersion: true } },
      { title: 'Errors', source: { kind: 'errors', service: 'shop', window: '1h' } },
    ] })
  }

  browser = await chromium.launch()
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark', locale: 'en-US' })
  const [name, value] = cookie.split(/=(.*)/)
  await context.addCookies([{ name, value, url: base }])
  const page = await context.newPage()
  for (const shot of chosen) {
    await page.goto(base + shot.path(ids))
    await page.locator(shot.ready).first().waitFor({ timeout: shot.timeout ?? 15_000 })
    const banner = page.getByRole('heading', { name: /looks like a regression/ })
    if (shot.banner) await banner.waitFor({ timeout: 15_000 })
    else if (await banner.isVisible()) await page.getByRole('button', { name: 'Dismiss' }).last().click()
    await shot.act?.(page)
    await page.waitForTimeout(800) // charts animate in
    await page.screenshot({ path: `${out}${shot.name}.png` })
    console.log(`static/img/docs/${shot.name}.png`)
  }
} finally {
  await browser?.close()
  stop()
  await exited
  await rm(data, { recursive: true, force: true })
}

/** GET, or POST a JSON body from the observer's own origin as its UI does. */
async function api(path, body) {
  const res = await fetch(base + path, body === undefined ? { headers: { cookie } } : {
    method: 'POST', headers: { cookie, origin: base, 'content-type': 'application/json' }, body: JSON.stringify(body),
  })
  if (!res.ok) throw new Error(`${body === undefined ? 'GET' : 'POST'} ${path}: ${res.status} ${await res.text()}`)
  return res.json()
}

async function waitForHealth() {
  const until = Date.now() + 30_000
  while (Date.now() < until) {
    if (observer.exitCode !== null) throw new Error(`the observer exited with code ${observer.exitCode}`)
    try { if ((await fetch(`${base}/health`)).ok) return } catch { /* not listening yet */ }
    await new Promise(resolve => setTimeout(resolve, 250))
  }
  throw new Error('the observer did not start within 30 s')
}
