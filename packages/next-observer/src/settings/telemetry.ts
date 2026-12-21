import type { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'
import type { Env } from '../agents/model.js'
import { MemoryMetricStorage } from '../collector/metric-storage.js'
import type { MetricStorageAdapter } from '../collector/metric-types.js'
import type { StorageAdapter } from '../collector/types.js'
import type { TelemetrySettingsView } from './types.js'
import { SettingsError } from './ai.js'

const destination = z.discriminatedUnion('backend', [
  z.object({ backend: z.literal('sqlite') }).strict(),
  z.object({ backend: z.literal('postgres'), url: z.string().trim().min(1).max(8192) }).strict(),
  z.object({
    backend: z.literal('clickhouse'), url: z.string().trim().min(1).max(8192),
    database: z.string().trim().min(1).max(100).optional(),
    username: z.string().trim().max(512).optional(), password: z.string().max(4096).optional(),
  }).strict(),
])
const request = z.object({ target: destination, migrate: z.boolean() }).strict()
type Destination = z.infer<typeof destination>
type Connection = {
  storage: StorageAdapter
  metrics: MetricStorageAdapter
  close(): void | Promise<void>
}

export function telemetryFromEnv(env: Env): Destination | undefined {
  const ch = env.OBSERVE_CLICKHOUSE_URL?.trim()
  const pg = env.OBSERVE_POSTGRES_URL?.trim()
  if (pg && ch) throw new Error('Choose one telemetry backend: OBSERVE_CLICKHOUSE_URL or OBSERVE_POSTGRES_URL.')
  if (pg) return { backend: 'postgres', url: pg }
  if (ch) return { backend: 'clickhouse', url: ch, database: env.OBSERVE_CLICKHOUSE_DATABASE, username: env.OBSERVE_CLICKHOUSE_USER, password: env.OBSERVE_CLICKHOUSE_PASSWORD }
}

export async function connectTelemetry(target: Destination, sqlitePath?: string, retentionDays?: number, migration = false): Promise<Connection> {
  if (target.backend === 'postgres') {
    const { PostgresStorage } = await import('../collector/postgres-storage.js')
    const storage = await PostgresStorage.connect({ url: target.url, retentionDays, migration })
    return { storage, metrics: storage.metrics, close: () => storage.close() }
  }
  if (target.backend === 'clickhouse') {
    const { ClickHouseStorage } = await import('../collector/clickhouse-storage.js')
    const storage = await ClickHouseStorage.connect({ ...target, retentionDays })
    return { storage, metrics: storage.metrics, close: () => storage.close() }
  }
  if (!sqlitePath) throw new Error('Configure a local trace database first.')
  const { SqliteStorage } = await import('../collector/sqlite-storage.js')
  const storage = new SqliteStorage(sqlitePath, { retentionDays })
  return { storage, metrics: new MemoryMetricStorage(), close: () => storage.close() }
}

export class TelemetrySettings {
  static async open(db: DatabaseSync, env: Env, sqlitePath?: string, retentionDays?: number) {
    db.exec('CREATE TABLE IF NOT EXISTS telemetry_settings (id INTEGER PRIMARY KEY CHECK(id = 1), value TEXT NOT NULL)')
    const saved = db.prepare('SELECT value FROM telemetry_settings WHERE id = 1').get()
    const active = saved ? destination.parse(JSON.parse(String(saved.value))) : telemetryFromEnv(env) ?? { backend: 'sqlite' }
    const connection = await connectTelemetry(active, sqlitePath, retentionDays).catch(() => {
      throw new SettingsError(503, 'Could not open the configured telemetry database. Check its address and credentials.')
    })
    return new TelemetrySettings(db, active, Boolean(saved), connection, sqlitePath, retentionDays)
  }

  private busy = false
  private closed = false
  private readonly pending = new Map<Connection, Set<Promise<unknown>>>()
  private readonly retired = new Set<Promise<void>>()

  private constructor(
    private readonly db: DatabaseSync,
    private active: Destination,
    private configured: boolean,
    private connection: Connection,
    private readonly sqlitePath?: string,
    private readonly retentionDays?: number,
  ) {}

  view(): TelemetrySettingsView {
    return { active: this.active.backend, configured: this.configured, busy: this.busy, sqliteAvailable: Boolean(this.sqlitePath), canMigrate: Boolean(this.sqlitePath && this.active.backend === 'sqlite') }
  }

  // Acquire on invocation, including for methods destructured by callers. In-flight reads complete on their old connection.
  private delegate<T extends object>(part: 'storage' | 'metrics', writes: ReadonlySet<PropertyKey>): T {
    return new Proxy({}, {
      get: (_target, key) => {
        if (typeof Reflect.get(this.connection[part], key) !== 'function') return undefined
        return (...args: unknown[]) => {
          if (this.closed || (this.busy && writes.has(key))) throw new SettingsError(503, 'Telemetry database maintenance is in progress. Retry shortly.')
          const connection = this.connection
          const adapter = connection[part]
          const fn = Reflect.get(adapter, key)
          const result = Reflect.apply(fn, adapter, args)
          if (result instanceof Promise) {
            let operations = this.pending.get(connection)
            if (!operations) this.pending.set(connection, operations = new Set())
            operations.add(result)
            const done = () => { operations.delete(result); if (!operations.size) this.pending.delete(connection) }
            void result.then(done, done)
          }
          return result
        }
      },
    }) as T
  }

  readonly storage = this.delegate<StorageAdapter>('storage', new Set(['insertSpans', 'insertSpansOnce']))
  readonly metrics = this.delegate<MetricStorageAdapter>('metrics', new Set(['insertMetrics']))

  async change(raw: unknown): Promise<TelemetrySettingsView> {
    if (this.busy || this.closed) throw new SettingsError(409, 'Another telemetry database update is in progress.')
    const result = request.safeParse(raw)
    if (!result.success) throw new SettingsError(400, 'Enter a destination database and migration mode.')
    const { target, migrate } = result.data
    if (target.backend === 'sqlite' && !this.sqlitePath) throw new SettingsError(400, 'Configure a local trace database first.')
    if (migrate && (!this.view().canMigrate || target.backend === 'sqlite')) {
      throw new SettingsError(400, 'Telemetry migration is available from local SQLite to PostgreSQL or ClickHouse.')
    }
    if (target.backend !== 'sqlite') {
      let url: URL
      try { url = new URL(target.url) } catch { throw new SettingsError(400, 'Enter a valid database URL.') }
      const schemes = target.backend === 'postgres' ? ['postgres:', 'postgresql:'] : ['http:', 'https:']
      if (!schemes.includes(url.protocol)) throw new SettingsError(400, 'The URL scheme does not match the database.')
    }
    this.busy = true
    let next: Connection | undefined
    try {
      await Promise.allSettled([...this.pending.get(this.connection) ?? []])
      next = await connectTelemetry(target, this.sqlitePath, this.retentionDays, migrate)
        .catch(() => { throw new SettingsError(422, 'Could not initialize the destination database. Check the URL, credentials and database permissions.') })
      if (migrate && this.sqlitePath) {
        const { copySqliteTraces } = await import('../collector/migrate-traces.js')
        await copySqliteTraces(this.sqlitePath, this.retentionDays, next.storage).catch(() => {
          throw new SettingsError(422, 'Could not copy the SQLite traces. Check destination permissions and trace retention before retrying.')
        })
        try {
          let offset: number | null = 0
          do {
            const page = await this.connection.metrics.queryMetrics({ limit: 400, offset })
            await next.metrics.insertMetrics(page.points)
            offset = page.nextOffset
          } while (offset !== null)
        } catch {
          throw new SettingsError(422, 'Could not copy the recorded metrics. Check the destination database before retrying.')
        }
        if (target.backend === 'postgres') {
          const migrated = next
          next = undefined
          await migrated.close()
          next = await connectTelemetry(target, this.sqlitePath, this.retentionDays)
            .catch(() => { throw new SettingsError(422, 'The traces were copied, but Observer could not reopen the destination database.') })
        }
      }
      if (this.closed) throw new SettingsError(503, 'Observer is shutting down.')
      this.db.prepare('INSERT OR REPLACE INTO telemetry_settings (id, value) VALUES (1, ?)').run(JSON.stringify(target))
      const previous = this.connection
      this.active = target
      this.configured = true
      this.connection = next
      next = undefined
      const retire = Promise.allSettled([...this.pending.get(previous) ?? []]).then(() => previous.close()).catch(() => {
        console.warn('[next-observer] could not close the previous telemetry database connection')
      })
      this.retired.add(retire)
      void retire.then(() => this.retired.delete(retire))
    } finally {
      try { await next?.close() } finally { this.busy = false }
    }
    return this.view()
  }

  async close() {
    this.closed = true
    await Promise.allSettled([...this.retired, ...this.pending.get(this.connection) ?? []])
    await this.connection.close()
  }
}
