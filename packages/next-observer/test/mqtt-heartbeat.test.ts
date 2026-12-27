import { randomUUID } from 'node:crypto'
import { createServer, type AddressInfo, type Server, type Socket } from 'node:net'
import { Aedes } from 'aedes'
import { afterAll, afterEach, beforeAll, expect, it } from 'vitest'
import { MqttSettings } from '../src/settings/mqtt.js'
import { MemoryTopicWrites, MqttSubscriber, type MqttTarget, type TopicEntry } from '../src/settings/mqtt-subscriber.js'
import type { MqttHeartbeats } from '../src/settings/mqtt-types.js'
import type { RecordStore } from '../src/storage/record-store.js'
import { MemoryRecordStore } from './contract/memory-record-store.js'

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
async function until<T>(read: () => T | Promise<T>, ok: (value: T) => boolean): Promise<T> {
  const end = Date.now() + 3_000
  for (let value = await read(); ; value = await read()) {
    if (ok(value)) return value
    if (Date.now() > end) throw new Error('timed out: ' + JSON.stringify(value))
    await new Promise(resolve => setTimeout(resolve, 20))
  }
}
function setup(topics: string[], heartbeats: MqttHeartbeats, store: RecordStore = MemoryRecordStore.open()) {
  const clock = { now: 1_000_000 }
  const subscriber = new MqttSubscriber(store, () => clock.now, 100)
  stops.push(() => subscriber.stop())
  const target: MqttTarget = { id: randomUUID(), url: `mqtt://127.0.0.1:${port}`, username: '', password: '', topics }
  const status = async (topic: string) => (await subscriber.topics(target.id, heartbeats)).find(item => item.topic === topic)?.heartbeat?.status
  const subscribed = async () => {
    await until(() => subscriber.state(target.id)?.state, state => state === 'connected')
    await until(() => broker.connectedClients, count => count === 1)
  }
  return { store, clock, subscriber, target, heartbeats, status, subscribed }
}

it('flags a topic silent longer than its interval and clears the flag on the next live message', async () => {
  const { clock, subscriber, target, heartbeats, status, subscribed } = setup(['beat/+/events', 'quiet/#'], { 'beat/+/events': 60 })
  subscriber.connect(target)
  await subscribed()
  await publish('beat/a/events')
  await publish('quiet/a')
  await until(async () => (await subscriber.topics(target.id)).length, count => count === 2)
  clock.now += minute
  expect(await status('beat/a/events')).toBe('ok')
  clock.now += 1
  expect(await status('beat/a/events')).toBe('missed')
  expect((await subscriber.topics(target.id, heartbeats)).find(item => item.topic === 'quiet/a')?.heartbeat).toBeUndefined()
  await publish('beat/a/events')
  expect(await until(() => status('beat/a/events'), value => value !== 'missed')).toBe('ok')
})

it('does not count a retained message re-sent on reconnect as a heartbeat', async () => {
  const { clock, subscriber, target, status, subscribed } = setup(['kept/+/status'], { 'kept/+/status': 60 })
  subscriber.connect(target)
  await subscribed()
  await publish('kept/a/status', '{"event_id":"first"}', true)
  await until(async () => (await subscriber.topics(target.id)).length, count => count === 1)
  expect((await subscriber.topics(target.id))[0].retained).toBe(false)

  clock.now += 50_000
  await new Promise<void>(resolve => { for (const socket of sockets) socket.destroy(); resolve() })
  await until(async () => (await subscriber.topics(target.id))[0]?.at, at => at === clock.now)
  expect((await subscriber.topics(target.id))[0].retained).toBe(true)
  await subscribed()
  clock.now += 20_000
  expect(await status('kept/a/status')).toBe('missed')
  await publish('kept/a/status', '', true)
})

it('counts from the first subscription when Observer was not listening, and reports unknown while not subscribed', async () => {
  const first = setup(['old/+/events'], { 'old/+/events': 60 })
  first.subscriber.connect(first.target)
  await first.subscribed()
  await publish('old/a/events')
  await until(async () => (await first.subscriber.topics(first.target.id)).length, count => count === 1)
  await first.subscriber.stop()
  expect(await first.status('old/a/events')).toBe('unknown')

  // Observer was off for an hour; the device's last live message is that old.
  const later = new MqttSubscriber(first.store, () => first.clock.now, 100)
  stops.unshift(() => later.stop())
  first.clock.now += 60 * minute
  later.connect(first.target)
  await until(() => later.state(first.target.id)?.state, state => state === 'connected')
  const status = async () => (await later.topics(first.target.id, first.heartbeats))[0].heartbeat?.status
  expect(await status()).toBe('ok')
  first.clock.now += minute + 1
  expect(await status()).toBe('missed')
})

it('flags a watched filter without wildcards that never sent a message', async () => {
  const { clock, subscriber, target, heartbeats, subscribed } = setup(['site/gateway/status', 'site/+/events'], { 'site/gateway/status': 300 })
  expect(await subscriber.waiting(target.id, heartbeats)).toEqual([{ topic: 'site/gateway/status', heartbeat: { status: 'unknown', expectedSeconds: 300 } }])
  subscriber.connect(target)
  await subscribed()
  clock.now += 5 * minute + 1
  expect(await subscriber.waiting(target.id, heartbeats)).toEqual([{ topic: 'site/gateway/status', heartbeat: { status: 'missed', expectedSeconds: 300 } }])
  await publish('site/gateway/status')
  await until(async () => (await subscriber.waiting(target.id, heartbeats)).length, count => count === 0)
})

it('accepts listed intervals for its own filters only and keeps them after a restart', async () => {
  const records = MemoryRecordStore.open()
  const settings = new MqttSettings(records)
  const target = { url: `mqtt://127.0.0.1:${port}`, topics: ['a/+/events', 'b/#'] }
  await expect(settings.test({ ...target, heartbeats: { 'a/+/events': 61 } })).rejects.toMatchObject({ status: 400 })
  await expect(settings.save({ ...target, project: 'shop', heartbeats: { 'c/#': 60 } })).rejects.toMatchObject({ status: 400 })
  const saved = await settings.save({ ...target, project: 'shop', heartbeats: { 'a/+/events': 300 } })
  expect(saved.heartbeats).toEqual({ 'a/+/events': 300 })
  expect((await new MqttSettings(records).list())[0].heartbeats).toEqual({ 'a/+/events': 300 })
})

it('keeps the live time of a window whose newest message is a retained one', async () => {
  const written: TopicEntry[][] = []
  const writes = new MemoryTopicWrites(async entries => { written.push(entries) }, 60_000)
  const message = { connectionId: 'c', topic: 'd/a', size: 2, eventId: null, traceId: null }
  writes.record({ ...message, at: 5, retained: false, liveAt: 5 })
  writes.record({ ...message, at: 6, retained: true, liveAt: null })
  await writes.flushed()
  expect(written).toEqual([[{ ...message, at: 6, retained: true, liveAt: 5 }]])
})
