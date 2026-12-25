import { randomUUID } from 'node:crypto'
import { createServer, type AddressInfo, type Server, type Socket } from 'node:net'
import { DatabaseSync } from 'node:sqlite'
import { Aedes } from 'aedes'
import { afterAll, afterEach, beforeAll, expect, it } from 'vitest'
import { MqttSettings } from '../src/settings/mqtt.js'
import { MqttSubscriber, type MqttTarget } from '../src/settings/mqtt-subscriber.js'
import type { MqttHeartbeats } from '../src/settings/mqtt-types.js'

let broker: Aedes
let server: Server
let port = 0
const sockets = new Set<Socket>()
const stops: (() => Promise<void>)[] = []
const minute = 60_000

beforeAll(async () => {
  broker = await Aedes.createBroker()
  server = createServer(broker.handle).on('connection', socket => { sockets.add(socket); socket.on('close', () => sockets.delete(socket)) })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  port = (server.address() as AddressInfo).port
})
afterEach(async () => { for (const stop of stops.splice(0)) await stop() })
afterAll(async () => {
  await new Promise<void>(resolve => broker.close(() => resolve()))
  await new Promise(resolve => server.close(resolve))
})

const publish = (topic: string, payload = '{}', retain = false) =>
  new Promise<void>((resolve, reject) => broker.publish({ cmd: 'publish', topic, payload: Buffer.from(payload), qos: 0, retain, dup: false }, error => error ? reject(error) : resolve()))
async function until<T>(read: () => T, ok: (value: T) => boolean): Promise<T> {
  const end = Date.now() + 3_000
  for (let value = read(); ; value = read()) {
    if (ok(value)) return value
    if (Date.now() > end) throw new Error('timed out: ' + JSON.stringify(value))
    await new Promise(resolve => setTimeout(resolve, 20))
  }
}
function setup(topics: string[], heartbeats: MqttHeartbeats, db = new DatabaseSync(':memory:')) {
  const clock = { now: 1_000_000 }
  const subscriber = new MqttSubscriber(db, () => clock.now, 100)
  stops.push(async () => { await subscriber.stop(); db.close() })
  const target: MqttTarget = { id: randomUUID(), url: `mqtt://127.0.0.1:${port}`, username: '', password: '', topics }
  const status = (topic: string) => subscriber.topics(target.id, heartbeats).find(item => item.topic === topic)?.heartbeat?.status
  const subscribed = async () => {
    await until(() => subscriber.state(target.id)?.state, state => state === 'connected')
    await until(() => broker.connectedClients, count => count === 1)
  }
  return { db, clock, subscriber, target, heartbeats, status, subscribed }
}

it('flags a topic silent longer than its interval and clears the flag on the next live message', async () => {
  const { clock, subscriber, target, heartbeats, status, subscribed } = setup(['beat/+/events', 'quiet/#'], { 'beat/+/events': 60 })
  subscriber.connect(target)
  await subscribed()
  await publish('beat/a/events')
  await publish('quiet/a')
  await until(() => subscriber.topics(target.id).length, count => count === 2)
  clock.now += minute
  expect(status('beat/a/events')).toBe('ok')
  clock.now += 1
  expect(status('beat/a/events')).toBe('missed')
  expect(subscriber.topics(target.id, heartbeats).find(item => item.topic === 'quiet/a')?.heartbeat).toBeUndefined()
  await publish('beat/a/events')
  expect(await until(() => status('beat/a/events'), value => value !== 'missed')).toBe('ok')
})

it('does not count a retained message re-sent on reconnect as a heartbeat', async () => {
  const { clock, subscriber, target, status, subscribed } = setup(['kept/+/status'], { 'kept/+/status': 60 })
  subscriber.connect(target)
  await subscribed()
  await publish('kept/a/status', '{"event_id":"first"}', true)
  await until(() => subscriber.topics(target.id).length, count => count === 1)
  expect(subscriber.topics(target.id)[0].retained).toBe(false)

  clock.now += 50_000
  await new Promise<void>(resolve => { for (const socket of sockets) socket.destroy(); resolve() })
  await until(() => subscriber.topics(target.id)[0]?.at, at => at === clock.now)
  expect(subscriber.topics(target.id)[0].retained).toBe(true)
  await subscribed()
  clock.now += 20_000
  expect(status('kept/a/status')).toBe('missed')
  await publish('kept/a/status', '', true)
})

