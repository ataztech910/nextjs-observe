// Takes the docs' screenshots of the observer UI: starts the observer built in this repo with its demo data (the
// workshop "shop" scenario), opens each page in headless Chromium and writes static/img/docs/<name>.png.
// Run `npm run build` in packages/next-observer first, then `npm run screenshots` here.
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { createServer } from 'node:net'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const bin = fileURLToPath(new URL('../../packages/next-observer/dist/bin.js', import.meta.url))
const out = fileURLToPath(new URL('../static/img/docs/', import.meta.url))
if (!existsSync(bin)) throw new Error(`no observer build at ${bin}: run npm run build in packages/next-observer`)

const checkout = 'POST /api/checkout'
/** One entry per page: where it is, what shows it has loaded, and whether the regression banner stays in the shot. */
const shots = [
  { name: 'overview', path: () => '/', ready: 'text=Slowest', banner: true },
  { name: 'errors', path: () => '/errors', ready: 'text=occurrences' },
  { name: 'traces', path: () => '/traces', ready: 'role=columnheader[name="Trace"]' },
  { name: 'trace', path: trace => `/traces/${trace}`, ready: 'text=Where the time went' },
  { name: 'operation', path: () => `/operation?name=${encodeURIComponent(checkout)}&service=shop`, ready: 'text=Latency distribution' },
]

const port = await new Promise((resolve, reject) => {
  const probe = createServer().once('error', reject).listen(0, '127.0.0.1', () => {
    const { port } = probe.address()
    probe.close(() => resolve(port))
  })
})
const base = `http://127.0.0.1:${port}`
const observer = spawn(process.execPath, [bin, 'collector', '--demo', '--host', '127.0.0.1', '--port', String(port)], {
  env: { ...process.env, OBSERVE_AI: 'mock', BROWSER: 'none' }, stdio: ['ignore', 'ignore', 'inherit'],
})
const stop = () => { if (observer.exitCode === null) observer.kill('SIGTERM') }
process.once('SIGINT', () => { stop(); process.exit(130) })

let browser
try {
  await waitForHealth()
  // A slow checkout of v2 that also failed to send its receipt: the critical path and an error in one trace.
  const slow = await (await fetch(`${base}/api/traces?operation=${encodeURIComponent(checkout)}&minDurationMs=2000&limit=20`)).json()
  const trace = (slow.find(t => t.errorCount > 0) ?? slow[0])?.traceId
  if (!trace) throw new Error('the demo data has no slow checkout trace')

  browser = await chromium.launch()
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark' })
  for (const shot of shots) {
    await page.goto(base + shot.path(trace))
    await page.locator(shot.ready).first().waitFor({ timeout: 15_000 })
    const banner = page.getByRole('heading', { name: /looks like a regression/ })
    if (shot.banner) await banner.waitFor({ timeout: 15_000 })
    else if (await banner.isVisible()) await page.getByRole('button', { name: 'Dismiss' }).last().click()
    await page.waitForTimeout(800) // charts animate in
    await page.screenshot({ path: `${out}${shot.name}.png` })
    console.log(`static/img/docs/${shot.name}.png`)
  }
} finally {
  await browser?.close()
  stop()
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
