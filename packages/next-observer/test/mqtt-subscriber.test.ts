import { randomUUID } from 'node:crypto'
import { createServer, type AddressInfo, type Server, type Socket } from 'node:net'
import { Aedes } from 'aedes'
import { afterAll, afterEach, beforeAll, expect, it } from 'vitest'
import { MqttSettings } from '../src/settings/mqtt.js'
import { MqttSubscriber, topicLimit, type MqttTarget, type TopicEntry } from '../src/settings/mqtt-subscriber.js'
import type { CollectionSchema, RecordStore } from '../src/storage/record-store.js'
import { MemoryRecordStore } from './contract/memory-record-store.js'

let broker: Aedes
let server: Server
let port: number
const sockets = new Set<Socket>()
const stops: (() => Promise<void>)[] = []

const listen = () => new Promise<void>(resolve => server.listen(port, '127.0.0.1', resolve))
beforeAll(async () => {
  broker = await Aedes.createBroker({
    authenticate: (_client, username, password, done) => username === 'lab' && password?.toString() === 'right password'
      ? done(null, true) : done(Object.assign(new Error('bad credentials'), { returnCode: 4 as const }), false),
    authorizeSubscribe: (_client, subscription, done) => done(null, subscription.topic.startsWith('private/') ? null : subscription),
  })
  server = createServer(broker.handle).on('connection', socket => { sockets.add(socket); socket.on('close', () => sockets.delete(socket)) })
  port = 0
  await listen()
  port = (server.address() as AddressInfo).port
})
afterEach(async () => { for (const stop of stops.splice(0)) await stop() })
afterAll(async () => {
  await new Promise<void>(resolve => broker.close(() => resolve()))
  await new Promise(resolve => server.close(resolve))
})

const target = (topics = ['devices/+/events']): MqttTarget => ({ id: randomUUID(), url: `mqtt://127.0.0.1:${port}`, username: 'lab', password: 'right password', topics })
const publish = (topic: string, payload: string, retain = false) =>
  new Promise<void>((resolve, reject) => broker.publish({ cmd: 'publish', topic, payload: Buffer.from(payload), qos: 0, retain, dup: false }, error => error ? reject(error) : resolve()))
async function until<T>(read: () => T | Promise<T>, ok: (value: T) => boolean, ms = 3_000): Promise<T> {
  const end = Date.now() + ms
  for (let value = await read(); ; value = await read()) {
    if (ok(value)) return value
    if (Date.now() > end) throw new Error('timed out: ' + JSON.stringify(value))
    await new Promise(resolve => setTimeout(resolve, 20))
  }
}
/** A store that notes every change made through its collections. */
function watched(inner: RecordStore) {
  const changes: { name: string; op: string; args: unknown[] }[] = []
  const store: RecordStore = {
    async collection<T extends object>(name: string, schema: CollectionSchema) {
      return new Proxy(await inner.collection<T>(name, schema), {
        get(collection, key) {
          const value = Reflect.get(collection, key) as unknown
          if (typeof value !== 'function') return value
          return (...args: unknown[]) => {
            if (['put', 'insert', 'update', 'increment', 'delete'].includes(String(key))) changes.push({ name, op: String(key), args })
            return (value as (...values: unknown[]) => unknown).apply(collection, args)
          }
        },
      })
    },
    transaction: work => inner.transaction(work),
    close: () => inner.close(),
  }
  return { store, changes }
}
function subscriber(now?: () => number, windowMs?: number) {
  const { store, changes } = watched(MemoryRecordStore.open())
  const subscriber = new MqttSubscriber(store, now, 100, windowMs)
  stops.push(() => subscriber.stop())
  return { store, changes, subscriber }
}

it('keeps the time, size and identifiers of the last message per topic, never the payload', async () => {
  const { changes, subscriber: s } = subscriber()
  const t = target()
  s.connect(t)
  await until(() => s.state(t.id)?.state, state => state === 'connected')
  await until(() => broker.connectedClients, count => count === 1)
  const body = JSON.stringify({ event_id: 'evt-1', trace_id: 'f'.repeat(32), secret: 'payload-marker' })
  await publish('devices/a/events', body)
  await publish('devices/b/events', 'plain text')
  await publish('devices/a/status', JSON.stringify({ event_id: 'not subscribed' }))
  const topics = await until(() => s.topics(t.id), list => list.length === 2)
  expect(topics).toEqual([
    { topic: 'devices/a/events', at: expect.any(Number), size: body.length, retained: false, eventId: 'evt-1', traceId: 'f'.repeat(32) },
    { topic: 'devices/b/events', at: expect.any(Number), size: 10, retained: false },
  ])
  expect(changes.filter(change => change.name === 'mqtt_topics').length).toBeGreaterThan(0)
  expect(JSON.stringify(changes)).not.toContain('payload-marker')
})

it('writes a burst of messages on one topic once per window', async () => {
  const { changes, subscriber: s } = subscriber(undefined, 1_000)
  const t = target(['burst/#'])
  s.connect(t)
  await until(() => s.state(t.id)?.state, state => state === 'connected')
  await until(() => broker.connectedClients, count => count === 1)
  for (let i = 0; i < 200; i++) await publish('burst/a', JSON.stringify({ event_id: `evt-${i}` }))
  await publish('burst/end', '{}')
  // Each write of a topic tries an insert first; the counter is read without reading the topics, which would flush.
  const inserts = (topic: string) => changes.filter(change => change.op === 'insert' && (change.args[0] as TopicEntry).topic === topic).length
  await until(() => inserts('burst/end'), count => count === 1)
  expect(inserts('burst/a')).toBeGreaterThan(0)
  expect(inserts('burst/a')).toBeLessThanOrEqual(2)
  expect((await s.topics(t.id))[0]).toMatchObject({ topic: 'burst/a', eventId: 'evt-199' })
})

