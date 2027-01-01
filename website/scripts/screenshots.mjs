// Takes the docs' screenshots of the observer UI: starts the observer built in this repo with its demo data (the
// workshop "shop" scenario), opens each page in headless Chromium and writes static/img/docs/<name>.png.
// Run `npm run build` in packages/next-observer first, then `npm run screenshots` here: all shots, or only the ones
// named, as in `npm run screenshots -- goals board`.
import { execFileSync, spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { generateKeyPairSync, randomBytes } from 'node:crypto'
import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { createServer as createHttpServer } from 'node:http'
import { createRequire } from 'node:module'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const bin = fileURLToPath(new URL('../../packages/next-observer/dist/bin.js', import.meta.url))
const out = fileURLToPath(new URL('../static/img/docs/', import.meta.url))
if (!existsSync(bin)) throw new Error(`no observer build at ${bin}: run npm run build in packages/next-observer`)

const checkout = 'POST /api/checkout'
/** Opens the newest demo visit that paid, and in its timeline the payment step. */
async function openPaidVisit(page) {
  const rows = page.getByRole('complementary', { name: 'Recorded sessions' }).locator('button[aria-pressed]')
  const paid = page.locator('[aria-label="Session timeline"] button[aria-expanded]', { hasText: 'Paid for the order' })
  for (let i = 0; i < 40 && !(await paid.count()); i++) {
    await rows.nth(i).click()
    await paid.waitFor({ timeout: 1500 }).catch(() => {})
  }
  await paid.first().click()
  await page.getByRole('button', { name: 'Open details' }).waitFor()
}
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
  // Recorded traffic on Overview, counting browsers: what the visitor IDs of the demo visits give.
  { name: 'recorded-traffic', path: () => '/?window=7d', ready: 'role=region[name="Recorded traffic"]', act: async page => {
    const traffic = page.getByRole('region', { name: 'Recorded traffic' })
    await traffic.getByRole('group', { name: 'Traffic metric' }).getByRole('button', { name: 'Unique browsers' }).click()
    await traffic.evaluate(section => window.scrollBy(0, section.getBoundingClientRect().top - 24))
  } },
  { name: 'errors', path: () => '/errors', ready: 'text=occurrences' },
  { name: 'traces', path: () => '/traces', ready: 'role=columnheader[name="Trace"]' },
  { name: 'trace', path: ids => `/traces/${ids.trace}`, ready: 'text=Where the time went' },
  // A span of the app's own code, as 'use observe' records it: the details show its file and function.
  { name: 'use-observe-span', path: ids => `/traces/${ids.trace}`, ready: 'text=Where the time went', act: async page => {
    await page.locator('[data-span-name="chargePayment"]').first().click()
    await page.getByTestId('span-details').getByText('lib/payment.ts').waitFor()
  } },
  // A demo visit in Semantic; ?replay= shows the Replay buttons a local app gets from OBSERVE_SEMANTIC_REPLAY_URL.
  { name: 'semantic', path: () => '/semantic?replay=http%3A%2F%2Flocalhost%3A3000', ready: '[aria-label="Session timeline"]', act: openPaidVisit },
  { name: 'semantic-details', path: () => '/semantic?replay=http%3A%2F%2Flocalhost%3A3000', ready: '[aria-label="Session timeline"]', act: async page => {
    await openPaidVisit(page)
    await page.getByRole('button', { name: 'Open details' }).click()
    await page.getByRole('link', { name: 'Open trace' }).waitFor()
    await page.getByText('Checkpoint JSON').click()
  } },
  // The trace a real next-observe/performance probe recorded (recordProbe), with its work span selected.
  { name: 'performance-trace', perf: true, path: ids => `/traces/${ids.perfTrace}`, ready: 'text=Where the time went', act: async page => {
    await page.locator('[data-span-name="filterProducts"]').first().click()
    await page.getByTestId('span-details').getByText('observe.perf.phase').waitFor()
  } },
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
  // Checks against a small local shop app. They start with the first of these shots, after the investigations shots, so
  // the failing one doesn't start an investigation of its own before those.
  {
    name: 'checks', checks: true, path: () => '/checks', ready: 'text=Synthetic tests',
    act: async page => {
      await startChecks()
      await page.waitForFunction(() => [...document.querySelectorAll('[data-testid=check-history]')]
        .filter(bars => bars.children.length >= 8).length >= 5, null, { timeout: 120_000 })
    },
  },
  {
    name: 'check-import', checks: true, path: () => '/checks', ready: 'role=button[name="Import tests"]',
    act: async page => {
      await startChecks()
      await page.getByTestId('check').first().waitFor()
      await page.getByRole('button', { name: 'Import tests' }).click()
      await page.getByLabel('Test definitions or Playwright files')
        .setInputFiles({ name: 'catalog.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(importedCheck, null, 2)) })
    },
  },
  {
    name: 'check-trace', checks: true, path: () => '/checks', ready: 'text=Synthetic tests',
    act: async page => {
      await startChecks()
      await page.locator('[data-testid=check]', { hasText: 'inventory is reachable' }).getByTestId('check-trace').click({ timeout: 60_000 })
      await page.getByTestId('trace-check').waitFor()
    },
  },
  // A Playwright check: the app's own test file in e2e/, chosen in Import tests as a deployed test. Its first run starts
  // 3 s after it is added, in a real browser against the shop.
  {
    name: 'playwright-import', checks: true, playwright: true, path: () => '/checks', ready: 'role=button[name="Import tests"]',
    act: async page => {
      await page.getByRole('button', { name: 'Import tests' }).click()
      await page.getByLabel('Deployed Playwright test').selectOption(playwrightSpec)
    },
  },
  {
    name: 'playwright-check', checks: true, playwright: true, path: () => '/checks', ready: 'text=Synthetic tests',
    act: async page => {
      await startPlaywright()
      const card = page.locator('[data-testid=check]', { hasText: playwrightSpec })
      await card.getByTestId('check-tests').waitFor({ timeout: 120_000 })
      await card.evaluate(element => element.scrollIntoView({ block: 'center' }))
    },
  },
  {
    name: 'playwright-trace', checks: true, playwright: true, path: () => '/checks', ready: 'text=Synthetic tests',
    act: async page => {
      await startPlaywright()
      await page.locator('[data-testid=check]', { hasText: playwrightSpec }).getByTestId('check-trace').click({ timeout: 120_000 })
      await page.getByTestId('trace-check').waitFor()
    },
  },
  // With the run's ingest key: one span sent with a wrong key shows up as the last refused request.
  {
    name: 'settings-connect', ingest: true, path: () => '/settings?section=connect', ready: 'role=heading[name="Ingest key"]',
    act: async page => {
      const refused = await fetch(`${base}/v1/traces`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': 'an-old-key' }, body: '{}' })
      if (refused.status !== 401) throw new Error(`a wrong ingest key got ${refused.status}, not 401`)
      await page.reload()
      await page.getByText('wrong key').waitFor()
    },
  },
  // The switch filled in but not submitted: no database is needed, and the field masks the URL.
  {
    name: 'settings-database', path: () => '/settings?section=database', ready: 'role=heading[name="Telemetry database"]',
    act: async page => {
      await page.getByLabel('Destination').first().selectOption('postgres') // "Existing data" mentions the destination too
      await page.getByLabel('Connection URL').fill('postgresql://observer:example@db.example.com:5432/postgres?sslmode=verify-full')
      await page.getByLabel('Existing data').selectOption('copy')
    },
  },
  // The sign-in pages. Setup and activation run on observers of their own: this one has its owner and no activation.
  {
    name: 'owner-setup', separate: 'setup', path: () => '/setup', ready: 'role=heading[name="Create the instance owner"]',
    act: async page => {
      await page.getByLabel('Email').fill('owner@example.com')
      await page.locator('#owner-password').fill('Azulejo-tiles-2026')
      await page.getByText('Strong', { exact: true }).waitFor()
    },
  },
  { name: 'owner-login', signedOut: true, path: () => '/login', ready: 'role=heading[name="Sign in to Observer"]' },
  { name: 'owner-activation', separate: 'activation', path: () => '/activation', ready: 'role=heading[name="Activate your free copy"]' },
  // These five need the local n8n and broker of `npm run flows-stand -- up`; without them they are skipped.
  {
    name: 'settings-n8n', flows: true, path: () => '/settings?section=integrations', ready: 'text=runs imported',
    act: async page => {
      await page.getByRole('button', { name: 'Edit connection' }).first().click()
      await page.getByRole('button', { name: 'Test connection' }).click()
      await page.getByText('n8n reachable').waitFor()
    },
  },
  { name: 'flows', flows: true, path: () => '/flows', ready: 'role=table[name="Monitored workflows"]' },
  { name: 'flow-run', flows: true, path: ids => ids.run, ready: 'text=View trace' },
  // Last, so that the other shots fill the minute after which the silent topics miss their heartbeat.
  {
    name: 'settings-mqtt', flows: true, path: () => '/settings?section=integrations', ready: 'text=missed the heartbeat', timeout: 150_000,
    act: async (page, ids) => {
      publish('devices/scanner-1/events', ids.order) // the scanner reports the failed order: a live message
      await page.locator('td', { hasText: ids.order.event_id }).waitFor({ timeout: 15_000 })
      await mqttSection(page).evaluate(section => section.scrollIntoView({ block: 'start' }))
    },
  },
  {
    name: 'mqtt-connect', flows: true, path: () => '/settings?section=integrations', ready: 'role=heading[name="MQTT"]',
    act: async page => {
      const mqtt = mqttSection(page)
      await mqtt.getByRole('button', { name: 'Edit connection' }).click()
      await mqtt.getByRole('button', { name: 'Test connection' }).click()
      await mqtt.getByText('Connected and subscribed').waitFor()
      await mqtt.evaluate(section => section.scrollIntoView({ block: 'start' }))
    },
  },
  {
    // The key is this run's throwaway observer's, and the field masks it.
    name: 'settings-mcp', flows: true, path: () => '/settings?section=integrations', ready: 'role=button[name="Connect an assistant"]',
    act: async page => {
      await page.getByRole('button', { name: 'Connect an assistant' }).click()
      await page.getByPlaceholder('Laptop assistant').fill('Laptop assistant')
      await page.getByRole('button', { name: 'Create read-only key' }).click()
      await page.getByText('Copy it now.').waitFor()
      await page.getByText('Codex setup').click()
      await page.getByRole('heading', { name: 'Observer MCP' }).evaluate(title => title.scrollIntoView({ block: 'start' }))
    },
  },
  // Alert rules over the demo, the stand's n8n and broker. Telegram isn't connected: deliveries are recorded as skipped.
  {
    name: 'alerts', flows: true, ingest: true, path: () => '/alerts', ready: 'role=heading[name="Alert rules"]',
    act: async (page, ids) => {
      await startAlerts(ids)
      await page.reload()
      await page.getByText('Scanners went quiet').waitFor()
    },
  },
  {
    name: 'alert-rule', flows: true, ingest: true, path: () => '/alerts', ready: 'role=button[name="Add rule"]',
    act: async page => {
      await page.getByRole('button', { name: 'Add rule' }).click()
      await page.getByLabel('Rule name').fill('Checkout conversion low')
      await page.getByLabel('Trigger').selectOption('goal')
      await page.locator('select[name=goal]').selectOption({ label: 'shop · Purchase funnel' })
      await page.getByLabel('Metric').selectOption('conversion')
      await page.getByLabel('Alert when below').fill('5')
      await page.getByLabel('Minimum visits').fill('20')
      await page.getByLabel('Minimum time between alerts (minutes)').fill('60')
    },
  },
  {
    name: 'alert-history', flows: true, ingest: true, path: () => '/alerts', ready: 'role=heading[name="Delivery history"]',
    act: async (page, ids) => {
      await startAlerts(ids)
      await page.getByRole('cell', { name: 'Workflow', exact: true }).waitFor({ timeout: 90_000 })
      await page.getByRole('heading', { name: 'Delivery history' }).evaluate(title => title.scrollIntoView({ block: 'start' }))
    },
  },
]
const mqttSection = page => page.locator('section').filter({ has: page.getByRole('heading', { name: 'MQTT', exact: true }) })
// The app's observe.checks.mjs, every 5 s so that the bars fill within a minute, and a test imported in the UI.
const fileChecks = [
  { name: 'home page shows the shop', url: '/', everySeconds: 5, expect: { bodyIncludes: 'Porto Shop' } },
  { name: 'catalog answers fast', url: '/api/products', everySeconds: 5, expect: { status: 200, maxMs: 300 } },
  { name: 'guests cannot see orders', url: '/api/orders', everySeconds: 5, expect: { status: [401, 403] } },
  { name: 'checkout refuses a bad quantity', url: '/api/checkout', method: 'POST', body: { quantity: 99 }, everySeconds: 5, expect: { status: 400 } },
  { name: 'inventory is reachable', url: '/api/inventory', everySeconds: 5, expect: { status: 200 } },
]
const importedCheck = { name: 'Catalog is available', url: '/api/products', expect: { status: 200 }, cron: '*/15 * * * *' }
// The app's Playwright tests: the README's fixture that links the run to the server, and a flow whose stock step fails
// on the shop's 503. They import `playwright/test`: the website has `playwright`, which carries the test runner.
const playwrightSpec = 'e2e/order-flow.spec.ts'
const playwrightFiles = {
  'playwright.config.cjs': `module.exports = { testDir: 'e2e', workers: 1, use: {
  baseURL: process.env.PLAYWRIGHT_BASE_URL ?? 'http://localhost:3000', trace: 'retain-on-failure', screenshot: 'only-on-failure' } }
`,
  'e2e/fixtures.ts': `import { test as base } from 'playwright/test'
export * from 'playwright/test'
const headers: Record<string, string> = JSON.parse(process.env.OBSERVE_CHECK_HEADERS ?? '{}')
export const test = base.extend({
  context: async ({ context, baseURL }, use) => {
    const origin = baseURL && new URL(baseURL).origin
    if (origin) await context.route((url) => url.origin === origin, (route) => route.fallback({ headers: { ...route.request().headers(), ...headers } }))
    await use(context)
  },
})
`,
  [playwrightSpec]: `import { expect, test } from './fixtures'
test('home page shows the shop', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Porto Shop' })).toBeVisible()
})
test('catalog lists the tiles', async ({ page }) => {
  await page.goto('/api/products')
  await expect(page.locator('body')).toContainText('Azulejo tile')
})
test('stock is shown for the cart', async ({ page }) => {
  const response = await page.goto('/api/inventory')
  expect(response?.status(), 'the inventory answers').toBe(200)
})
`,
}
const named = process.argv.slice(2)
const unknown = named.filter(name => !shots.some(shot => shot.name === name))
if (unknown.length) throw new Error(`no shot named ${unknown.join(', ')}; the shots are ${shots.map(shot => shot.name).join(', ')}`)
const standFile = join(tmpdir(), 'observer-flows-stand', 'stand.json')
const stand = existsSync(standFile) ? JSON.parse(await readFile(standFile, 'utf8')) : undefined
if (stand) stand.key = (await readFile(join(standFile, '..', 'api-key'), 'utf8')).trim()
const chosen = (named.length ? shots.filter(shot => named.includes(shot.name)) : shots).filter(shot => {
  if (shot.flows && !stand) console.log(`skipped ${shot.name}: no n8n stand, run npm run flows-stand -- up first`)
  return !shot.flows || stand
})
// External alert events need an ingest key: a throwaway one for this run, which the shop then sends with its spans.
const ingestKey = chosen.some(shot => shot.ingest) ? randomBytes(24).toString('base64url') : undefined

const port = await new Promise((resolve, reject) => {
  const probe = createServer().once('error', reject).listen(0, '127.0.0.1', () => {
    const { port } = probe.address()
    probe.close(() => resolve(port))
  })
})
const base = `http://127.0.0.1:${port}`
const shop = chosen.some(shot => shot.checks) ? await startShop() : undefined
// The demo records sample visits (and goals over them) only with a semantic database; both files go with the run.
// The real path: Playwright reports its files under it (macOS's /var is a link to /private/var).
const data = await realpath(await mkdtemp(join(tmpdir(), 'observer-screenshots-')))
// A real install always has an owner, and Settings needs one: created at startup, signed in below.
const owner = { email: 'owner@example.com', password: `${randomBytes(18).toString('base64url')}Aa1` }
await writeFile(join(data, 'owner-password'), owner.password, { mode: 0o600 })
// The run's folder is the app root: its tests in e2e/, and Playwright through a link to the website's node_modules.
if (chosen.some(shot => shot.playwright)) {
  await symlink(fileURLToPath(new URL('../node_modules', import.meta.url)), join(data, 'node_modules'), 'dir')
  await mkdir(join(data, 'e2e'))
  for (const [file, text] of Object.entries(playwrightFiles)) await writeFile(join(data, file), text)
}
const observer = spawn(process.execPath, [bin, 'collector', '--demo', '--host', '127.0.0.1', '--port', String(port),
  '--trace-db', join(data, 'traces.sqlite'), '--semantic-db', join(data, 'sessions.sqlite'), '--auth-db', join(data, 'auth.sqlite'), '--root', data], {
  env: { ...process.env, OBSERVE_AI: 'mock', BROWSER: 'none', OBSERVE_OWNER_EMAIL: owner.email, OBSERVE_OWNER_PASSWORD_FILE: join(data, 'owner-password'),
    ...(shop ? { OBSERVE_APP_URL: shop.url } : {}), ...(ingestKey ? { OBSERVE_API_KEY: ingestKey } : {}) },
  stdio: ['ignore', 'ignore', 'inherit'],
})
let cookie
let checksStarted
let playwrightStarted
let alertsStarted
const separates = []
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
  if (chosen.some(shot => shot.flows)) await connectStand(slow, ids)
  if (chosen.some(shot => shot.perf)) ids.perfTrace = await recordProbe()

  browser = await chromium.launch()
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark', locale: 'en-US' })
  const [name, value] = cookie.split(/=(.*)/)
  await context.addCookies([{ name, value, url: base }])
  const page = await context.newPage()
  for (const shot of chosen) {
    // A shot of the sign-in pages: the main observer without its cookie, or an observer of its own.
    const own = shot.separate ? await separateObserver(shot.separate, browser) : undefined
    const view = own?.page ?? (shot.signedOut ? await browser.newPage({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark', locale: 'en-US' }) : page)
    await view.goto((own?.base ?? base) + shot.path(ids))
    await view.locator(shot.ready).first().waitFor({ timeout: shot.timeout ?? 15_000 })
    const banner = view.getByRole('heading', { name: /looks like a regression/ })
    if (shot.banner) await banner.waitFor({ timeout: 15_000 })
    else if (await banner.isVisible()) await view.getByRole('button', { name: 'Dismiss' }).last().click()
    await shot.act?.(view, ids)
    await view.waitForTimeout(800) // charts animate in
    await view.screenshot({ path: `${out}${shot.name}.png` })
    console.log(`static/img/docs/${shot.name}.png`)
    if (view !== page) await view.close()
  }
} finally {
  await browser?.close()
  stop()
  await exited
  shop?.server.close()
  await rm(data, { recursive: true, force: true })
  for (const extra of separates) await extra.stop()
}

/**
 * An observer of its own for one shot, in its own folder, without the demo: `setup` has no owner yet (as `start` on
 * a direct local connection shows it); `activation` asks for a free key, from a registration service at a loopback
 * address with a key made for this run. Nothing listens there, and nothing is requested from it.
 */
async function separateObserver(kind, browser) {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'observer-screenshots-')))
  const port = await freePort()
  const own = `http://127.0.0.1:${port}`
  const env = { ...process.env, OBSERVE_AI: 'mock', BROWSER: 'none', OBSERVE_HOST: '127.0.0.1', OBSERVE_PORT: String(port) }
  let args = ['start']
  if (kind === 'setup') env.OBSERVE_DATA_DIR = dir
  else {
    await writeFile(join(dir, 'owner-password'), owner.password, { mode: 0o600 })
    await writeFile(join(dir, 'registration.pem'), generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'pem' }))
    args = ['collector', '--auth-db', join(dir, 'auth.sqlite'), '--trace-db', join(dir, 'traces.sqlite')]
    Object.assign(env, { OBSERVE_OWNER_EMAIL: owner.email, OBSERVE_OWNER_PASSWORD_FILE: join(dir, 'owner-password'),
      OBSERVE_REGISTRATION_URL: `http://127.0.0.1:${await freePort()}`, OBSERVE_REGISTRATION_PUBLIC_KEY_FILE: join(dir, 'registration.pem') })
  }
  const child = spawn(process.execPath, [bin, ...args], { cwd: dir, env, stdio: ['ignore', 'ignore', 'inherit'] })
  const gone = new Promise(resolve => child.once('exit', resolve))
  const extra = { stop: async () => {
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM')
    await gone
    await rm(dir, { recursive: true, force: true })
  } }
  separates.push(extra)
  const until = Date.now() + 30_000
  for (;;) {
    if (child.exitCode !== null) throw new Error(`the ${kind} observer exited with code ${child.exitCode}`)
    if (await fetch(`${own}/health`).then(res => res.ok, () => false)) break
    if (Date.now() > until) throw new Error(`the ${kind} observer did not start within 30 s`)
    await new Promise(resolve => setTimeout(resolve, 250))
  }
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark', locale: 'en-US' })
  if (kind === 'activation') {
    const login = await fetch(`${own}/api/auth/login`, { method: 'POST', headers: { origin: own, 'content-type': 'application/json' }, body: JSON.stringify(owner) })
    if (!login.ok) throw new Error(`sign-in to the activation observer failed: ${login.status}`)
    const [name, value] = login.headers.get('set-cookie').split(';')[0].split(/=(.*)/)
    await context.addCookies([{ name, value, url: own }])
  }
  return { base: own, page: await context.newPage() }
}

