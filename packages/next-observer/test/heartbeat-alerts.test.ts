import { randomUUID } from 'node:crypto'
import { createServer, type AddressInfo, type Server } from 'node:net'
import { DatabaseSync } from 'node:sqlite'
import { Aedes } from 'aedes'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { TelegramAlerts } from '../src/alerts/telegram.js'
import { OwnerAuthStore } from '../src/auth/owner-store.js'
import { MemoryStorage } from '../src/collector/memory-storage.js'
import { startCollector } from '../src/collector/server.js'
import { MqttSettings } from '../src/settings/mqtt.js'
import { MemoryRecordStore } from './contract/memory-record-store.js'

const botToken = ['123456', 'test-token-for-alerts-only'].join(':')
const origin = 'https://observer.example'
const connectionId = randomUUID()
const miss = (topic: string, liveAt: number | null = null) => ({ connectionId, project: 'shop', topic, liveAt, expectedSeconds: 60 as const })

let broker: Aedes
let server: Server
let url = ''

beforeAll(async () => {
  broker = await Aedes.createBroker()
  server = createServer(broker.handle)
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  url = `mqtt://127.0.0.1:${(server.address() as AddressInfo).port}`
})
afterAll(async () => {
  await new Promise<void>(resolve => broker.close(() => resolve()))
  await new Promise(resolve => server.close(resolve))
})

const publish = (topic: string) =>
  new Promise<void>((resolve, reject) => broker.publish({ cmd: 'publish', topic, payload: Buffer.from('{}'), qos: 0, retain: false, dup: false }, error => error ? reject(error) : resolve()))

async function alerting(db = new DatabaseSync(':memory:'), transport = vi.fn<typeof fetch>(async () => Response.json({ ok: true, result: { message_id: 7 } }))) {
  const records = MemoryRecordStore.open()
  const alerts = new TelegramAlerts(db, records, transport)
  await alerts.save({ enabled: true, chatId: '-100123', botToken }, false)
  const rule = (condition: { connectionId: string; filter?: string }, cooldownMinutes = 0) =>
    alerts.changeRules({ action: 'create', rule: { name: 'Devices', enabled: true, cooldownMinutes, condition: { kind: 'heartbeat', ...condition } } }, () => {})
  const settled = () => vi.waitFor(() => expect(alerts.history().every(delivery => delivery.status !== 'sending')).toBe(true))
  return { db, records, alerts, transport, rule, settled }
}

it('sends one message per silence and a new one after the device spoke and fell silent again', async () => {
  const { db, records, alerts, transport, rule, settled } = await alerting()
  await rule({ connectionId })
  await Promise.all([alerts.heartbeatMisses([miss('devices/a/beat')], origin), alerts.heartbeatMisses([miss('devices/a/beat')], origin)])
  await settled()
  expect(transport).toHaveBeenCalledTimes(1)
  const text = JSON.parse(String(transport.mock.calls[0][1]?.body)).text as string
  expect(text).toBe('Heartbeat missed · devices/a/beat\nshop · expected every 1 min · no live message since Observer subscribed\n'
    + 'https://observer.example/settings?section=integrations')
  expect(alerts.history()).toMatchObject([{ source: 'heartbeat', status: 'sent', rule: 'Devices' }])

  const restarted = new TelegramAlerts(db, records, transport)
  await restarted.heartbeatMisses([miss('devices/a/beat')], origin)
  expect(transport).toHaveBeenCalledTimes(1)
  await restarted.heartbeatMisses([miss('devices/a/beat', Date.UTC(2026, 11, 25, 9, 30))], origin)
  await vi.waitFor(() => expect(restarted.history()[0].status).toBe('sent'))
  expect(JSON.parse(String(transport.mock.calls[1][1]?.body)).text).toContain('last live message 2026-12-25 09:30 UTC')
  await alerts.close(); await restarted.close(); db.close()
})

it('alerts only for the connection and topic filter of the rule, with the rule cooldown', async () => {
  const { db, alerts, transport, rule, settled } = await alerting()
  await rule({ connectionId, filter: 'devices/+/beat' }, 10)
  await alerts.heartbeatMisses([miss('sensors/a/beat'), { ...miss('devices/a/beat'), connectionId: randomUUID() }], origin)
  expect(alerts.history()).toEqual([])
  await alerts.heartbeatMisses([miss('devices/a/beat'), miss('devices/b/beat')], origin)
  await settled()
  expect(transport).toHaveBeenCalledTimes(1)
  expect(alerts.history().map(({ title, status, detail }) => ({ title, status, detail }))).toEqual([
    { title: 'Heartbeat missed · devices/b/beat', status: 'skipped', detail: 'Alert rule is in cooldown.' },
    { title: 'Heartbeat missed · devices/a/beat', status: 'sent', detail: null },
  ])
  await alerts.close(); db.close()
})

