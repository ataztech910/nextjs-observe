import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import mqtt, { type MqttClient } from 'mqtt'
import type { HeartbeatSeconds, MqttConnection, MqttHeartbeat, MqttHeartbeats, MqttState, MqttTopic } from './mqtt-types.js'

/** Wildcard filters can name any number of topics: keep the ones that spoke last. */
export const topicLimit = 500

export type MqttTarget = { id: string; url: string; username: string; password: string; topics: string[] }
export type MqttMiss = { topic: string; liveAt: number | null; expectedSeconds: HeartbeatSeconds }
type StoredTopic = { topic: string; at: number; size: number; retained: number; eventId: string | null; traceId: string | null; liveAt: number | null }
type Entry = { client: MqttClient; state: MqttState; subscribedAt?: number }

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

export class MqttSubscriber {
  private readonly clients = new Map<string, Entry>()
  // Every observer on one database subscribes to a shared connection: a broker drops a client whose ID connects again.
  private readonly instance = randomUUID().slice(0, 8)

  constructor(private readonly db: DatabaseSync, private readonly now: () => number = Date.now, private readonly reconnectMs = 5_000) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS mqtt_topics (
        connectionId TEXT NOT NULL, topic TEXT NOT NULL, at INTEGER NOT NULL, size INTEGER NOT NULL,
        retained INTEGER NOT NULL, eventId TEXT, traceId TEXT, liveAt INTEGER, PRIMARY KEY (connectionId, topic)
      )
    `)
    // 0.3.75 stored no live time: a message that was not retained was a live one.
    if (!(db.prepare('PRAGMA table_info(mqtt_topics)').all() as { name: string }[]).some(column => column.name === 'liveAt')) {
      db.exec('ALTER TABLE mqtt_topics ADD COLUMN liveAt INTEGER')
      db.exec('UPDATE mqtt_topics SET liveAt = at WHERE retained = 0')
    }
  }

  /** (Re)subscribes one connection; topics no filter matches any more are forgotten. */
  connect(target: MqttTarget) {
    this.disconnect(target.id)
    for (const { topic } of this.db.prepare('SELECT topic FROM mqtt_topics WHERE connectionId = ?').all(target.id) as { topic: string }[]) {
      if (!target.topics.some(filter => matches(filter, topic))) this.db.prepare('DELETE FROM mqtt_topics WHERE connectionId = ? AND topic = ?').run(target.id, topic)
    }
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
    // A retained message the broker re-sends on subscribe says nothing about the device: it keeps the live time.
    this.db.prepare(`
      INSERT INTO mqtt_topics (connectionId, topic, at, size, retained, eventId, traceId, liveAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (connectionId, topic) DO UPDATE SET at = excluded.at, size = excluded.size, retained = excluded.retained,
        eventId = excluded.eventId, traceId = excluded.traceId, liveAt = COALESCE(excluded.liveAt, mqtt_topics.liveAt)
    `).run(connectionId, topic, now, payload.length, retained ? 1 : 0, eventId, traceId, retained ? null : now)
    this.db.prepare(`
      DELETE FROM mqtt_topics WHERE connectionId = ? AND topic NOT IN
        (SELECT topic FROM mqtt_topics WHERE connectionId = ? ORDER BY at DESC, rowid DESC LIMIT ?)
    `).run(connectionId, connectionId, topicLimit)
  }

  state(connectionId: string): MqttState | undefined {
    const state = this.clients.get(connectionId)?.state
    return state && { ...state }
  }

  topics(connectionId: string, heartbeats: MqttHeartbeats = {}): MqttTopic[] {
    return (this.db.prepare('SELECT topic, at, size, retained, eventId, traceId, liveAt FROM mqtt_topics WHERE connectionId = ? ORDER BY topic')
      .all(connectionId) as StoredTopic[])
      .map(({ retained, eventId, traceId, liveAt, ...topic }) => {
        const expected = Object.entries(heartbeats).filter(([filter]) => matches(filter, topic.topic)).map(([, seconds]) => seconds)
        return {
          ...topic, retained: retained === 1, ...(eventId ? { eventId } : {}), ...(traceId ? { traceId } : {}),
          ...(expected.length ? { heartbeat: this.heartbeat(connectionId, liveAt ?? undefined, Math.min(...expected) as HeartbeatSeconds) } : {}),
        }
      })
  }

  /** Filters without wildcards that are watched but have not sent anything yet. */
  waiting(connectionId: string, heartbeats: MqttHeartbeats = {}): MqttConnection['waiting'] {
    const seen = new Set((this.db.prepare('SELECT topic FROM mqtt_topics WHERE connectionId = ?').all(connectionId) as { topic: string }[]).map(row => row.topic))
    return Object.entries(heartbeats).filter(([filter]) => !/[+#]/.test(filter) && !seen.has(filter)).sort(([a], [b]) => a.localeCompare(b))
      .map(([topic, seconds]) => ({ topic, heartbeat: this.heartbeat(connectionId, undefined, seconds) }))
  }

  /** Topics and waiting filters whose heartbeat is missed now, with their last live message (null: none so far). */
  missed(connectionId: string, heartbeats: MqttHeartbeats): MqttMiss[] {
    const rows = this.db.prepare('SELECT topic, liveAt FROM mqtt_topics WHERE connectionId = ?').all(connectionId) as { topic: string; liveAt: number | null }[]
    const waiting = this.waiting(connectionId, heartbeats).map(({ topic }) => ({ topic, liveAt: null }))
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
  }
}
