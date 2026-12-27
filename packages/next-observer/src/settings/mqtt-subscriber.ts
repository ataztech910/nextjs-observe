import { randomUUID } from 'node:crypto'
import mqtt, { type MqttClient } from 'mqtt'
import type { HeartbeatSeconds, MqttConnection, MqttHeartbeat, MqttHeartbeats, MqttState, MqttTopic } from './mqtt-types.js'
import type { Collection, CollectionSchema, RecordStore } from '../storage/record-store.js'

/** Wildcard filters can name any number of topics: keep the ones that spoke last. */
export const topicLimit = 500

export type MqttTarget = { id: string; url: string; username: string; password: string; topics: string[] }
export type MqttMiss = { topic: string; liveAt: number | null; expectedSeconds: HeartbeatSeconds }
/** The last message of a topic; `liveAt` is null when no live (not retained) message came since the last write. */
export type TopicEntry = { connectionId: string; topic: string; at: number; size: number; retained: boolean; eventId: string | null; traceId: string | null; liveAt: number | null }
type Entry = { client: MqttClient; state: MqttState; subscribedAt?: number }

const topicSchema: CollectionSchema = {
  key: ['connectionId', 'topic'], indexes: [['connectionId', 'at']],
  fields: { connectionId: 'text', topic: 'text', at: 'integer', size: 'integer', retained: 'boolean', eventId: 'text', traceId: 'text', liveAt: 'integer' },
}

/** A Strategy for how the last message per topic reaches the `RecordStore`. */
export interface TopicWrites {
  record(entry: TopicEntry): void
  /** Resolves once every entry recorded before the call is written (or its write failed and was logged). */
  flushed(): Promise<void>
  stop(): Promise<void>
}

/** Keeps the newest message per topic in memory and writes them every window, one write at a time. */
export class MemoryTopicWrites implements TopicWrites {
  private readonly pending = new Map<string, TopicEntry>()
  private writing = Promise.resolve()
  private timer?: NodeJS.Timeout

  constructor(private readonly write: (entries: TopicEntry[]) => Promise<void>, private readonly windowMs = 2_000) {}

  record(entry: TopicEntry) {
    const key = JSON.stringify([entry.connectionId, entry.topic])
    this.pending.set(key, { ...entry, liveAt: entry.liveAt ?? this.pending.get(key)?.liveAt ?? null })
    this.timer ??= setTimeout(() => void this.flushed(), this.windowMs).unref()
  }

  flushed() {
    clearTimeout(this.timer)
    this.timer = undefined
    const entries = [...this.pending.values()]
    this.pending.clear()
    // A failed write loses its window: the next message of the topic is written again.
    this.writing = this.writing.then(() => entries.length ? this.write(entries) : undefined)
      .catch(error => console.error('[next-observer mqtt]', error))
    return this.writing
  }

  stop() { return this.flushed() }
}

const identifier = (value: unknown) => typeof value === 'string' && value.length > 0 && value.length <= 200 ? value : null

/** `event_id` and `trace_id` from a JSON object payload; the payload itself is never kept. */
function identifiers(payload: Buffer) {
  if (payload.length > 64 * 1024) return { eventId: null, traceId: null }
  try {
    const body = JSON.parse(payload.toString('utf8')) as unknown
    if (body && typeof body === 'object' && !Array.isArray(body)) {
      const { event_id, trace_id } = body as Record<string, unknown>
      return { eventId: identifier(event_id), traceId: identifier(trace_id) }
    }
  } catch { /* not JSON: recorded by size only */ }
  return { eventId: null, traceId: null }
}

export function matches(filter: string, topic: string) {
  const want = filter.split('/'), got = topic.split('/')
  for (let i = 0; i < want.length; i++) {
    if (want[i] === '#') return true
    if (i >= got.length || (want[i] !== '+' && want[i] !== got[i])) return false
  }
  return want.length === got.length
}