function freePort() {
  return new Promise((resolve, reject) => {
    const probe = createServer().once('error', reject).listen(0, '127.0.0.1', () => {
      const { port } = probe.address()
      probe.close(() => resolve(port))
    })
  })
}

/**
 * Runs the real next-observe/performance probe from this repo's build, with the OpenTelemetry SDK from next-observe's
 * own dependencies, and sends its spans to the observer. Returns the trace id of the interaction.
 */
async function recordProbe() {
  const otel = createRequire(new URL('../../packages/next-observe/package.json', import.meta.url))
  const { BasicTracerProvider, SimpleSpanProcessor } = otel('@opentelemetry/sdk-trace-base')
  const { OTLPTraceExporter } = otel('@opentelemetry/exporter-trace-otlp-http')
  const { resourceFromAttributes } = otel('@opentelemetry/resources')
  const { createPerformanceProbe } = await import(new URL('../../packages/next-observe/dist/performance.js', import.meta.url).href)
  let traceId
  const exporter = new OTLPTraceExporter({ url: `${base}/v1/traces`, headers: ingestKey ? { 'x-api-key': ingestKey } : {} })
  const provider = new BasicTracerProvider({
    resource: resourceFromAttributes({ 'service.name': 'shop-browser', 'service.version': 'v2' }),
    spanProcessors: [new SimpleSpanProcessor(exporter), { onStart() {}, onEnd: span => { traceId ??= span.spanContext().traceId }, forceFlush: async () => {}, shutdown: async () => {} }],
  })
  const probe = createPerformanceProbe({ mode: 'diagnostic', source: { file: 'src/search.tsx', site: 'Search.useMemo/v1' }, tracer: provider.getTracer('next-observe/performance') })
  const action = probe.startInteraction('search.action')
  action.measureSync('filterProducts', 'compute', () => { const until = performance.now() + 60; while (performance.now() < until); })
  action.event('react.commit', { source: 'react-profiler' })
  action.end('committed')
  await provider.forceFlush()
  await provider.shutdown()
  if (!traceId) throw new Error('the performance probe recorded no span')
  return traceId
}

