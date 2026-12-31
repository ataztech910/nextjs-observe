// A local n8n for the docs' Flows screenshots: `npm run flows-stand -- up` starts n8n in Docker on a free loopback
// port, creates its owner, an API key and the workflow "Order intake"; `npm run screenshots` then sends orders to it and
// connects it to the observer. `npm run flows-stand -- down` removes the container and the saved credentials.
// The credentials stay in <OS temp>/observer-flows-stand/ (mode 600) and are never printed.
import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const container = 'nobs-test-n8n'
const standDir = join(tmpdir(), 'observer-flows-stand') // screenshots.mjs reads it from here
const image = 'n8nio/n8n:2.16.1'
const docker = (...args) => execFileSync('docker', args, { encoding: 'utf8' }).trim()

const command = process.argv[2]
if (command === 'up') await up()
else if (command === 'down') down()
else throw new Error('usage: npm run flows-stand -- up | down')

async function up() {
  if (docker('ps', '-a', '--filter', `name=^${container}$`, '--format', '{{.Names}}')) {
    throw new Error(`${container} already exists: run npm run flows-stand -- down first`)
  }
  const port = await new Promise((resolve, reject) => {
    const probe = createServer().once('error', reject).listen(0, '127.0.0.1', () => {
      const { port } = probe.address()
      probe.close(() => resolve(port))
    })
  })
  docker('run', '-d', '--name', container, '-p', `127.0.0.1:${port}:5678`,
    '-e', 'N8N_DIAGNOSTICS_ENABLED=false', '-e', 'N8N_PERSONALIZATION_ENABLED=false',
    '-e', 'N8N_VERSION_NOTIFICATIONS_ENABLED=false', '-e', 'N8N_SECURE_COOKIE=false', image)
  const url = `http://127.0.0.1:${port}`
  await waitFor(url)

  const owner = { email: 'owner@example.com', firstName: 'Docs', lastName: 'Owner', password: `${randomBytes(18).toString('base64url')}Aa1` }
  await rest(url, '/rest/owner/setup', owner)
  const login = await rest(url, '/rest/login', { emailOrLdapLoginId: owner.email, password: owner.password })
  const cookie = login.headers.get('set-cookie')?.split(';')[0]
  const scopes = (await (await fetch(`${url}/rest/api-keys/scopes`, { headers: { cookie } })).json()).data
    .filter(scope => /^(workflow|execution):/.test(scope))
  const key = (await (await rest(url, '/rest/api-keys', { label: 'docs screenshots', scopes, expiresAt: null }, cookie)).json()).data.rawApiKey

  const n8n = async (path, body) => {
    const res = await fetch(`${url}/api/v1${path}`, { method: 'POST', headers: { 'X-N8N-API-KEY': key, 'content-type': 'application/json' }, body: JSON.stringify(body ?? {}) })
    if (!res.ok) throw new Error(`n8n POST ${path}: ${res.status}`)
    return res.json()
  }
  // The order's event_id and trace_id go into the run's custom data: that is how a run links to its trace.
  const workflow = await n8n('/workflows', {
    name: 'Order intake',
    settings: { executionOrder: 'v1', saveDataSuccessExecution: 'all', saveDataErrorExecution: 'all' },
    nodes: [
      { id: 'a', name: 'Order received', type: 'n8n-nodes-base.webhook', typeVersion: 2, position: [0, 0], webhookId: 'order-intake', parameters: { httpMethod: 'POST', path: 'order-intake', responseMode: 'onReceived' } },
      { id: 'b', name: 'Remember event', type: 'n8n-nodes-base.executionData', typeVersion: 1, position: [220, 0], parameters: { dataToSave: { values: [{ key: 'event_id', value: '={{ $json.body.event_id }}' }, { key: 'trace_id', value: '={{ $json.body.trace_id }}' }] } } },
      { id: 'c', name: 'Reserve stock', type: 'n8n-nodes-base.code', typeVersion: 2, position: [440, 0], parameters: { jsCode: "const order = $input.first().json.body\nif (order.fail) throw new Error('Inventory service timeout: upstream not responding')\nreturn [{ json: { reserved: order.items ?? 1 } }]" } },
    ],
    connections: {
      'Order received': { main: [[{ node: 'Remember event', type: 'main', index: 0 }]] },
      'Remember event': { main: [[{ node: 'Reserve stock', type: 'main', index: 0 }]] },
    },
  })
  await n8n(`/workflows/${workflow.id}/activate`)

  rmSync(standDir, { recursive: true, force: true })
  mkdirSync(standDir, { mode: 0o700 })
  writeFileSync(join(standDir, 'stand.json'), JSON.stringify({ url, workflowId: workflow.id, webhook: `${url}/webhook/order-intake`, owner }), { mode: 0o600 })
  writeFileSync(join(standDir, 'api-key'), key, { mode: 0o600 })
  console.log(`n8n is up at ${url} with the workflow "Order intake"; now run npm run screenshots`)
}

function down() {
  if (docker('ps', '-a', '--filter', `name=^${container}$`, '--format', '{{.Names}}')) docker('rm', '-f', container)
  rmSync(standDir, { recursive: true, force: true })
  console.log(`removed ${container} and ${standDir}`)
}

async function rest(url, path, body, cookie) {
  const res = await fetch(url + path, { method: 'POST', headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) })
  if (!res.ok) throw new Error(`n8n POST ${path}: ${res.status}`)
  return res
}

async function waitFor(url) {
  const until = Date.now() + 90_000
  while (Date.now() < until) {
    // /healthz answers while n8n still replies "n8n is starting up"; readiness waits for it.
    try { if ((await fetch(`${url}/healthz/readiness`)).ok) return } catch { /* not listening yet */ }
    await new Promise(resolve => setTimeout(resolve, 500))
  }
  throw new Error(`n8n did not start within 90 s: see docker logs ${container}`)
}
