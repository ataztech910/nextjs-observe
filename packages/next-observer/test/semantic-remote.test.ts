import { request } from 'node:http'
import { afterEach, describe, expect, it } from 'vitest'
import { startCollector, type Collector } from '../src/collector/server.js'
import { SemanticStore } from '../src/collector/semantic.js'
import { OwnerAuthStore } from '../src/auth/owner-store.js'

const KEY = 'ingest-key'
const PASSWORD = 'ui-password'
const basic = 'Basic ' + Buffer.from('me:' + PASSWORD).toString('base64')

function point(sessionId: string, sequence = 1, reason = 'initial') {
  return JSON.stringify({
    schema: 'next-observer/semantic-checkpoint@1', app: 'shop', sessionId, id: `${sessionId}-${sequence}`,
    previousId: sequence > 1 ? `${sessionId}-${sequence - 1}` : null, sequence, timestamp: 100 + sequence, reason,
    state: { route: '/', components: [] },
  })
}

/** A request as it arrives at a server: addressed to its public name, not to localhost. */
function call(collector: Collector, method: string, path: string, headers: Record<string, string> = {}, body?: string): Promise<{ status: number; body: string }> {
  const { port } = new URL(collector.url)
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, method, path, headers: { host: 'observer.example:4318', ...(body ? { 'content-type': 'application/json' } : {}), ...headers } }, (res) => {
      let text = ''
      res.on('data', (chunk) => (text += chunk))
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body: text }))
    })
    req.on('error', reject)
    req.end(body)
  })
}
const send = async (...args: Parameters<typeof call>) => (await call(...args)).status

let collector: Collector | undefined
let semantic: SemanticStore | undefined
afterEach(async () => {
  await collector?.close()
  semantic?.close()
  collector = undefined
  semantic = undefined
})