/** A Context of the `RecordStore` Strategy for the last message per topic, written through a `TopicWrites` Strategy. */
export class MqttSubscriber {
  private readonly clients = new Map<string, Entry>()
  // Every observer on one database subscribes to a shared connection: a broker drops a client whose ID connects again.
  private readonly instance = randomUUID().slice(0, 8)
  private readonly writes: TopicWrites
  private opened?: Promise<Collection<TopicEntry>>
  private forgotten = Promise.resolve()

  constructor(private store: RecordStore, private readonly now: () => number = Date.now, private readonly reconnectMs = 5_000, windowMs?: number) {
    this.writes = new MemoryTopicWrites(entries => this.write(entries), windowMs)
  }

  setStrategy(store: RecordStore): void {
    this.store = store
    this.opened = undefined
  }

  private open(): Promise<Collection<TopicEntry>> {
    const store = this.store
    this.opened ??= store.collection<TopicEntry>('mqtt_topics', topicSchema).catch((error) => {
      if (this.store === store) this.opened = undefined
      throw error
    })
    return this.opened
  }

  private async write(entries: TopicEntry[]) {
    const collection = await this.open()
    const grown = new Set<string>()
    for (const { connectionId, topic, liveAt, ...message } of entries) {
      // A retained message the broker re-sends on subscribe says nothing about the device: it keeps the live time.
      if (await collection.insert({ connectionId, topic, ...message, liveAt })) grown.add(connectionId)
      else await collection.update({ connectionId, topic }, liveAt === null ? message : { ...message, liveAt })
    }
    for (const connectionId of grown) {
      const old = await collection.find({ where: { connectionId }, orderBy: [['at', 'desc'], ['topic', 'asc']], offset: topicLimit })
      for (const { topic } of old) await collection.delete({ connectionId, topic })
    }
  }

  /** The topics of a connection once the writes and the cleanups queued so far are done. */
  private async read(connectionId: string) {
    await this.forgotten
    await this.writes.flushed()
    return (await (await this.open()).find({ where: { connectionId } })).sort((a, b) => a.topic < b.topic ? -1 : a.topic > b.topic ? 1 : 0)
  }

  /** (Re)subscribes one connection; topics no filter matches any more are forgotten. */
  connect(target: MqttTarget) {
    this.disconnect(target.id)
    this.forgotten = this.forgotten.then(() => this.writes.flushed()).then(async () => {
      const collection = await this.open()
      for (const { topic } of await collection.find({ where: { connectionId: target.id } })) {
        if (!target.topics.some(filter => matches(filter, topic))) await collection.delete({ connectionId: target.id, topic })
      }
    }).catch(error => console.error('[next-observer mqtt]', error))
    const client = mqtt.connect(target.url, {
      clientId: `observer-${target.id}-${this.instance}`, clean: true, resubscribe: false, reconnectPeriod: this.reconnectMs, connectTimeout: 10_000,
      ...(target.username ? { username: target.username, password: target.password } : {}),
    })
    const entry: Entry = { client, state: { state: 'reconnecting' } }
    this.clients.set(target.id, entry)
    // "connected" means subscribed: it is set once the broker answered the SUBACK.
    client.on('connect', () => {
      client.subscribe(target.topics, { qos: 1 }, (error, granted) => {
        const codes = (error as { packet?: { granted?: number[] } } | null)?.packet?.granted
        if (error && !codes) return // disconnected meanwhile: the next connect subscribes again
        const refused = target.topics.filter((filter, index) => (codes?.[index] ?? granted?.find(grant => grant.topic === filter)?.qos ?? 128) >= 128)
        entry.state = refused.length ? { state: 'connected', error: `The broker refused the subscription to ${refused.join(', ')}.` } : { state: 'connected' }
        // Heartbeats count from here, not from a reconnect: a broker outage silences the devices too.
        entry.subscribedAt ??= this.now()
      })
    })
    client.on('close', () => { if (entry.state.state === 'connected') entry.state = { state: 'reconnecting' } })
    client.on('error', error => {
      const code = (error as { code?: unknown }).code
      entry.state = { state: 'reconnecting', error: code === 4 || code === 5 ? 'The broker rejected the username or password.' : 'Observer lost the connection to the broker.' }
    })
    client.on('message', (topic, payload, packet) => {
      if (!payload.length) return
      this.record(target.id, topic, payload, packet.retain)
    })
  }

