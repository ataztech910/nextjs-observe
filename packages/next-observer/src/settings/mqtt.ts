import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import mqtt from 'mqtt'
import { z } from 'zod'
import { SettingsError } from './ai.js'
import { MqttSubscriber, type MqttMiss } from './mqtt-subscriber.js'
import { heartbeatIntervals, type MqttConnection, type MqttHeartbeats } from './mqtt-types.js'

/** MQTT topic filter: `+` fills a whole level, `#` only as the last level. */
function validFilter(filter: string) {
  if (filter.includes('\u0000')) return false
  const levels = filter.split('/')
  return levels.every((level, index) =>
    (!level.includes('+') || level === '+') && (!level.includes('#') || (level === '#' && index === levels.length - 1)))
}

const topic = z.string().trim().min(1).max(512).refine(validFilter)
const target = z.strictObject({
  id: z.uuid().optional(),
  url: z.string().trim().min(1).max(2048),
  username: z.string().trim().max(256).optional(),
  password: z.string().max(4096).optional(),
  topics: z.array(topic).min(1).max(50),
  heartbeats: z.record(z.string().max(512), z.literal(heartbeatIntervals)).optional(),
})
const configuration = target.extend({ project: z.string().trim().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/) })

type Stored = Omit<MqttConnection, 'topics' | 'heartbeats' | 'state' | 'messages' | 'waiting'> & { password: string; topics: string; heartbeats: string }

function brokerUrl(input: string): string {
  let url: URL
  try { url = new URL(input) }
  catch { throw new SettingsError(400, 'Enter the broker URL, for example mqtt://broker.example:1883.') }
  if (!['mqtt:', 'mqtts:'].includes(url.protocol) || url.username || url.password || (url.pathname && url.pathname !== '/') || url.search || url.hash) {
    throw new SettingsError(400, 'Use an mqtt:// or mqtts:// broker URL without credentials, a path, query parameters or a fragment.')
  }
  return `${url.protocol}//${url.hostname}:${url.port || (url.protocol === 'mqtts:' ? 8883 : 1883)}`
}

/** Connects, subscribes to every filter, checks each one was granted, disconnects. */
async function probe(url: string, username: string, password: string, topics: string[]): Promise<number> {
  const client = mqtt.connect(url, {
    clientId: 'observer-test-' + randomUUID().slice(0, 8), clean: true, reconnectPeriod: 0, connectTimeout: 10_000,
    ...(username ? { username, password } : {}),
  })
  const timeout = (ms: number) => new Promise<never>((_, reject) => setTimeout(() => reject(new SettingsError(504, 'The broker did not answer in time.')), ms).unref())
  try {
    await Promise.race([timeout(12_000), new Promise<void>((resolve, reject) => {
      client.once('connect', () => resolve())
      client.once('error', error => reject(error))
      client.once('close', () => reject(new Error('closed')))
    })]).catch(error => {
      if (error instanceof SettingsError) throw error
      const code = (error as { code?: unknown }).code
      if (code === 4 || code === 5) throw new SettingsError(422, 'The broker rejected the username or password.')
      throw new SettingsError(502, `Observer could not connect to the broker at ${url}.`)
    })
    // mqtt.js rejects the whole SUBACK when any code is 128; its codes come in the order of the filters.
    const granted = await Promise.race([timeout(10_000), client.subscribeAsync(topics, { qos: 1 })
      .then(grants => topics.map(filter => grants.find(grant => grant.topic === filter)?.qos))
      .catch(error => {
        const codes = (error as { packet?: { granted?: unknown } }).packet?.granted
        if (Array.isArray(codes)) return codes as number[]
        throw new SettingsError(502, 'The broker closed the connection during the subscription.')
      })])
    const refused = topics.filter((_, index) => typeof granted[index] !== 'number' || granted[index] >= 128)
    if (refused.length) throw new SettingsError(422, `The broker refused the subscription to ${refused.join(', ')}.`)
    return Date.now()
  } finally {
    client.end(true)
  }
}

export class MqttSettings {
  private readonly subscriber: MqttSubscriber
  private syncing = false

