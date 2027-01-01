import { describe, expect, it } from 'vitest'
import { OwnerAuthStore } from '../src/auth/owner-store.js'
import { MemoryStorage } from '../src/collector/memory-storage.js'
import { startCollector } from '../src/collector/server.js'
import { IngestKeys } from '../src/settings/ingest-keys.js'
import { MemoryRecordStore } from './contract/memory-record-store.js'

describe('IngestKeys', () => {
  it('returns a new key once, keeps only its hash, lists and revokes it', async () => {
    const store = MemoryRecordStore.open()
    const keys = new IngestKeys(store, () => 1_000)
    expect(await keys.required()).toBe(false)
    const token = (await keys.change({ action: 'create', label: ' Shop on Vercel ' }))!
    expect(token).toMatch(/^obs_ingest_[A-Za-z0-9_-]{43}$/)
    const listed = await keys.list()
    expect(listed).toEqual([{ id: expect.any(String), label: 'Shop on Vercel', createdAt: 1_000 }])
    const stored = await (await store.collection<Record<string, unknown>>('ingest_keys', { key: ['id'], fields: { id: 'text', tokenHash: 'text' } })).find()
    expect(JSON.stringify(stored)).not.toContain(token)
    expect(await keys.required()).toBe(true)
    expect(await keys.accepts(token)).toBe(true)
    expect(await keys.accepts(token + 'x')).toBe(false)
    expect(await keys.accepts(undefined)).toBe(false)

    expect(await keys.change({ action: 'revoke', id: listed[0]!.id })).toBeUndefined()
    expect(await keys.list()).toEqual([])
    expect(await keys.accepts(token)).toBe(false)
    expect(await keys.required()).toBe(false)
    await expect(keys.change({ action: 'revoke', id: listed[0]!.id })).rejects.toMatchObject({ status: 404 })
  })

  it('refuses a bad label and a 21st key', async () => {
    const keys = new IngestKeys(MemoryRecordStore.open())
    await expect(keys.change({ action: 'create', label: '  ' })).rejects.toMatchObject({ status: 400 })
    await expect(keys.change({ action: 'create', label: 'x'.repeat(81) })).rejects.toMatchObject({ status: 400 })
    for (let i = 0; i < 20; i++) await keys.change({ action: 'create', label: `key ${i}` })
    await expect(keys.change({ action: 'create', label: 'one more' })).rejects.toMatchObject({ status: 409 })
    expect(await keys.list()).toHaveLength(20)
  })

  it('another instance on the same database sees a change within 30 s, not before', async () => {
    let now = 0
    const store = MemoryRecordStore.open()
    const other = new IngestKeys(store, () => now)
    expect(await other.required()).toBe(false)
    const token = (await new IngestKeys(store).change({ action: 'create', label: 'app' }))!
    now = 29_999
    expect(await other.accepts(token)).toBe(false)
    now = 30_000
    expect(await other.accepts(token)).toBe(true)
  })
})

const NOW = Date.now()
const trace = JSON.stringify({ resourceSpans: [{
  resource: { attributes: [{ key: 'service.name', value: { stringValue: 'shop' } }] },
  scopeSpans: [{ spans: [{
    traceId: '1'.padStart(32, '0'), spanId: '1'.padStart(16, '0'), name: 'GET /', kind: 2,
    startTimeUnixNano: String(BigInt(NOW) * 1_000_000n), endTimeUnixNano: String(BigInt(NOW + 20) * 1_000_000n),
  }] }],
}] })

async function observer(apiKey?: string) {
  const ownerAuth = new OwnerAuthStore(':memory:')
  const collector = await startCollector({ port: 0, ownerAuth, apiKey, ingestKeys: new IngestKeys(MemoryRecordStore.open()), storage: new MemoryStorage(), uiDir: false })
  const base = collector.url
  const ingest = async (key?: string) => (await fetch(base + '/v1/traces', {
    method: 'POST', headers: { 'content-type': 'application/json', ...(key === undefined ? {} : { 'x-api-key': key }) }, body: trace,
  })).status
  const signedOut = (await fetch(base + '/api/settings/ingest-keys', { headers: { origin: base } })).status
  const signup = await fetch(base + '/api/auth/setup', {
    method: 'POST', headers: { origin: base, 'content-type': 'application/json' },
    body: JSON.stringify({ code: ownerAuth.setupCode, email: 'owner@example.test', password: 'Local password 42' }),
  })
  const cookie = signup.headers.get('set-cookie')!.split(';')[0]!
  const keys = async (body?: unknown) => (await fetch(base + '/api/settings/ingest-keys', body === undefined
    ? { headers: { origin: base, cookie } }
    : { method: 'POST', headers: { origin: base, cookie, 'content-type': 'application/json' }, body: JSON.stringify(body) })).json()
  const connect = async () => (await (await fetch(base + '/api/settings/connect', { headers: { origin: base, cookie } })).json()).ingestKey
  return { collector, ingest, signedOut, keys, connect }
}

describe('ingest with keys created in Settings', () => {
  it('needs a key once one is created, takes it until it is revoked, and the routes are the owner\'s', async () => {
    const { collector, ingest, signedOut, keys, connect } = await observer()
    try {
      expect(signedOut).toBe(401)
      expect(await ingest()).toBe(200)
      expect(await connect()).toBe(false)
      const created = await keys({ action: 'create', label: 'shop' })
      expect(created.keys).toHaveLength(1)
      expect(await keys()).toEqual({ keys: created.keys })
      expect(await connect()).toBe(true)
      expect(await ingest(created.token)).toBe(200)
      expect(await ingest()).toBe(401)
      expect(await ingest('a wrong key')).toBe(401)
      const second = await keys({ action: 'create', label: 'shop preview' })
      await keys({ action: 'revoke', id: created.keys[0].id })
      expect(await ingest(created.token)).toBe(401)
      expect(await ingest(second.token)).toBe(200)
      // The last key revoked: nothing to check against, ingest is open again, as before any key.
      await keys({ action: 'revoke', id: second.keys.find((key: { label: string }) => key.label === 'shop preview').id })
      expect(await connect()).toBe(false)
      expect(await ingest()).toBe(200)
    } finally {
      await collector.close()
    }
  })

  it('still takes OBSERVE_API_KEY next to created keys', async () => {
    const { collector, ingest, keys } = await observer('the env key')
    try {
      expect(await ingest()).toBe(401)
      const { token } = await keys({ action: 'create', label: 'shop' })
      expect(await ingest('the env key')).toBe(200)
      expect(await ingest(token)).toBe(200)
      expect(await ingest('a wrong key')).toBe(401)
    } finally {
      await collector.close()
    }
  })
})