  private record(connectionId: string, topic: string, payload: Buffer, retained: boolean) {
    const { eventId, traceId } = identifiers(payload)
    const now = this.now()
    this.writes.record({ connectionId, topic, at: now, size: payload.length, retained, eventId, traceId, liveAt: retained ? null : now })
  }

  state(connectionId: string): MqttState | undefined {
    const state = this.clients.get(connectionId)?.state
    return state && { ...state }
  }

  async topics(connectionId: string, heartbeats: MqttHeartbeats = {}): Promise<MqttTopic[]> {
    return (await this.read(connectionId)).map(({ connectionId: _id, eventId, traceId, liveAt, ...topic }) => {
      const expected = Object.entries(heartbeats).filter(([filter]) => matches(filter, topic.topic)).map(([, seconds]) => seconds)
      return {
        ...topic, ...(eventId ? { eventId } : {}), ...(traceId ? { traceId } : {}),
        ...(expected.length ? { heartbeat: this.heartbeat(connectionId, liveAt ?? undefined, Math.min(...expected) as HeartbeatSeconds) } : {}),
      }
    })
  }

  /** Filters without wildcards that are watched but have not sent anything yet. */
  async waiting(connectionId: string, heartbeats: MqttHeartbeats = {}, rows?: TopicEntry[]): Promise<MqttConnection['waiting']> {
    const seen = new Set((rows ?? await this.read(connectionId)).map(row => row.topic))
    return Object.entries(heartbeats).filter(([filter]) => !/[+#]/.test(filter) && !seen.has(filter)).sort(([a], [b]) => a.localeCompare(b))
      .map(([topic, seconds]) => ({ topic, heartbeat: this.heartbeat(connectionId, undefined, seconds) }))
  }

  /** Topics and waiting filters whose heartbeat is missed now, with their last live message (null: none so far). */
  async missed(connectionId: string, heartbeats: MqttHeartbeats): Promise<MqttMiss[]> {
    const rows = await this.read(connectionId)
    const waiting = (await this.waiting(connectionId, heartbeats, rows)).map(({ topic }) => ({ topic, liveAt: null }))
    return [...rows, ...waiting].flatMap(({ topic, liveAt }) => {
      const expected = Object.entries(heartbeats).filter(([filter]) => matches(filter, topic)).map(([, seconds]) => seconds)
      if (!expected.length) return []
      const expectedSeconds = Math.min(...expected) as HeartbeatSeconds
      return this.heartbeat(connectionId, liveAt ?? undefined, expectedSeconds).status === 'missed' ? [{ topic, liveAt, expectedSeconds }] : []
    })
  }

  private heartbeat(connectionId: string, liveAt: number | undefined, expectedSeconds: HeartbeatSeconds): MqttHeartbeat {
    const entry = this.clients.get(connectionId)
    if (entry?.state.state !== 'connected' || entry.subscribedAt === undefined) return { status: 'unknown', expectedSeconds }
    const since = Math.max(liveAt ?? 0, entry.subscribedAt)
    return { status: this.now() - since > expectedSeconds * 1000 ? 'missed' : 'ok', expectedSeconds }
  }

  private disconnect(connectionId: string) {
    this.clients.get(connectionId)?.client.end(true)
    this.clients.delete(connectionId)
  }

  async stop() {
    const clients = [...this.clients.values()].map(({ client }) => client)
    this.clients.clear()
    await Promise.all(clients.map(client => new Promise<void>(resolve => client.end(true, {}, () => resolve()))))
    await this.forgotten
    await this.writes.stop()
  }
}
