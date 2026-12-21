// StorageAdapter on disk: the same answers as MemoryStorage, but spans outlive a restart and are kept by age (days)
// rather than by count. node:sqlite, so nothing to install or run beside the observer. Every query goes through this
// class — the schema is flat (one row per span, the full span as JSON beside the columns queries filter on), so another
// store (ClickHouse) is a second implementation of the same adapter, checked by the same contract tests.
import { DatabaseSync, type StatementSync } from 'node:sqlite'
import { Worker } from 'node:worker_threads'
import { computeOverview, type Overview, type OverviewQuery } from './overview.js'
import type {
  NormalizedSpan,
  OperationFilter,
  OperationStats,
  SeriesFilter,
  SeriesPoint,
  ServiceInfo,
  SpanFilter,
  StorageAdapter,
  TraceFilter,
  TraceSummary,
} from './types.js'
import { isFrameworkSpan } from './framework.js'
import { firstRequestKey, nameMatches, operationKey, operationStats, seriesOf, summarize, waterfall, type StatSpan } from './span-aggregates.js'

export interface SqliteStorageOptions {
  /** Spans of traces that ended longer ago than this are deleted. Default 14 days. */
  retentionDays?: number
  /** Clock for retention; tests pass their own. */
  now?: () => number
}

const DAY_MS = 86_400_000
/** Retention runs on insert at most this often — deleting is not worth doing on every batch. */
const PRUNE_EVERY_MS = 60_000

type FirstRequest = { traceId: string; spanId: string; startTimeMs: number }
type StatRow = StatSpan & { traceId: string; spanId: string; firstKey: string | null }

export class SqliteStorage implements StorageAdapter {
  private readonly db: DatabaseSync
  private readonly retentionMs: number
  private readonly now: () => number
  // Earliest server span per (service, instance, route), as MemoryStorage keeps it: never pruned, so a later request is
  // not taken for a cold start once the first one aged out. Mirrored in memory because isColdStart is synchronous.
  private readonly firstRequests = new Map<string, FirstRequest>()
  private evicted: boolean
  private spanCount: number
  private lastPruneMs = 0
  private readonly insertSpan: StatementSync
  private readonly touchTrace: StatementSync
  private readonly saveFirstRequest: StatementSync
  private overviewQueue: Promise<void> = Promise.resolve()
  private overviewWorker?: Worker
  private closed = false