  constructor(private readonly db: DatabaseSync, now: () => number = Date.now) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS mqtt_connections (
        id TEXT PRIMARY KEY, project TEXT NOT NULL, url TEXT NOT NULL, username TEXT NOT NULL, password TEXT NOT NULL,
        topics TEXT NOT NULL, checkedAt INTEGER NOT NULL, heartbeats TEXT NOT NULL DEFAULT '{}', UNIQUE (project, url, username)
      )
    `)
    if (!(db.prepare('PRAGMA table_info(mqtt_connections)').all() as { name: string }[]).some(column => column.name === 'heartbeats')) {
      db.exec(`ALTER TABLE mqtt_connections ADD COLUMN heartbeats TEXT NOT NULL DEFAULT '{}'`)
    }
    this.subscriber = new MqttSubscriber(db, now)
  }

  /** Stays subscribed to every saved connection until the returned stop is called. */
  startSync() {
    this.syncing = true
    for (const stored of this.db.prepare('SELECT * FROM mqtt_connections').all() as Stored[]) this.subscriber.connect({ ...stored, topics: JSON.parse(stored.topics) })
    return async () => { this.syncing = false; await this.subscriber.stop() }
  }

  private view({ password: _password, topics, heartbeats: rawHeartbeats, ...stored }: Stored): MqttConnection {
    const state = this.subscriber.state(stored.id)
    const heartbeats = JSON.parse(rawHeartbeats) as MqttHeartbeats
    return {
      ...stored, topics: JSON.parse(topics), heartbeats, ...(state ? { state } : {}),
      messages: this.subscriber.topics(stored.id, heartbeats), waiting: this.subscriber.waiting(stored.id, heartbeats),
    }
  }

  /** Every topic of every connection whose heartbeat is missed now. */
  missed(): (MqttMiss & { connectionId: string; project: string })[] {
    return (this.db.prepare('SELECT id, project, heartbeats FROM mqtt_connections').all() as Pick<Stored, 'id' | 'project' | 'heartbeats'>[])
      .flatMap(({ id, project, heartbeats }) => this.subscriber.missed(id, JSON.parse(heartbeats) as MqttHeartbeats)
        .map(miss => ({ ...miss, connectionId: id, project })))
  }

  list(project?: string): MqttConnection[] {
    return (this.db.prepare('SELECT * FROM mqtt_connections WHERE (? IS NULL OR project = ?) ORDER BY project, url')
      .all(project ?? null, project ?? null) as Stored[]).map(stored => this.view(stored))
  }

  /** The password left empty keeps the saved one, as long as broker and username stay the same. */
  private resolve(input: z.infer<typeof target>) {
    const url = brokerUrl(input.url)
    const username = input.username ?? ''
    const previous = input.id ? this.db.prepare('SELECT * FROM mqtt_connections WHERE id = ?').get(input.id) as Stored | undefined : undefined
    if (input.id && !previous) throw new SettingsError(404, 'This MQTT connection no longer exists.')
    const same = previous?.url === url && previous.username === username
    const password = input.password || (same ? previous.password : '')
    if (username && !password) throw new SettingsError(400, 'Enter the password for this broker user.')
    const topics = [...new Set(input.topics)]
    const heartbeats = input.heartbeats ?? {}
    if (Object.keys(heartbeats).some(filter => !topics.includes(filter))) throw new SettingsError(400, 'Set a heartbeat only for a listed topic filter.')
    return { url, username, password, previous, topics, heartbeats }
  }

  async test(raw: unknown) {
    const input = target.safeParse(raw)
    if (!input.success) throw new SettingsError(400, 'Enter a valid broker URL and at least one valid topic filter.')
    const { url, username, password, topics } = this.resolve(input.data)
    return { checkedAt: await probe(url, username, password, topics) }
  }

  async save(raw: unknown): Promise<MqttConnection> {
    const input = configuration.safeParse(raw)
    if (!input.success) throw new SettingsError(400, 'Enter a project ID, a valid broker URL and at least one valid topic filter.')
    const { url, username, password, previous, topics, heartbeats } = this.resolve(input.data)
    const { project } = input.data
    const checkedAt = await probe(url, username, password, topics)
    const collision = this.db.prepare('SELECT id FROM mqtt_connections WHERE project = ? AND url = ? AND username = ?').get(project, url, username)
    if (collision && collision.id !== previous?.id) throw new SettingsError(409, 'This broker and user are already connected to that project.')
    const id = previous?.id ?? randomUUID()
    const row = [project, url, username, password, JSON.stringify(topics), checkedAt, JSON.stringify(heartbeats)]
    if (previous) this.db.prepare('UPDATE mqtt_connections SET project = ?, url = ?, username = ?, password = ?, topics = ?, checkedAt = ?, heartbeats = ? WHERE id = ?').run(...row, id)
    else this.db.prepare('INSERT INTO mqtt_connections (project, url, username, password, topics, checkedAt, heartbeats, id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(...row, id)
    if (this.syncing) this.subscriber.connect({ id, url, username, password, topics })
    return this.view(this.db.prepare('SELECT * FROM mqtt_connections WHERE id = ?').get(id) as Stored)
  }
}
