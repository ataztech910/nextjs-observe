// One exploratory Simulator run. No performance acceptance or smoothness claim.
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { spawn, spawnSync } from 'node:child_process'
import { performance } from 'node:perf_hooks'
import { writeFile, mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { attachHermes } from './hermes-capture.mjs'
import { analyzeHermesTrace } from '../../../../../performance-observability/tools/hermes-result.mjs'
import { readFile } from 'node:fs/promises'

const here = dirname(fileURLToPath(import.meta.url))
const require = createRequire(new URL('../../../../../performance-observability/package.json', import.meta.url))
const WebSocketServer = require('ws').Server
const { makeJobs } = await import('../../../../../performance-observability/native/progress-model.js')
const device = '84FECE7E-DB76-474C-B6CF-E2229FD32F93'
const runId = `talkpilot-${Date.now()}`
const profileCapture = process.env.RN_PILOT_PROFILE === '1'
const appId = profileCapture ? 'dev.observability.talkpilot.debug' : 'dev.observability.talkpilot'
const out = join(here, '../artifacts/rn-pilot/runs', runId)
await mkdir(out, { recursive: true })
const files = []
let send, finished, capture
const done = new Promise((resolve, reject) => { finished = { resolve, reject } })
const server = createServer((req, res) => {
  const match = new RegExp(`^/download/${runId}/(\\d+)$`).exec(req.url ?? '')
  if (!match || +match[1] >= 4) { res.writeHead(404).end(); return }
  const id = +match[1], total = makeJobs(16)[id].total, body = Buffer.alloc(total, id + 1)
  const file = { id, total, written: 0, started: performance.now(), completed: false }; files.push(file)
  res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': total, 'cache-control': 'no-store' }); res.flushHeaders()
  const timer = setInterval(() => {
    // Longer functional window accommodates Simulator/XCTest automation; not a benchmark workload.
    const end = Math.min(file.written + Math.ceil(total / 512), total)
    res.write(body.subarray(file.written, end)); file.written = end
    if (end === total) { clearInterval(timer); file.completed = true; res.end() }
  }, 50)
  res.on('close', () => clearInterval(timer))
})
const wss = new WebSocketServer({ server, maxPayload: 8 * 1024 * 1024 })
wss.on('connection', (socket, req) => {
  if (req.url !== '/' + runId) return socket.close()
  send = msg => socket.send(JSON.stringify(msg))
  socket.on('message', async raw => {
    try {
    const msg = JSON.parse(raw.toString())
    if (msg.type === 'ping') send({ type: 'pong', phase: msg.phase, serverMs: performance.now() })
    else if (msg.type === 'start' && profileCapture) {
      capture = await attachHermes({ directory: out, runId, deviceName: 'PerformanceLab-iPhone' })
      await capture.start(); send({ type: 'profile_armed' })
    } else if (msg.type === 'acquisition_complete' && profileCapture) {
      const profile = await capture.stop(); await capture.close(); capture = null
      const trace = JSON.parse(await readFile(join(out, profile.traceFile), 'utf8'))
      const source = await readFile(join(out, `${runId}-metro.js`), 'utf8')
      const analysis = analyzeHermesTrace(trace, source)
      await writeFile(join(out, 'hermes-analysis.json'), JSON.stringify(analysis, null, 2))
      send({ type: 'profile_stopped' })
    }
    else if (msg.type === 'downloads_finished') send({ type: 'complete', count: msg.count, startedAtMs: files[0]?.started, completedAtMs: performance.now() })
    else if (msg.type === 'receipt') {
      await writeFile(join(out, 'receipt.json'), JSON.stringify({ scope: 'one exploratory run; source identity in original host metadata does not attest modified pilot bundle', receipt: msg.receipt, files }, null, 2))
      send({ type: 'stored' }); finished.resolve()
    } else if (msg.type === 'input_failure') {
      await writeFile(join(out, 'failure.json'), JSON.stringify({ runId, error: msg.error, input: msg.input, files }, null, 2))
      finished.reject(Error(msg.error))
    }
    } catch (error) { finished.reject(error) }
  })
})
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
let flow, deadline
try {
  const port = server.address().port
  const config = { nativeInput: true, scenario: 'event_pressure', sourceKind: 'xhr', profileCapture,
    runId, variant: 'rescan', downloadCount: 4, historySize: 8192, downloadOrigin: `http://127.0.0.1:${port}`, socketUrl: `ws://127.0.0.1:${port}/${runId}` }
  const launch = spawnSync('xcrun', ['simctl', 'launch', '--terminate-running-process', device, appId],
    { encoding: 'utf8', env: { ...process.env, SIMCTL_CHILD_PERFORMANCE_GATE_CONFIG: JSON.stringify(config) } })
  if (launch.status !== 0) throw Error(launch.stderr)
  const flowFile = join(out, 'flow.yaml')
  await writeFile(flowFile, (await readFile(join(here, 'flow.yaml'), 'utf8')).replace('dev.observability.talkpilot', appId))
  flow = spawn('/private/tmp/performance-maestro-tools/maestro/bin/maestro', ['test', '--udid', device, '--test-output-dir', out, flowFile],
    { env: { ...process.env, JAVA_HOME: '/private/tmp/performance-maestro-tools/jdk-21.0.13+9/Contents/Home', MAESTRO_CLI_NO_ANALYTICS: 'true' }, stdio: 'inherit' })
  const flowDone = new Promise((resolve, reject) => { flow.on('error', reject); flow.on('close', code => code === 0 ? resolve() : reject(Error(`Maestro exited ${code}`))) })
  await Promise.race([Promise.all([flowDone, done]), new Promise((_, reject) => { deadline = setTimeout(() => reject(Error('Pilot timeout')), 120000) })])
  console.log(JSON.stringify({ runId, output: out, files, scope: 'Simulator functional pilot; no frame or presentation measurement' }))
} finally {
  clearTimeout(deadline)
  if (flow && flow.exitCode === null) flow.kill('SIGTERM')
  if (capture) await capture.close().catch(() => {})
  for (const s of wss.clients) s.terminate()
  server.closeAllConnections(); await new Promise(resolve => wss.close(resolve)); await new Promise(resolve => server.close(resolve))
}
