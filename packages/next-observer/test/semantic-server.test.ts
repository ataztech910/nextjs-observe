import { afterEach, describe, expect, it } from 'vitest'
import { startCollector, type Collector } from '../src/collector/server.js'
import { SemanticStore } from '../src/collector/semantic.js'

let collector: Collector | undefined
let semantic: SemanticStore | undefined
afterEach(async () => {
  await collector?.close()
  semantic?.close()
  collector = undefined
  semantic = undefined
})

describe('semantic HTTP API', () => {
  it('uses the existing UI authorization and keeps local payloads off cross-origin requests', async () => {
    semantic = new SemanticStore(':memory:')
    collector = await startCollector({ port: 0, semantic, uiPassword: 'local-password', uiDir: false })
    const url = collector.url + '/api/semantic/sessions'
    const auth = { authorization: 'Basic ' + Buffer.from('local:local-password').toString('base64') }
    const body = JSON.stringify({
      schema: 'next-observer/semantic-checkpoint@1', app: 'demo', sessionId: 'original', id: 'initial',
      previousId: null, sequence: 1, timestamp: 0, reason: 'initial', state: { route: '/', components: [] },
    })
    expect((await fetch(url)).status).toBe(401)
    const headers = { ...auth, 'content-type': 'application/json' }
    expect((await fetch(url, { method: 'POST', headers: { ...headers, origin: 'https://other.invalid' }, body })).status).toBe(403)
    expect(await (await fetch(url, { headers: auth })).json()).toEqual([])
    expect((await fetch(url, { method: 'POST', headers: { ...headers, 'x-observe-browser-id': 'raw-id' }, body })).status).toBe(400)
    expect((await fetch(url, { method: 'POST', headers: { ...headers, 'x-observe-browser-id': 'a'.repeat(64) }, body })).status).toBe(201)
    const overview = await (await fetch(collector.url + '/api/overview?toMs=0', { headers: auth })).json()
    expect(overview.recordedVisits).toMatchObject({ sessions: 1, browsers: 1, sessionsWithoutBrowser: 0, previous: { sessions: 0 } })
    expect(overview.recordedApps).toEqual(['demo'])
    const filtered = await (await fetch(collector.url + '/api/overview?toMs=0&service=other', { headers: auth })).json()
    expect(filtered.recordedVisits.sessions).toBe(0)
    const exclusive = await (await fetch(collector.url + '/api/overview?toMs=0&endExclusive=true', { headers: auth })).json()
    expect(exclusive.recordedVisits.sessions).toBe(0)
    const checkpoint = await fetch(url + '/demo/original/latest', { headers: auth })
    expect(checkpoint.headers.get('cache-control')).toBe('no-store')
    expect(checkpoint.headers.has('access-control-allow-origin')).toBe(false)
    expect(await checkpoint.json()).toEqual(JSON.parse(body))
    expect((await fetch(url, { method: 'POST', headers, body: 'x'.repeat(65_537) })).status).toBe(413)
  })

  it('requires explicit enablement and a loopback listener', async () => {
    collector = await startCollector({ port: 0, uiDir: false })
    expect((await fetch(collector.url + '/api/semantic/sessions')).status).toBe(404)
    semantic = new SemanticStore(':memory:')
    await expect(startCollector({ port: 0, host: '0.0.0.0', semantic })).rejects.toThrow('loopback')
  })
})