  constructor(private readonly path: string, options: SqliteStorageOptions = {}) {
    const days = options.retentionDays ?? 14
    if (!(days > 0)) throw new Error('trace retention must be a positive number of days')
    this.retentionMs = days * DAY_MS
    this.now = options.now ?? Date.now
    this.db = new DatabaseSync(path)
    this.db.function('trace_contains', { deterministic: true }, (value, query) => (
      typeof value === 'string' && typeof query === 'string' && nameMatches(value, query)
    ) ? 1 : 0)
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;
      PRAGMA busy_timeout = 2000;
      CREATE TABLE IF NOT EXISTS spans (
        seq INTEGER PRIMARY KEY,
        trace_id TEXT NOT NULL, span_id TEXT NOT NULL,
        service TEXT NOT NULL, service_version TEXT, name TEXT NOT NULL, kind TEXT NOT NULL, status TEXT NOT NULL,
        start_ms REAL NOT NULL, duration_ms REAL NOT NULL,
        framework INTEGER NOT NULL, first_key TEXT,
        body TEXT NOT NULL,
        UNIQUE (trace_id, span_id)
      );
      CREATE INDEX IF NOT EXISTS spans_start ON spans(start_ms);
      CREATE INDEX IF NOT EXISTS spans_operation ON spans(service, name);
      -- Covers getServices: counts, first appearance (seq is the rowid) and last span time per version, without the table.
      CREATE INDEX IF NOT EXISTS spans_version ON spans(service, service_version, start_ms);
      CREATE TABLE IF NOT EXISTS traces (trace_id TEXT PRIMARY KEY, start_ms REAL NOT NULL, end_ms REAL NOT NULL);
      CREATE INDEX IF NOT EXISTS traces_start ON traces(start_ms);
      CREATE INDEX IF NOT EXISTS traces_page ON traces(start_ms DESC, trace_id DESC);
      CREATE INDEX IF NOT EXISTS traces_end ON traces(end_ms);
      CREATE TABLE IF NOT EXISTS first_requests (key TEXT PRIMARY KEY, trace_id TEXT NOT NULL, span_id TEXT NOT NULL, start_ms REAL NOT NULL);
      CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      INSERT OR IGNORE INTO meta (key, value) VALUES ('schema', '1');
    `)
    const schema = (this.db.prepare(`SELECT value FROM meta WHERE key = 'schema'`).get() as { value: string }).value
    if (schema !== '1') throw new Error(`trace database ${path} has schema ${schema}; this next-observer reads schema 1`)
    this.evicted = !!this.db.prepare(`SELECT 1 FROM meta WHERE key = 'evicted'`).get()
    this.spanCount = Number((this.db.prepare(`SELECT count(*) AS n FROM spans`).get() as { n: number }).n)
    for (const row of this.db.prepare(`SELECT key, trace_id, span_id, start_ms FROM first_requests`).all()) {
      this.firstRequests.set(row.key as string, { traceId: row.trace_id as string, spanId: row.span_id as string, startTimeMs: row.start_ms as number })
    }
    this.insertSpan = this.db.prepare(`INSERT OR IGNORE INTO spans
      (trace_id, span_id, service, service_version, name, kind, status, start_ms, duration_ms, framework, first_key, body)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    this.touchTrace = this.db.prepare(`INSERT INTO traces (trace_id, start_ms, end_ms) VALUES (?, ?, ?)
      ON CONFLICT (trace_id) DO UPDATE SET start_ms = min(start_ms, excluded.start_ms), end_ms = max(end_ms, excluded.end_ms)`)
    this.saveFirstRequest = this.db.prepare(`INSERT INTO first_requests (key, trace_id, span_id, start_ms) VALUES (?, ?, ?, ?)
      ON CONFLICT (key) DO UPDATE SET trace_id = excluded.trace_id, span_id = excluded.span_id, start_ms = excluded.start_ms`)
    this.prune()
  }

  close(): void {
    this.closed = true
    void this.overviewWorker?.terminate()
    this.db.close()
  }

  async insertSpans(spans: NormalizedSpan[]): Promise<void> {
    await this.insertSpansOnce(spans)
  }