/** Writes the app's checks file, which the observer loads as it appears, and imports one more test as the UI does. */
function startChecks() {
  checksStarted ??= (async () => {
    await writeFile(join(data, 'observe.checks.mjs'), `export default ${JSON.stringify(fileChecks, null, 2)}\n`)
    await api('/api/checks/manage', { action: 'import', checks: importedCheck })
  })()
  return checksStarted
}

/** Schedules the deployed test as Import tests does; the runner starts its first run 3 s later. */
function startPlaywright() {
  playwrightStarted ??= api('/api/checks/manage', { action: 'add_playwright', spec: playwrightSpec })
  return playwrightStarted
}

/**
 * A small shop for the checks: it answers as an app would and reports a server span per request, in the trace of the
 * request's `traceparent`, as an app with next-observe does, so a check's trace link opens what the app did.
 */
async function startShop() {
  const routes = {
    'GET /': [200, '<h1>Porto Shop</h1>', 25], 'GET /api/products': [200, '[{"id":1,"name":"Azulejo tile"}]', 60],
    'GET /api/orders': [401, '{"error":"sign in first"}', 5], 'POST /api/checkout': [400, '{"error":"quantity must be 1 to 10"}', 12],
    'GET /api/inventory': [503, '{"error":"Inventory service timeout: upstream not responding"}', 18],
  }
  const attr = (key, value) => ({ key, value: typeof value === 'number' ? { intValue: value } : { stringValue: value } })
  const server = createHttpServer((req, res) => {
    const route = `${req.method} ${req.url}`
    const [status, body, ms] = routes[route] ?? [404, 'not found', 2]
    const start = Date.now()
    req.resume()
    setTimeout(() => {
      res.writeHead(status, { 'content-type': body.startsWith('<') ? 'text/html' : 'application/json' }).end(body)
      const [, traceId, parentSpanId] = /^00-([0-9a-f]{32})-([0-9a-f]{16})-/.exec(req.headers.traceparent ?? '') ?? []
      if (!traceId) return
      const failed = status >= 500
      const message = failed ? JSON.parse(body).error : undefined
      const span = {
        traceId, spanId: randomBytes(8).toString('hex'), parentSpanId, name: route, kind: 2,
        startTimeUnixNano: `${start}000000`, endTimeUnixNano: `${Date.now()}000000`,
        attributes: [attr('http.route', req.url), attr('http.request.method', req.method), attr('http.response.status_code', status)],
        status: failed ? { code: 2, message } : { code: 0 },
        events: failed ? [{ name: 'exception', timeUnixNano: `${Date.now()}000000`, attributes: [attr('exception.message', message)] }] : [],
      }
      void fetch(`${base}/v1/traces`, { method: 'POST', headers: { 'content-type': 'application/json', ...(ingestKey ? { 'x-api-key': ingestKey } : {}) }, body: JSON.stringify({
        resourceSpans: [{ resource: { attributes: [attr('service.name', 'shop'), attr('service.version', 'v2')] }, scopeSpans: [{ scope: { name: 'shop' }, spans: [span] }] }],
      }) }).catch(() => { /* the observer is stopping */ })
    }, ms)
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  return { server, url: `http://127.0.0.1:${server.address().port}` }
}

/** GET, or POST a JSON body from the observer's own origin as its UI does. */
async function api(path, body) {
  const res = await fetch(base + path, body === undefined ? { headers: { cookie } } : {
    method: 'POST', headers: { cookie, origin: base, 'content-type': 'application/json' }, body: JSON.stringify(body),
  })
  if (!res.ok) throw new Error(`${body === undefined ? 'GET' : 'POST'} ${path}: ${res.status} ${await res.text()}`)
  return res.json()
}

/**
 * Sends the stand's workflow 12 orders (4 fail), each carrying a trace id of this run's demo, connects n8n and the
 * broker to the observer as the Settings forms do and waits for the import. Sets the page of the last failed run and
 * that order's ids, which a device message carries later. A stand takes one screenshots run: its runs point at this
 * demo's traces.
 */
async function connectStand(slow, ids) {
  const n8n = path => fetch(`${stand.url}/api/v1${path}`, { headers: { 'X-N8N-API-KEY': stand.key } }).then(res => res.json())
  if ((await n8n(`/executions?workflowId=${stand.workflowId}&limit=1`)).data.length) {
    throw new Error('the n8n stand already has runs: npm run flows-stand -- down, then up')
  }
  const traces = (await api('/api/traces?limit=40')).map(t => t.traceId)
  const failing = slow.filter(t => t.errorCount > 0).map(t => t.traceId)
  for (let i = 0; i < 12; i++) {
    const fail = i % 3 === 2
    const order = { event_id: `order-${1001 + i}`, trace_id: fail ? failing[i % failing.length] ?? traces[i] : traces[i] }
    if (fail) ids.order = order // the newest failed order: Open run looks at the 10 runs nearest the message
    await fetch(stand.webhook, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...order, fail, items: 1 + i % 3 }) })
  }
  await new Promise(resolve => setTimeout(resolve, 2000)) // the runs finish in n8n
  const target = { url: stand.url, key: stand.key }
  const { workflows } = await api('/api/settings/n8n/test', target)
  await api('/api/settings/n8n', { ...target, project: 'shop', historyDays: 7, workflowIds: workflows.map(w => w.id) })

  // A scanner's last message, kept by the broker; a freezer that never reports. Both miss their heartbeat after a minute.
  publish('devices/scanner-2/events', { event_id: 'scan-0907' }, true)
  const broker = { url: stand.mqtt.url, username: stand.mqtt.username, password: stand.mqtt.password,
    topics: ['devices/+/events', 'devices/freezer-2/heartbeat'], heartbeats: { 'devices/+/events': 60, 'devices/freezer-2/heartbeat': 60 } }
  await api('/api/settings/mqtt/test', broker)
  await api('/api/settings/mqtt', { ...broker, project: 'shop' })

  const until = Date.now() + 90_000
  while (Date.now() < until) {
    const [run] = (await api('/api/flows/runs?status=failed')).runs
    if (run && (await api('/api/flows/report')).total.runs >= 12) { ids.run = `/flows/${run.sourceId}/runs/${run.id}`; return }
    await new Promise(resolve => setTimeout(resolve, 1000))
  }
  throw new Error('the observer did not import the stand\'s runs within 90 s')
}

