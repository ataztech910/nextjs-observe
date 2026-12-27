import { randomUUID } from 'node:crypto'
import mqtt from 'mqtt'
import { z } from 'zod'
import { SettingsError } from './ai.js'
import { MqttSubscriber, type MqttMiss } from './mqtt-subscriber.js'
import { heartbeatIntervals, type MqttConnection, type MqttHeartbeats } from './mqtt-types.js'
import type { Collection, CollectionSchema, RecordStore } from '../storage/record-store.js'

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

type Stored = Omit<MqttConnection, 'heartbeats' | 'state' | 'messages' | 'waiting'> & { password: string; heartbeats: MqttHeartbeats }

const connectionSchema: CollectionSchema = {
  key: ['id'], unique: [['project', 'url', 'username']],
  fields: {
    id: 'text', project: 'text', url: 'text', username: 'text', password: 'text', topics: 'json', checkedAt: 'integer',
    heartbeats: 'json',
  },
}
const connections = (store: RecordStore) => store.collection<Stored>('mqtt_connections', connectionSchema)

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

/** A Context of the `RecordStore` Strategy for the broker connections; its `MqttSubscriber` keeps the topics in the same store. */
export class MqttSettings {
  private readonly subscriber: MqttSubscriber
  private syncing = false
  private opened?: Promise<Collection<Stored>>

  constructor(private store: RecordStore, now: () => number = Date.now) {
    this.subscriber = new MqttSubscriber(store, now)
  }

  setStrategy(store: RecordStore): void {
    this.store = store
    this.opened = undefined
    this.subscriber.setStrategy(store)
  }

  private open(): Promise<Collection<Stored>> {
    const store = this.store
    this.opened ??= connections(store).catch((error) => {
      if (this.store === store) this.opened = undefined
      throw error
    })
    return this.opened
  }

  /** Stays subscribed to every saved connection until the returned stop is called; they are loaded in the background. */
  startSync() {
    this.syncing = true
    let stopped = false
    const loaded = this.open().then(collection => collection.find()).then((saved) => {
      if (!stopped) for (const stored of saved) this.subscriber.connect(stored)
    }).catch(error => console.error('[next-observer mqtt]', error))
    return async () => { stopped = true; this.syncing = false; await loaded; await this.subscriber.stop() }
  }

  private async view({ password: _password, ...stored }: Stored): Promise<MqttConnection> {
    const state = this.subscriber.state(stored.id)
    return {
      ...stored, ...(state ? { state } : {}),
      messages: await this.subscriber.topics(stored.id, stored.heartbeats), waiting: await this.subscriber.waiting(stored.id, stored.heartbeats),
    }
  }

  /** Every topic of every connection whose heartbeat is missed now. */
  async missed(): Promise<(MqttMiss & { connectionId: string; project: string })[]> {
    const saved = await (await this.open()).find()
    return (await Promise.all(saved.map(async ({ id, project, heartbeats }) => (await this.subscriber.missed(id, heartbeats))
      .map(miss => ({ ...miss, connectionId: id, project }))))).flat()
  }

  async list(project?: string): Promise<MqttConnection[]> {
    return Promise.all((await (await this.open()).find({ where: project === undefined ? {} : { project }, orderBy: [['project', 'asc'], ['url', 'asc']] }))
      .map(stored => this.view(stored)))
  }

  /** The password left empty keeps the saved one, as long as broker and username stay the same. */
  private async resolve(input: z.infer<typeof target>) {
    const url = brokerUrl(input.url)
    const username = input.username ?? ''
    const previous = input.id ? await (await this.open()).get({ id: input.id }) : undefined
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
    const { url, username, password, topics } = await this.resolve(input.data)
    return { checkedAt: await probe(url, username, password, topics) }
  }

  async save(raw: unknown): Promise<MqttConnection> {
    const input = configuration.safeParse(raw)
    if (!input.success) throw new SettingsError(400, 'Enter a project ID, a valid broker URL and at least one valid topic filter.')
    const { url, username, password, previous, topics, heartbeats } = await this.resolve(input.data)
    const { project } = input.data
    const checkedAt = await probe(url, username, password, topics)
    const record: Stored = { id: previous?.id ?? randomUUID(), project, url, username, password, topics, checkedAt, heartbeats }
    const taken = new SettingsError(409, 'This broker and user are already connected to that project.')
    // A new connection relies on the unique (project, url, username): of two concurrent saves, one insert wins.
    await this.store.transaction(async (store) => {
      const collection = await connections(store)
      if (!previous) {
        if (!await collection.insert(record)) throw taken
        return
      }
      const [collision] = await collection.find({ where: { project, url, username }, limit: 1 })
      if (collision && collision.id !== previous.id) throw taken
      const { id: _id, ...changes } = record
      await collection.update({ id: previous.id }, changes)
    })
    if (this.syncing) this.subscriber.connect(record)
    return await this.view(record)
  }
}