  /** First stored value wins; one transaction per batch, synchronous, so concurrent batches cannot interleave. */
  async insertSpansOnce(spans: NormalizedSpan[]): Promise<NormalizedSpan[]> {
    const inserted: NormalizedSpan[] = []
    this.db.exec('BEGIN')
    try {
      for (const span of spans) {
        const key = firstRequestKey(span) ?? null
        const { changes } = this.insertSpan.run(span.traceId, span.spanId, span.service, span.serviceVersion, span.name, span.kind,
          span.status, span.startTimeMs, span.durationMs, isFrameworkSpan(span) ? 1 : 0, key, JSON.stringify(span))
        if (!changes) continue
        inserted.push(span)
        this.touchTrace.run(span.traceId, span.startTimeMs, span.startTimeMs + span.durationMs)
        if (key) {
          const first = this.firstRequests.get(key)
          // Batches arrive out of order: an earlier request replaces the one seen first.
          if (!first || span.startTimeMs < first.startTimeMs) {
            this.firstRequests.set(key, { traceId: span.traceId, spanId: span.spanId, startTimeMs: span.startTimeMs })
            this.saveFirstRequest.run(key, span.traceId, span.spanId, span.startTimeMs)
          }
        }
      }
      this.db.exec('COMMIT')
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
    this.spanCount += inserted.length
    if (this.now() - this.lastPruneMs >= PRUNE_EVERY_MS) this.prune()
    return inserted
  }

  /** Deletes traces that ended before the retention window; returns how many spans went. */
  prune(): number {
    const nowMs = this.now()
    this.lastPruneMs = nowMs
    const cutoff = nowMs - this.retentionMs
    this.db.exec('BEGIN')
    try {
      const { changes } = this.db.prepare(`DELETE FROM spans WHERE trace_id IN (SELECT trace_id FROM traces WHERE end_ms < ?)`).run(cutoff)
      this.db.prepare(`DELETE FROM traces WHERE end_ms < ?`).run(cutoff)
      if (changes) this.db.prepare(`INSERT OR IGNORE INTO meta (key, value) VALUES ('evicted', '1')`).run()
      this.db.exec('COMMIT')
      this.spanCount -= Number(changes)
      if (changes) this.evicted = true
      return Number(changes)
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  async queryTraces(filter: TraceFilter = {}): Promise<TraceSummary[]> {
    // Each EXISTS looks at one trace: the unary + keeps SQLite on the (trace_id, span_id) index instead of scanning every
    // span of a service (or every error) once per trace.
    const where: string[] = []
    const params: (string | number)[] = []
    if (filter.fromMs !== undefined) { where.push('t.start_ms >= ?'); params.push(filter.fromMs) }
    if (filter.toMs !== undefined) { where.push('t.start_ms <= ?'); params.push(filter.toMs) }
    if (filter.before) { where.push('(t.start_ms, t.trace_id) < (?, ?)'); params.push(filter.before.startTimeMs, filter.before.traceId) }
    if (filter.service) { where.push('EXISTS (SELECT 1 FROM spans s WHERE s.trace_id = t.trace_id AND +s.service = ?)'); params.push(filter.service) }
    if (filter.operation) {
      where.push(`EXISTS (SELECT 1 FROM spans s WHERE s.trace_id = t.trace_id AND ${filter.exactOperation ? '+s.name = ?' : 'trace_contains(s.name, ?)'})`)
      params.push(filter.operation)
    }
    if (filter.hasError !== undefined) {
      where.push(`${filter.hasError ? '' : 'NOT '}EXISTS (SELECT 1 FROM spans s WHERE s.trace_id = t.trace_id AND +s.status = 'error')`)
    }
    const sql = `SELECT t.trace_id FROM traces t ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY t.start_ms DESC, t.trace_id DESC`
    const limit = filter.limit ?? 50
    const result: TraceSummary[] = []
    if (limit <= 0) return result
    for (const row of this.db.prepare(sql).iterate(...params)) {
      const traceId = row.trace_id as string
      if (filter.keep && !filter.keep(traceId)) continue
      const spans = this.traceSpans(traceId)
      if (spans.length === 0) continue
      const summary = summarize(traceId, spans)
      if (filter.minDurationMs !== undefined && summary.durationMs < filter.minDurationMs) continue
      if (spans.some((s) => this.isColdStart(s))) summary.coldStart = true
      result.push(summary)
      if (result.length >= limit) break
    }
    return result
  }

  async getTrace(traceId: string): Promise<NormalizedSpan[]> {
    return waterfall(this.traceSpans(traceId))
  }

  private traceSpans(traceId: string): NormalizedSpan[] {
    return this.db.prepare(`SELECT body FROM spans WHERE trace_id = ? ORDER BY seq`).all(traceId)
      .map((row) => JSON.parse(row.body as string) as NormalizedSpan)
  }

  async getOperationStats(filter: OperationFilter = {}): Promise<OperationStats[]> {
    const { where, params } = spanWhere(filter)
    const rows = this.db.prepare(`SELECT trace_id, span_id, service, service_version, name, status, duration_ms, first_key
      FROM spans ${where} ORDER BY seq`).all(...params)
    const groups = new Map<string, StatRow[]>()
    for (const row of rows) {
      const span: StatRow = {
        traceId: row.trace_id as string, spanId: row.span_id as string, service: row.service as string,
        serviceVersion: row.service_version as string | null, name: row.name as string,
        status: row.status as StatRow['status'], durationMs: row.duration_ms as number, firstKey: row.first_key as string | null,
      }
      const key = operationKey(span, filter.byVersion)
      const group = groups.get(key)
      if (group) group.push(span)
      else groups.set(key, [span])
    }
    return operationStats(groups.values(), filter, (s) => this.isFirst(s.firstKey, s.traceId, s.spanId))
  }

  async getOperationSeries(filter: SeriesFilter): Promise<SeriesPoint[]> {
    // The time window narrows this down first; the name is then compared exactly.
    const rows = this.db.prepare(`SELECT start_ms, duration_ms, status, service_version FROM spans INDEXED BY spans_start
      WHERE start_ms >= ? AND start_ms < ? AND name = ? AND (? IS NULL OR service = ?)`).all(filter.fromMs, filter.toMs, filter.operation, filter.service ?? null, filter.service ?? null)
    return seriesOf(rows.map((r) => ({ startTimeMs: r.start_ms as number, durationMs: r.duration_ms as number, status: r.status as NormalizedSpan['status'], serviceVersion: r.service_version as string | null })), filter)
  }

  async getOverview(query: OverviewQuery): Promise<Overview> {
    if (this.path === ':memory:' || this.path === '') {
      const spans = await this.querySpans({ fromMs: query.nowMs - 2 * query.windowMs, toMs: query.nowMs,
        service: query.service, kind: 'server', limit: Number.MAX_SAFE_INTEGER })
      return computeOverview(spans, { ...query, isColdStart: (span) => this.isColdStart(span) })
    }

    // One read-only worker at a time leaves the collector responsive while a long window reads SQLite.
    const result = this.overviewQueue.then(() => {
      if (this.closed) throw new Error('The trace database is closed.')
      return new Promise<Overview>((resolve, reject) => {
        const worker = new Worker(new URL('./sqlite-overview-worker.js', import.meta.url), { workerData: { path: this.path, query } })
        this.overviewWorker = worker
        worker.once('message', resolve)
        worker.once('error', reject)
        worker.once('exit', (code) => {
          if (this.overviewWorker === worker) this.overviewWorker = undefined
          reject(new Error(`The Overview worker exited before returning a result (${code}).`))
        })
      })
    })
    this.overviewQueue = result.then(() => {}, () => {})
    return result
  }

  async querySpans(filter: SpanFilter = {}): Promise<NormalizedSpan[]> {
    const { where, params } = spanWhere(filter)
    return this.db.prepare(`SELECT body FROM spans ${where} ORDER BY seq DESC LIMIT ?`).all(...params, filter.limit ?? 100)
      .map((row) => JSON.parse(row.body as string) as NormalizedSpan)
  }

  isHistoryComplete(): boolean {
    return !this.evicted
  }

  isColdStart(span: NormalizedSpan): boolean {
    return this.isFirst(firstRequestKey(span) ?? null, span.traceId, span.spanId)
  }

  private isFirst(key: string | null, traceId: string, spanId: string): boolean {
    if (!key) return false
    const first = this.firstRequests.get(key)
    return first !== undefined && first.traceId === traceId && first.spanId === spanId
  }

  async getServices(): Promise<ServiceInfo[]> {
    const rows = this.db.prepare(`SELECT service, service_version, count(*) AS n, max(start_ms) AS last, min(seq) AS first
      FROM spans GROUP BY service, service_version ORDER BY first`).all()
    const services = new Map<string, ServiceInfo>()
    for (const row of rows) {
      const name = row.service as string
      const info = services.get(name) ?? { name, versions: [], spanCount: 0, lastSeenMs: 0, versionLastSeenMs: {} }
      info.spanCount += Number(row.n)
      info.lastSeenMs = Math.max(info.lastSeenMs, row.last as number)
      const version = row.service_version as string | null
      if (version) {
        info.versions.push(version)
        info.versionLastSeenMs[version] = row.last as number
      }
      services.set(name, info)
    }
    return [...services.values()].sort((a, b) => a.name.localeCompare(b.name))
  }

  async count(): Promise<number> {
    return this.spanCount
  }
}

// A time window is what narrows these queries down; left to itself, SQLite can prefer walking the per-service index.
function spanWhere(filter: SpanFilter & OperationFilter): { where: string; params: (string | number)[] } {
  const clauses: string[] = []
  const params: (string | number)[] = []
  if (filter.service) { clauses.push('service = ?'); params.push(filter.service) }
  if (filter.operation) { clauses.push('trace_contains(name, ?)'); params.push(filter.operation) }
  if (filter.hideFramework) clauses.push('framework = 0')
  if ('kind' in filter && filter.kind !== undefined) { clauses.push('kind = ?'); params.push(filter.kind) }
  if (filter.status) { clauses.push('status = ?'); params.push(filter.status) }
  if (filter.fromMs !== undefined) { clauses.push('start_ms >= ?'); params.push(filter.fromMs) }
  if (filter.toMs !== undefined) { clauses.push('start_ms <= ?'); params.push(filter.toMs) }
  const index = filter.fromMs !== undefined || filter.toMs !== undefined ? 'INDEXED BY spans_start ' : ''
  return { where: index + (clauses.length ? 'WHERE ' + clauses.join(' AND ') : ''), params }
}