/**
 * Adds five rules as the Alerts page does, then real events: two from the app (one no rule matches), a test
 * notification and one more failed order in n8n, which reaches the rule after the observer's next import.
 */
function startAlerts(ids) {
  alertsStarted ??= (async () => {
    const [source] = await api('/api/flows/sources')
    const [broker] = await api('/api/settings/mqtt')
    const rules = [
      { name: 'Checks keep failing', cooldownMinutes: 30, condition: { kind: 'incident', event: 'check_failed' } },
      { name: 'Shop reports', cooldownMinutes: 0, condition: { kind: 'external', app: 'shop' } },
      { name: 'Purchases dropped', cooldownMinutes: 60, condition: { kind: 'goal', goalId: ids.goal, window: '24h', metric: 'converted', below: 10, minVisits: 20 } },
      { name: 'Order intake failed', cooldownMinutes: 0, condition: { kind: 'flow', sourceId: source.id, workflowId: stand.workflowId } },
      { name: 'Scanners went quiet', cooldownMinutes: 0, condition: { kind: 'heartbeat', connectionId: broker.id, filter: 'devices/+/events' } },
    ]
    for (const rule of rules) await api('/api/alerts/rules', { action: 'create', rule: { ...rule, enabled: true } })
    const event = async body => {
      const res = await fetch(`${base}/api/alerts/events`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': ingestKey }, body: JSON.stringify(body) })
      if (!res.ok) throw new Error(`POST /api/alerts/events: ${res.status} ${await res.text()}`)
    }
    await event({ app: 'warehouse', id: 'restock-77', title: 'Restock delayed', body: 'Supplier did not confirm the azulejo tiles.' })
    await event({ app: 'shop', id: 'refund-4411', title: 'Refund failed', body: 'The payment provider refused the refund of order 1012.', traceId: ids.order.trace_id })
    await api('/api/alerts/test', {})
    await fetch(stand.webhook, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ event_id: 'order-1013', trace_id: ids.order.trace_id, fail: true, items: 1 }) })
  })()
  return alertsStarted
}

/** Publishes as a device would, through the broker's listener inside its container that needs no password. */
function publish(topic, payload, retain = false) {
  execFileSync('docker', ['exec', stand.mqtt.container, 'mosquitto_pub', '-p', '1884', '-t', topic, '-m', JSON.stringify(payload), ...(retain ? ['-r'] : [])])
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