it('shows the topics one observer recorded to another on the same store', async () => {
  const { store, subscriber: a } = subscriber()
  const t = target()
  a.connect(t)
  await until(() => a.state(t.id)?.state, state => state === 'connected')
  await until(() => broker.connectedClients, count => count === 1)
  await publish('devices/shared/events', JSON.stringify({ event_id: 'evt-shared' }))
  await until(() => a.topics(t.id), list => list.length === 1)
  const b = new MqttSubscriber(MemoryRecordStore.open())
  expect(await b.topics(t.id)).toEqual([])
  b.setStrategy(store)
  expect(await b.topics(t.id)).toEqual([expect.objectContaining({ topic: 'devices/shared/events', eventId: 'evt-shared' })])
})

it('marks a retained message and ignores an empty retained clear', async () => {
  await publish('kept/r/events', JSON.stringify({ event_id: 'evt-retained' }), true)
  const { subscriber: s } = subscriber()
  const t = target(['kept/+/events'])
  s.connect(t)
  await until(() => s.topics(t.id), list => list.length === 1)
  expect((await s.topics(t.id))[0]).toMatchObject({ topic: 'kept/r/events', retained: true, eventId: 'evt-retained' })
  await publish('kept/r/events', '', true)
  await publish('kept/c/events', '', true)
  await publish('kept/live/events', '{}')
  await until(() => s.topics(t.id), list => list.length === 2)
  expect((await s.topics(t.id)).map(({ topic, retained }) => [topic, retained])).toEqual([['kept/live/events', false], ['kept/r/events', true]])
})

it('reports a rejected password and a refused topic in the connection state', async () => {
  const { subscriber: s } = subscriber()
  const wrong = { ...target(), password: 'wrong' }
  const refused = target(['devices/+/events', 'private/secrets'])
  s.connect(wrong)
  s.connect(refused)
  expect(await until(() => s.state(wrong.id), state => !!state?.error)).toEqual({ state: 'reconnecting', error: 'The broker rejected the username or password.' })
  expect(await until(() => s.state(refused.id), state => !!state?.error)).toEqual({ state: 'connected', error: 'The broker refused the subscription to private/secrets.' })
})

it(`keeps at most ${topicLimit} topics per connection, dropping the longest silent one`, async () => {
  let clock = 0
  const { subscriber: s } = subscriber(() => ++clock)
  const t = target(['many/#'])
  s.connect(t)
  await until(() => s.state(t.id)?.state, state => state === 'connected')
  await until(() => broker.connectedClients, count => count === 1)
  for (let i = 0; i <= topicLimit; i++) await publish(`many/${i}`, '{}')
  const topics = await until(() => s.topics(t.id), list => list.some(item => item.topic === `many/${topicLimit}`))
  expect(topics).toHaveLength(topicLimit)
  expect(topics.some(item => item.topic === 'many/0')).toBe(false)
})

it('reconnects and subscribes again after the broker went away', async () => {
  const { subscriber: s } = subscriber()
  const t = target()
  s.connect(t)
  await until(() => s.state(t.id)?.state, state => state === 'connected')
  await new Promise<void>(resolve => { server.close(() => resolve()); for (const socket of sockets) socket.destroy() })
  await until(() => s.state(t.id)?.state, state => state === 'reconnecting')
  await listen()
  await until(() => s.state(t.id)?.state, state => state === 'connected')
  await until(() => broker.connectedClients, count => count === 1)
  await publish('devices/after/events', JSON.stringify({ event_id: 'evt-after-restart' }))
  expect((await until(() => s.topics(t.id), list => list.length === 1))[0].eventId).toBe('evt-after-restart')
})

it('keeps two observers subscribed to one shared connection', async () => {
  const t = target()
  const [{ subscriber: a }, { subscriber: b }] = [subscriber(), subscriber()]
  a.connect(t)
  await until(() => a.state(t.id)?.state, state => state === 'connected')
  b.connect(t)
  await until(() => b.state(t.id)?.state, state => state === 'connected')
  // A broker drops the older client when a client ID connects again.
  await new Promise(resolve => setTimeout(resolve, 300))
  expect([a.state(t.id)?.state, b.state(t.id)?.state, broker.connectedClients]).toEqual(['connected', 'connected', 2])
})

it('follows saved connections: starts on save, forgets topics that are no longer subscribed, leaves no client after stop', async () => {
  const settings = new MqttSettings(MemoryRecordStore.open())
  const stop = settings.startSync()
  const first = async () => (await settings.list())[0]
  try {
    const saved = await settings.save({ ...target(), id: undefined, project: 'shop' })
    await until(async () => (await first()).state?.state, state => state === 'connected')
    await until(() => broker.connectedClients, count => count === 1)
    await publish('devices/a/events', '{}')
    await until(async () => (await first()).messages, list => list.length === 1)

    await settings.save({ id: saved.id, project: 'shop', url: saved.url, username: 'lab', topics: ['rooms/+/events'] })
    expect((await first()).messages).toEqual([])
    await until(async () => (await first()).state?.state, state => state === 'connected')
    await until(() => broker.connectedClients, count => count === 1)
    await publish('devices/a/events', '{}')
    await publish('rooms/1/events', '{}')
    expect((await until(async () => (await first()).messages, list => list.length === 1))[0].topic).toBe('rooms/1/events')
  } finally {
    await stop()
  }
  await until(() => broker.connectedClients, count => count === 0)
})