it('counts from the first subscription when Observer was not listening, and reports unknown while not subscribed', async () => {
  const db = new DatabaseSync(':memory:')
  const first = setup(['old/+/events'], { 'old/+/events': 60 }, db)
  first.subscriber.connect(first.target)
  await first.subscribed()
  await publish('old/a/events')
  await until(() => first.subscriber.topics(first.target.id).length, count => count === 1)
  await first.subscriber.stop()
  expect(first.status('old/a/events')).toBe('unknown')

  // Observer was off for an hour; the device's last live message is that old.
  const later = new MqttSubscriber(db, () => first.clock.now, 100)
  stops.unshift(() => later.stop())
  first.clock.now += 60 * minute
  later.connect(first.target)
  await until(() => later.state(first.target.id)?.state, state => state === 'connected')
  const status = () => later.topics(first.target.id, first.heartbeats)[0].heartbeat?.status
  expect(status()).toBe('ok')
  first.clock.now += minute + 1
  expect(status()).toBe('missed')
})

it('flags a watched filter without wildcards that never sent a message', async () => {
  const { clock, subscriber, target, heartbeats, subscribed } = setup(['site/gateway/status', 'site/+/events'], { 'site/gateway/status': 300 })
  expect(subscriber.waiting(target.id, heartbeats)).toEqual([{ topic: 'site/gateway/status', heartbeat: { status: 'unknown', expectedSeconds: 300 } }])
  subscriber.connect(target)
  await subscribed()
  clock.now += 5 * minute + 1
  expect(subscriber.waiting(target.id, heartbeats)).toEqual([{ topic: 'site/gateway/status', heartbeat: { status: 'missed', expectedSeconds: 300 } }])
  await publish('site/gateway/status')
  await until(() => subscriber.waiting(target.id, heartbeats).length, count => count === 0)
})

it('accepts listed intervals for its own filters only and keeps them after a restart', async () => {
  const db = new DatabaseSync(':memory:')
  const settings = new MqttSettings(db)
  const target = { url: `mqtt://127.0.0.1:${port}`, topics: ['a/+/events', 'b/#'] }
  try {
    await expect(settings.test({ ...target, heartbeats: { 'a/+/events': 61 } })).rejects.toMatchObject({ status: 400 })
    await expect(settings.save({ ...target, project: 'shop', heartbeats: { 'c/#': 60 } })).rejects.toMatchObject({ status: 400 })
    const saved = await settings.save({ ...target, project: 'shop', heartbeats: { 'a/+/events': 300 } })
    expect(saved.heartbeats).toEqual({ 'a/+/events': 300 })
    expect(new MqttSettings(db).list()[0].heartbeats).toEqual({ 'a/+/events': 300 })
  } finally { db.close() }
})

it('upgrades a 0.3.75 database: live time from earlier live messages, no heartbeats yet', () => {
  const db = new DatabaseSync(':memory:')
  try {
    db.exec(`
      CREATE TABLE mqtt_connections (id TEXT PRIMARY KEY, project TEXT NOT NULL, url TEXT NOT NULL, username TEXT NOT NULL, password TEXT NOT NULL,
        topics TEXT NOT NULL, checkedAt INTEGER NOT NULL, UNIQUE (project, url, username));
      CREATE TABLE mqtt_topics (connectionId TEXT NOT NULL, topic TEXT NOT NULL, at INTEGER NOT NULL, size INTEGER NOT NULL,
        retained INTEGER NOT NULL, eventId TEXT, traceId TEXT, PRIMARY KEY (connectionId, topic));
      INSERT INTO mqtt_connections VALUES ('c', 'shop', 'mqtt://127.0.0.1:1', '', '', '["d/+"]', 1);
      INSERT INTO mqtt_topics VALUES ('c', 'd/live', 5, 2, 0, NULL, NULL), ('c', 'd/kept', 6, 2, 1, NULL, NULL);
    `)
    const settings = new MqttSettings(db)
    expect(settings.list()[0]).toMatchObject({ heartbeats: {}, waiting: [], messages: [{ topic: 'd/kept' }, { topic: 'd/live' }] })
    expect(db.prepare('SELECT topic, liveAt FROM mqtt_topics ORDER BY topic').all()).toEqual([{ topic: 'd/kept', liveAt: null }, { topic: 'd/live', liveAt: 5 }])
  } finally { db.close() }
})
