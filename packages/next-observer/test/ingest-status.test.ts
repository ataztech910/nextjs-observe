import { describe, expect, it } from 'vitest'
import { OwnerAuthStore } from '../src/auth/owner-store.js'
import { MemoryStorage } from '../src/collector/memory-storage.js'
import { startCollector } from '../src/collector/server.js'
import { IngestRejections } from '../src/settings/ingest-status.js'
import { MemoryRecordStore } from './contract/memory-record-store.js'

describe('IngestRejections', () => {
  it('keeps the last refused request and writes one reason at most once a minute per instance', async () => {
    let now = 1_000_000
    const store = MemoryRecordStore.open()
    const rejections = new IngestRejections(store, () => now)
    expect(await rejections.last()).toBeNull()

    await rejections.record('wrong')
    expect(await rejections.last()).toEqual({ at: 1_000_000, reason: 'wrong' })
    now += 30_000
    await rejections.record('wrong')
    expect(await rejections.last()).toEqual({ at: 1_000_000, reason: 'wrong' })
    // Another reason is news, and another instance on the same database reads what this one wrote.
    await rejections.record('missing')
    expect(await new IngestRejections(store).last()).toEqual({ at: 1_030_000, reason: 'missing' })
    now += 60_000
    await rejections.record('wrong')
    expect(await rejections.last()).toEqual({ at: 1_090_000, reason: 'wrong' })
  })
})

const NOW = Date.now()
const span = {
  traceId: '1'.padStart(32, '0'), spanId: '1'.padStart(16, '0'), name: 'GET /', kind: 2,
  startTimeUnixNano: String(BigInt(NOW) * 1_000_000n), endTimeUnixNano: String(BigInt(NOW + 20) * 1_000_000n),
}
const trace = JSON.stringify({ resourceSpans: [{
  resource: { attributes: [{ key: 'service.name', value: { stringValue: 'shop' } }] }, scopeSpans: [{ spans: [span] }],
}] })

async function connectView(apiKey?: string) {
  const ownerAuth = new OwnerAuthStore(':memory:')
  const collector = await startCollector({
    port: 0, ownerAuth, apiKey, ingestRejections: new IngestRejections(MemoryRecordStore.open()), storage: new MemoryStorage(), uiDir: false,
  })
  const base = collector.url
  const send = (key?: string) => fetch(base + '/v1/traces', {
    method: 'POST', headers: { 'content-type': 'application/json', ...(key === undefined ? {} : { 'x-api-key': key }) }, body: trace,
  })
  const signedOut = (await fetch(base + '/api/settings/connect', { headers: { origin: base } })).status
  const signup = await fetch(base + '/api/auth/setup', {
    method: 'POST', headers: { origin: base, 'content-type': 'application/json' },
    body: JSON.stringify({ code: ownerAuth.setupCode, email: 'owner@example.test', password: 'Local password 42' }),
  })
  const cookie = signup.headers.get('set-cookie')!.split(';')[0]
  const view = async () => (await fetch(base + '/api/settings/connect', { headers: { origin: base, cookie } })).json()
  return { collector, base, send, signedOut, view }
}

describe('GET /api/settings/connect', () => {
  it('names the address, the key state, the services and the last refused request, to the owner only', async () => {
    const { collector, base, send, signedOut, view } = await connectView('the ingest key')
    try {
      expect(signedOut).toBe(401)
      expect(await view()).toEqual({ endpoint: base, ingestKey: true, services: [], rejected: null })
      expect((await send('the ingest key')).status).toBe(200)
      expect((await send('a wrong key')).status).toBe(401)
      expect((await view()).rejected).toEqual({ at: expect.any(Number), reason: 'wrong' })
      expect((await send()).status).toBe(401)
      const shown = await view()
      expect(shown.rejected.reason).toBe('missing')
      expect(shown.services).toEqual([{ name: 'shop', lastSeenMs: expect.any(Number), spanCount: 1 }])
      expect(JSON.stringify(shown)).not.toContain('the ingest key')
    } finally {
      await collector.close()
    }
  })

  it('says when there is no ingest key', async () => {
    const { collector, send, view } = await connectView()
    try {
      expect((await send()).status).toBe(200)
      expect(await view()).toMatchObject({ ingestKey: false, rejected: null, services: [{ name: 'shop', spanCount: 1 }] })
    } finally {
      await collector.close()
    }
  })
})