it('leaves misses beyond the in-flight limit for the next check instead of failing them', async () => {
  const finish: (() => void)[] = []
  const transport = vi.fn<typeof fetch>(() => new Promise(resolve => finish.push(() => resolve(Response.json({ ok: true, result: { message_id: 7 } })))))
  const { db, alerts, rule, settled } = await alerting(undefined, transport)
  await rule({ connectionId })
  const misses = Array.from({ length: 6 }, (_, index) => miss(`devices/${index}/beat`))
  await alerts.heartbeatMisses(misses, origin)
  expect(alerts.history().map(delivery => delivery.status)).toEqual(['sending', 'sending', 'sending', 'sending'])
  for (const done of finish.splice(0)) done()
  await settled()
  await alerts.heartbeatMisses(misses, origin)
  for (const done of finish.splice(0)) done()
  await settled()
  expect(alerts.history().map(delivery => delivery.status)).toEqual(Array(6).fill('sent'))
  await alerts.close(); db.close()
})

it('finds a silent device on the broker once, also after Observer restarts', async () => {
  const db = new DatabaseSync(':memory:')
  const clock = { now: 1_000_000 }
  const records = MemoryRecordStore.open()
  let settings = new MqttSettings(records, () => clock.now)
  let stop = settings.startSync()
  const saved = await settings.save({ project: 'shop', url, topics: ['devices/+/beat', 'gate/main'], heartbeats: { 'devices/+/beat': 60, 'gate/main': 300 } })
  const connected = () => vi.waitFor(async () => expect((await settings.list())[0].state?.state).toBe('connected'))
  await connected()
  await publish('devices/a/beat')
  await vi.waitFor(async () => expect((await settings.list())[0].messages).toHaveLength(1))
  clock.now += 61_000
  expect(await settings.missed()).toEqual([{ connectionId: saved.id, project: 'shop', topic: 'devices/a/beat', liveAt: 1_000_000, expectedSeconds: 60 }])
  clock.now += 240_000
  expect((await settings.missed()).map(item => [item.topic, item.liveAt])).toEqual([['devices/a/beat', 1_000_000], ['gate/main', null]])

  const { alerts, transport, rule, settled } = await alerting(db)
  await rule({ connectionId: saved.id })
  await alerts.heartbeatMisses(await settings.missed(), origin)
  await settled()
  expect(transport).toHaveBeenCalledTimes(2)

  await stop()
  settings = new MqttSettings(records, () => clock.now)
  stop = settings.startSync()
  await connected()
  clock.now += 301_000
  await alerts.heartbeatMisses(await settings.missed(), origin)
  expect(transport).toHaveBeenCalledTimes(2)
  await stop(); await alerts.close(); db.close()
})

it('accepts a heartbeat rule only for a saved connection and a filter with a heartbeat', async () => {
  const ownerAuth = new OwnerAuthStore(':memory:')
  const records = MemoryRecordStore.open()
  const mqtt = new MqttSettings(records)
  const collector = await startCollector({ port: 0, ownerAuth, mqtt, alerts: ownerAuth.telegramAlerts(records), storage: new MemoryStorage(), uiDir: false })
  try {
    const base = collector.url
    const json = { origin: base, 'content-type': 'application/json' }
    const signup = await fetch(base + '/api/auth/setup', {
      method: 'POST', headers: json, body: JSON.stringify({ code: ownerAuth.setupCode, email: 'owner@example.test', password: 'Local password 42' }),
    })
    const headers = { ...json, cookie: signup.headers.get('set-cookie')!.split(';')[0] }
    const post = (path: string, body: object) => fetch(base + path, { method: 'POST', headers, body: JSON.stringify(body) })
    const saved = await (await post('/api/settings/mqtt', { project: 'shop', url, topics: ['devices/+/beat', 'logs/#'], heartbeats: { 'devices/+/beat': 60 } })).json() as { id: string }
    const create = (condition: object) => post('/api/alerts/rules', { action: 'create', rule: { name: 'Devices', enabled: true, cooldownMinutes: 0, condition: { kind: 'heartbeat', ...condition } } })
    for (const condition of [{ connectionId: randomUUID() }, { connectionId: saved.id, filter: 'logs/#' }, { connectionId: saved.id, filter: 'toString' }]) {
      const refused = await create(condition)
      expect(refused.status).toBe(400)
      expect(await refused.json()).toMatchObject({ error: 'Choose a connected MQTT broker and a topic filter with a heartbeat.' })
    }
    expect((await create({ connectionId: saved.id, filter: 'devices/+/beat' })).status).toBe(200)
    expect((await create({ connectionId: saved.id })).status).toBe(200)
  } finally {
    await collector.close(); ownerAuth.close()
  }
})