describe('semantic sessions on a server', () => {
  it('starts off this machine only with both the ingest key and the UI password', async () => {
    semantic = new SemanticStore(':memory:')
    await expect(startCollector({ port: 0, host: '0.0.0.0', semantic, uiDir: false })).rejects.toThrow('needs both an ingest key')
    await expect(startCollector({ port: 0, host: '0.0.0.0', semantic, apiKey: KEY, uiDir: false })).rejects.toThrow('needs both an ingest key')
    await expect(startCollector({ port: 0, host: '0.0.0.0', semantic, uiPassword: PASSWORD, uiDir: false })).rejects.toThrow('needs both an ingest key')
    collector = await startCollector({ port: 0, host: '0.0.0.0', semantic, apiKey: KEY, uiPassword: PASSWORD, uiDir: false })
    expect(collector.url).toBeTruthy()
  })

  it("lets the app's server record and read back its sessions with the key — and nothing more", async () => {
    semantic = new SemanticStore(':memory:')
    collector = await startCollector({ port: 0, semantic, apiKey: KEY, uiPassword: PASSWORD, uiDir: false })
    // The key acts for one visitor: the session the app took from that visitor's cookie.
    const key = { 'x-api-key': KEY, 'x-observe-session': 'visit' }
    expect(await send(collector, 'POST', '/api/semantic/sessions', { 'x-api-key': KEY }, point('visit'))).toBe(401)
    expect(await send(collector, 'POST', '/api/semantic/sessions', key, point('visit'))).toBe(201)
    expect(await send(collector, 'GET', '/api/semantic/sessions/shop/visit/latest', key)).toBe(200)
    // Without the key the write is refused; a wrong key is no key.
    expect(await send(collector, 'POST', '/api/semantic/sessions', {}, point('anon'))).toBe(401)
    expect(await send(collector, 'POST', '/api/semantic/sessions', { 'x-api-key': 'guess', 'x-observe-session': 'anon' }, point('anon'))).toBe(401)
    // The key does not open the list of everyone's sessions, the index or the tasks: those are for the UI.
    expect(await send(collector, 'GET', '/api/semantic/sessions', key)).toBe(401)
    expect(await send(collector, 'GET', '/api/semantic/session-index', key)).toBe(401)
    expect(await send(collector, 'GET', '/api/semantic/tasks', key)).toBe(401)
  })

  it("holds the key to the visitor's own session: no reading, writing or feedback on another one", async () => {
    semantic = new SemanticStore(':memory:')
    collector = await startCollector({ port: 0, semantic, apiKey: KEY, uiPassword: PASSWORD, uiDir: false })
    const as = (session: string) => ({ 'x-api-key': KEY, 'x-observe-session': session })
    expect(await send(collector, 'POST', '/api/semantic/sessions', as('alice'), point('alice'))).toBe(201)
    expect(await send(collector, 'POST', '/api/semantic/sessions', as('alice'), point('alice', 2, 'feedback'))).toBe(201)
    // Bob, through the same app, cannot read Alice's session or write into it.
    expect(await send(collector, 'GET', '/api/semantic/sessions/shop/alice/latest', as('bob'))).toBe(403)
    expect(await send(collector, 'POST', '/api/semantic/sessions', as('bob'), point('alice', 3))).toBe(403)
    const feedback = { app: 'shop', sessionId: 'alice', checkpointId: 'alice-2', author: 'Alice', problem: 'The chart is empty', desired: 'Show the chart', clarify: false }
    expect(await send(collector, 'POST', '/api/semantic/feedback', as('bob'), JSON.stringify(feedback))).toBe(403)
    const created = await call(collector, 'POST', '/api/semantic/feedback', as('alice'), JSON.stringify(feedback))
    expect(created.status).toBe(201)
    const { id } = JSON.parse(created.body) as { id: string }
    // Approving Alice's feedback is hers (or a reviewer's, with the UI password) — not Bob's.
    expect(await send(collector, 'POST', `/api/semantic/feedback/${id}`, as('bob'), JSON.stringify({ action: 'approve' }))).toBe(403)
    expect(await send(collector, 'POST', `/api/semantic/feedback/${id}`, as('alice'), JSON.stringify({ action: 'approve' }))).toBe(200)
    expect(await send(collector, 'POST', `/api/semantic/feedback/${id}`, { authorization: basic }, JSON.stringify({ action: 'approve' }))).toBe(200)
  })

  it('lets the UI in with its password, and still refuses browser requests from another origin', async () => {
    semantic = new SemanticStore(':memory:')
    collector = await startCollector({ port: 0, semantic, apiKey: KEY, uiPassword: PASSWORD, uiDir: false })
    await send(collector, 'POST', '/api/semantic/sessions', { 'x-api-key': KEY, 'x-observe-session': 'visit' }, point('visit'))
    expect(await send(collector, 'GET', '/api/semantic/session-index', { authorization: basic })).toBe(200)
    expect(await send(collector, 'GET', '/api/semantic/session-index')).toBe(401)
    expect(await send(collector, 'GET', '/api/semantic/session-index', { authorization: basic, origin: 'https://evil.example' })).toBe(403)
  })

  it('keeps the local mode as it was: without key and password, only through the loopback host', async () => {
    semantic = new SemanticStore(':memory:')
    collector = await startCollector({ port: 0, semantic, uiDir: false })
    expect(await send(collector, 'GET', '/api/semantic/session-index')).toBe(403)
    expect(await send(collector, 'GET', '/api/semantic/session-index', { host: '127.0.0.1' })).toBe(200)
  })

  it('takes a local app\'s checkpoints once an owner exists, without a key — writes only, through the loopback host', async () => {
    const owners = new OwnerAuthStore(':memory:')
    try {
      await owners.setup(owners.setupCode!, 'owner@example.test', 'A local test password 7')
      const local = { host: '127.0.0.1' }
      for (const apiKey of [undefined, KEY]) {
        semantic = new SemanticStore(':memory:')
        collector = await startCollector({ port: 0, semantic, ownerAuth: owners, apiKey, uiDir: false })
        // With an ingest key the app's server must send it; without one, the loopback host is enough.
        expect(await send(collector, 'POST', '/api/semantic/sessions', local, point('visit'))).toBe(apiKey ? 401 : 201)
        expect(await send(collector, 'POST', '/api/semantic/sessions', {}, point('away'))).toBe(403)
        expect(await send(collector, 'POST', '/api/semantic/sessions', { ...local, origin: 'http://elsewhere.example' }, point('cross'))).toBe(apiKey ? 401 : 403)
        expect(await send(collector, 'GET', '/api/semantic/session-index', local)).toBe(401)
        await collector.close()
        semantic.close()
        collector = semantic = undefined
      }
    } finally { owners.close() }
  })
})
