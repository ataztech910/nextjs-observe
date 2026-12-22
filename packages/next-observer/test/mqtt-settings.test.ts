import { createServer, type AddressInfo, type Server } from 'node:net'
import { DatabaseSync } from 'node:sqlite'
import { Aedes } from 'aedes'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { OwnerAuthStore } from '../src/auth/owner-store.js'
import { MemoryStorage } from '../src/collector/memory-storage.js'
import { startCollector } from '../src/collector/server.js'
import { MqttSettings } from '../src/settings/mqtt.js'

let broker: Aedes
let server: Server
let url: string
const seen: string[] = []

beforeAll(async () => {
  broker = await Aedes.createBroker({
    authenticate: (_client, username, password, done) => {
      if (username === 'lab' && password?.toString() === 'right password') return done(null, true)
      done(Object.assign(new Error('bad credentials'), { returnCode: 4 as const }), false)
    },
    authorizeSubscribe: (_client, subscription, done) => {
      seen.push(subscription.topic)
      done(null, subscription.topic.startsWith('private/') ? null : subscription)
    },
  })
  server = createServer(broker.handle)
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  url = `mqtt://127.0.0.1:${(server.address() as AddressInfo).port}`
})

afterAll(async () => {
  await new Promise<void>(resolve => broker.close(() => resolve()))
  await new Promise(resolve => server.close(resolve))
})

const target = () => ({ url, username: 'lab', password: 'right password', topics: ['devices/+/events', 'devices/#'] })

function settings() {
  return new MqttSettings(new DatabaseSync(':memory:'))
}

async function closedPort() {
  const probe = createServer()
  await new Promise<void>(resolve => probe.listen(0, '127.0.0.1', resolve))
  const { port } = probe.address() as AddressInfo
  await new Promise(resolve => probe.close(resolve))
  return port
}

describe('MQTT connection settings', () => {
  it('subscribes to every topic filter and reports success', async () => {
    seen.length = 0
    await expect(settings().test(target())).resolves.toMatchObject({ checkedAt: expect.any(Number) })
    expect(seen).toEqual(['devices/+/events', 'devices/#'])
  })

  it('names a wrong password in plain words', async () => {
    await expect(settings().test({ ...target(), password: 'wrong' })).rejects.toMatchObject({
      status: 422, message: 'The broker rejected the username or password.',
    })
  })

  it('names an unreachable broker', async () => {
    await expect(settings().test({ ...target(), url: `mqtt://127.0.0.1:${await closedPort()}` })).rejects.toMatchObject({
      status: 502, message: expect.stringContaining('could not connect'),
    })
  })

  it('fails when the broker refuses a topic filter', async () => {
    await expect(settings().test({ ...target(), topics: ['devices/#', 'private/secrets'] })).rejects.toMatchObject({
      status: 422, message: 'The broker refused the subscription to private/secrets.',
    })
  })

  it('rejects invalid broker URLs and topic filters before connecting', async () => {
    for (const bad of [
      { url: 'http://127.0.0.1:1883' }, { url: 'mqtt://lab:pw@127.0.0.1:1883' }, { url: 'mqtt://127.0.0.1:1883/path' },
      { topics: [] }, { topics: ['devices/#/events'] }, { topics: ['devices/a+'] },
    ]) await expect(settings().test({ ...target(), ...bad })).rejects.toMatchObject({ status: 400 })
  })

  it('saves after a successful test, never lists the password and keeps it when left empty', async () => {
    const store = settings()
    const saved = await store.save({ ...target(), project: 'shop' })
    expect(saved).toMatchObject({ project: 'shop', url, username: 'lab', topics: ['devices/+/events', 'devices/#'] })
    expect(JSON.stringify(store.list())).not.toContain('right password')
    expect(store.list()).toEqual([saved])

    const updated = await store.save({ id: saved.id, project: 'shop', url, username: 'lab', topics: ['devices/1/events'] })
    expect(updated).toMatchObject({ id: saved.id, topics: ['devices/1/events'] })
    await expect(store.save({ id: saved.id, project: 'shop', url, username: 'other', topics: ['devices/#'] })).rejects.toMatchObject({ status: 400 })
    await expect(store.save({ ...target(), project: 'shop', password: 'wrong' })).rejects.toMatchObject({ status: 422 })
    expect(store.list()).toEqual([updated])
    await expect(store.save({ ...target(), project: 'shop' })).rejects.toMatchObject({ status: 409 })
  })
})

it('serves the MQTT settings only to the signed-in owner', async () => {
  const ownerAuth = new OwnerAuthStore(':memory:')
  const collector = await startCollector({ port: 0, ownerAuth, storage: new MemoryStorage(), uiDir: false })
  try {
    const base = collector.url
    const json = { origin: base, 'content-type': 'application/json' }
    expect((await fetch(base + '/api/settings/mqtt', { headers: { origin: base } })).status).toBe(401)
    expect((await fetch(base + '/api/settings/mqtt/test', { method: 'POST', headers: json, body: JSON.stringify(target()) })).status).toBe(401)

    const signup = await fetch(base + '/api/auth/setup', {
      method: 'POST', headers: json,
      body: JSON.stringify({ code: ownerAuth.setupCode, email: 'owner@example.test', password: 'Local password 42' }),
    })
    expect(signup.status).toBe(200)
    const headers = { ...json, cookie: signup.headers.get('set-cookie')!.split(';')[0] }
    const post = (path: string, body: object) => fetch(base + path, { method: 'POST', headers, body: JSON.stringify(body) })

    expect((await post('/api/settings/mqtt/test', { ...target(), password: 'wrong' })).status).toBe(422)
    expect((await post('/api/settings/mqtt/test', target())).status).toBe(200)
    const saved = await post('/api/settings/mqtt', { ...target(), project: 'shop' })
    expect(saved.status).toBe(200)
    const listed = await fetch(base + '/api/settings/mqtt', { headers })
    expect(listed.headers.get('cache-control')).toBe('no-store')
    const text = await listed.text()
    expect(JSON.parse(text)).toEqual([await saved.json()])
    expect(text).not.toContain('right password')
  } finally {
    await collector.close()
  }
})
