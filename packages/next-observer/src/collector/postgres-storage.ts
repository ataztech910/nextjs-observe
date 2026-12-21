import { Pool } from 'pg'
import { isFrameworkSpan } from './framework.js'
import { statusClass, type Overview, type OverviewQuery } from './overview.js'
import { PostgresMetrics } from './postgres-metrics.js'
import { postgresOverview } from './postgres-overview.js'
import { PgParameters, postgresTransaction } from './postgres-query.js'
import { POSTGRES_TELEMETRY_SCHEMA } from './postgres-schema.js'
import { firstRequestKey, operationKey, operationStats, seriesOf, summarize, waterfall, type StatSpan } from './span-aggregates.js'
import type { NormalizedSpan, OperationFilter, OperationStats, SeriesFilter, SeriesPoint, ServiceInfo, SpanFilter, StorageAdapter, TraceFilter, TraceSummary } from './types.js'

const DAY_MS = 86_400_000
const PRUNE_EVERY_MS = 60_000
const SPANS = 'observer_telemetry.spans'
const TRACES = 'observer_telemetry.traces'
const FIRST = 'observer_telemetry.first_requests'

export interface PostgresStorageOptions {
  url: string
  retentionDays?: number
  /** Append historical data without pruning other traces in the supplied database. */
  migration?: boolean
}

interface FirstRequest {
  first_key: string
  trace_id: string
  span_id: string
  start_ms: number
}

type SpanRow = FirstRequest & {
  service: string
  service_version: string | null
  name: string
  kind: NormalizedSpan['kind']
  status: NormalizedSpan['status']
  request_status: ReturnType<typeof statusClass>
  duration_ms: number
  framework: boolean
  body: NormalizedSpan
}

function spanFilter(filter: SpanFilter, params: PgParameters): string {
  const conditions: string[] = []
  if (filter.service) conditions.push(`service = ${params.add(filter.service)}`)
  if (filter.operation) conditions.push(`strpos(lower(name), lower(${params.add(filter.operation)})) > 0`)
  if (filter.kind) conditions.push(`kind = ${params.add(filter.kind)}`)
  if (filter.status) conditions.push(`status = ${params.add(filter.status)}`)
  if (filter.hideFramework) conditions.push('NOT framework')
  if (filter.fromMs !== undefined) conditions.push(`start_ms >= ${params.add(filter.fromMs)}`)
  if (filter.toMs !== undefined) conditions.push(`start_ms <= ${params.add(filter.toMs)}`)
  return conditions.length ? 'WHERE ' + conditions.join(' AND ') : ''
}

export class PostgresStorage implements StorageAdapter {
  readonly metrics: PostgresMetrics
  private readonly firstRequests = new Map<string, FirstRequest>()
  private lostHistory = false
  private writes = Promise.resolve()
  private nextPrune = 0

  private constructor(private readonly pool: Pool, private readonly retentionMs: number) {
    this.metrics = new PostgresMetrics(pool, retentionMs)
  }

  static async connect({ url, retentionDays = 14, migration = false }: PostgresStorageOptions): Promise<PostgresStorage> {
    let endpoint: URL
    try { endpoint = new URL(url) } catch { throw new Error('OBSERVE_POSTGRES_URL must be a PostgreSQL connection URL.') }
    if (!['postgres:', 'postgresql:'].includes(endpoint.protocol)) throw new Error('OBSERVE_POSTGRES_URL must be a PostgreSQL connection URL.')
    if (!Number.isSafeInteger(retentionDays) || retentionDays < 1) throw new Error('PostgreSQL trace retention must be a positive whole number of days.')
    const pool = new Pool({ connectionString: endpoint.toString(), max: 8, connectionTimeoutMillis: 10_000, statement_timeout: 60_000 })
    pool.on('error', () => console.warn('[next-observer] PostgreSQL closed an idle connection.'))
    const storage = new PostgresStorage(pool, retentionDays * DAY_MS)
    try {
      await postgresTransaction(pool, async (client) => {
        await client.query('SELECT pg_advisory_xact_lock(1280195315, 1)')
        await client.query(POSTGRES_TELEMETRY_SCHEMA)
      })
      const first = await pool.query<FirstRequest>(`SELECT first_key, trace_id, span_id, start_ms FROM ${FIRST}`)
      storage.rememberFirst(first.rows)
      storage.lostHistory = (await pool.query("SELECT 1 FROM observer_telemetry.metadata WHERE key = 'trace_retention'")).rowCount !== 0
      if (migration) storage.nextPrune = Infinity
      else await storage.prune()
      return storage
    } catch (error) {
      await pool.end()
      throw error
    }
  }

  private rememberFirst(rows: FirstRequest[]): void {
    for (const row of rows) this.firstRequests.set(row.first_key, row)
  }

  private async prune(): Promise<void> {
    const now = Date.now()
    this.nextPrune = now + PRUNE_EVERY_MS
    const removed = await postgresTransaction(this.pool, async (client) => {
      const result = await client.query(`DELETE FROM ${TRACES} WHERE end_ms < $1`, [now - this.retentionMs])
      if (result.rowCount) await client.query("INSERT INTO observer_telemetry.metadata VALUES ('trace_retention') ON CONFLICT DO NOTHING")
      return result.rowCount ?? 0
    })
    if (removed > 0) this.lostHistory = true
  }

  async insertSpans(spans: NormalizedSpan[]): Promise<void> {
    await this.insertSpansOnce(spans)
  }

  async insertSpansOnce(spans: NormalizedSpan[]): Promise<NormalizedSpan[]> {
    if (!spans.length) return []
    const result = this.writes.then(() => this.insert(spans))
    this.writes = result.then(() => undefined, () => undefined)
    return result
  }

  private async insert(spans: NormalizedSpan[]): Promise<NormalizedSpan[]> {
    const input = spans.map((span) => ({
      trace_id: span.traceId, span_id: span.spanId, service: span.service, service_version: span.serviceVersion, name: span.name,
      kind: span.kind, status: span.status, request_status: statusClass(span), start_ms: span.startTimeMs, duration_ms: span.durationMs,
      framework: isFrameworkSpan(span), first_key: firstRequestKey(span) ?? null, body: span,
    }))
    // Insert and maintain the trace index in one transaction. Duplicate spans cannot change either table.
    const committed = await postgresTransaction(this.pool, async (client) => {
      const inserted = await client.query<SpanRow & { seq: string }>(`
        INSERT INTO ${SPANS} (trace_id, span_id, service, service_version, name, kind, status, request_status,
          start_ms, duration_ms, framework, first_key, body)
        SELECT trace_id, span_id, service, service_version, name, kind, status, request_status,
          start_ms, duration_ms, framework, first_key, body
        FROM jsonb_to_recordset($1::jsonb) AS p(trace_id text, span_id text, service text, service_version text,
          name text, kind text, status text, request_status text, start_ms float8, duration_ms float8,
          framework boolean, first_key text, body jsonb)
        ON CONFLICT (trace_id, span_id) DO NOTHING RETURNING trace_id, span_id, first_key, start_ms, duration_ms, body, seq`,
      [JSON.stringify(input)])
      if (inserted.rows.length === 0) return { spans: [], first: [] }
      const keys = inserted.rows.map(({ trace_id, span_id, first_key, start_ms, duration_ms, seq }) =>
        ({ trace_id, span_id, first_key, start_ms, duration_ms, seq }))
      const batch = JSON.stringify(keys)
      await client.query(`
        INSERT INTO ${TRACES} (trace_id, start_ms, end_ms)
        SELECT trace_id, min(start_ms), max(start_ms + duration_ms)
        FROM jsonb_to_recordset($1::jsonb) AS p(trace_id text, start_ms float8, duration_ms float8)
        GROUP BY trace_id ORDER BY trace_id
        ON CONFLICT (trace_id) DO UPDATE SET start_ms = least(${TRACES}.start_ms, excluded.start_ms),
          end_ms = greatest(${TRACES}.end_ms, excluded.end_ms)`, [batch])
      const first = await client.query<FirstRequest>(`
        INSERT INTO ${FIRST} (first_key, trace_id, span_id, start_ms)
        SELECT DISTINCT ON (first_key) first_key, trace_id, span_id, start_ms
        FROM jsonb_to_recordset($1::jsonb) AS p(first_key text, trace_id text, span_id text, start_ms float8, seq bigint)
        WHERE first_key IS NOT NULL ORDER BY first_key, start_ms, seq
        ON CONFLICT (first_key) DO UPDATE SET trace_id = excluded.trace_id, span_id = excluded.span_id, start_ms = excluded.start_ms
        WHERE excluded.start_ms < ${FIRST}.start_ms
        RETURNING first_key, trace_id, span_id, start_ms`, [batch])
      return { spans: inserted.rows.map(({ body }) => body), first: first.rows }
    })
    this.rememberFirst(committed.first)
    if (Date.now() >= this.nextPrune) await this.prune()
    return committed.spans
  }

  async queryTraces(filter: TraceFilter = {}): Promise<TraceSummary[]> {
    const limit = filter.limit ?? 50
    const result: TraceSummary[] = []
    let before = filter.before
    while (result.length < limit) {
      const params = new PgParameters()
      const conditions: string[] = []
      if (filter.fromMs !== undefined) conditions.push(`t.start_ms >= ${params.add(filter.fromMs)}`)
      if (filter.toMs !== undefined) conditions.push(`t.start_ms <= ${params.add(filter.toMs)}`)
      if (before) conditions.push(`(t.start_ms, t.trace_id) < (${params.add(before.startTimeMs)}, ${params.add(before.traceId)})`)
      if (filter.minDurationMs !== undefined) conditions.push(`t.end_ms - t.start_ms >= ${params.add(filter.minDurationMs)}`)
      if (filter.service) conditions.push(`EXISTS (SELECT 1 FROM ${SPANS} s WHERE s.trace_id = t.trace_id AND s.service = ${params.add(filter.service)})`)
      if (filter.operation) {
        const name = params.add(filter.operation)
        const match = filter.exactOperation ? `s.name = ${name}` : `strpos(lower(s.name), lower(${name})) > 0`
        conditions.push(`EXISTS (SELECT 1 FROM ${SPANS} s WHERE s.trace_id = t.trace_id AND ${match})`)
      }
      if (filter.hasError !== undefined) conditions.push(`${filter.hasError ? '' : 'NOT '}EXISTS (SELECT 1 FROM ${SPANS} s WHERE s.trace_id = t.trace_id AND s.status = 'error')`)
      const pageSize = Math.min(250, Math.max(50, (limit - result.length) * 2))
      const where = conditions.length ? 'WHERE ' + conditions.join(' AND ') : ''
      const { rows } = await this.pool.query<{ trace_id: string; start_ms: number }>(`
        SELECT trace_id, start_ms FROM ${TRACES} t ${where}
        ORDER BY start_ms DESC, trace_id DESC LIMIT ${params.add(pageSize)}`, params.values)
      const wanted = rows.map((row) => row.trace_id).filter((id) => !filter.keep || filter.keep(id)).slice(0, limit - result.length)
      if (wanted.length) {
        const { rows: matched } = await this.pool.query<Pick<SpanRow, 'trace_id' | 'body'>>(
          `SELECT trace_id, body FROM ${SPANS} WHERE trace_id = ANY($1::text[]) ORDER BY seq`, [wanted])
        const byTrace = new Map<string, NormalizedSpan[]>()
        for (const { trace_id, body } of matched) {
          const list = byTrace.get(trace_id)
          if (list) list.push(body)
          else byTrace.set(trace_id, [body])
        }
        for (const id of wanted) {
          const spans = byTrace.get(id)
          if (!spans?.length) continue
          const summary = summarize(id, spans)
          if (spans.some((span) => this.isColdStart(span))) summary.coldStart = true
          result.push(summary)
        }
      }
      const cursor = rows.at(-1)
      if (!cursor || rows.length < pageSize) break
      before = { traceId: cursor.trace_id, startTimeMs: cursor.start_ms }
    }
    return result
  }

  async getTrace(traceId: string): Promise<NormalizedSpan[]> {
    const { rows } = await this.pool.query<Pick<SpanRow, 'body'>>(`SELECT body FROM ${SPANS} WHERE trace_id = $1 ORDER BY seq`, [traceId])
    return waterfall(rows.map(({ body }) => body))
  }

  async getOperationStats(filter: OperationFilter = {}): Promise<OperationStats[]> {
    const params = new PgParameters()
    const where = spanFilter(filter, params)
    const { rows } = await this.pool.query<Pick<SpanRow, 'trace_id' | 'span_id' | 'service' | 'service_version' | 'name' | 'status' | 'duration_ms' | 'first_key'>>(`
      SELECT trace_id, span_id, service, service_version, name, status, duration_ms, first_key FROM ${SPANS} ${where} ORDER BY seq`, params.values)
    type Row = StatSpan & { traceId: string; spanId: string; firstKey: string | null }
    const groups = new Map<string, Row[]>()
    for (const row of rows) {
      const span: Row = { traceId: row.trace_id, spanId: row.span_id, service: row.service, serviceVersion: row.service_version,
        firstKey: row.first_key, name: row.name, status: row.status, durationMs: row.duration_ms }
      const key = operationKey(span, filter.byVersion)
      const list = groups.get(key)
      if (list) list.push(span)
      else groups.set(key, [span])
    }
    return operationStats(groups.values(), filter, (row) => {
      const first = row.firstKey && this.firstRequests.get(row.firstKey)
      return Boolean(first && first.trace_id === row.traceId && first.span_id === row.spanId)
    })
  }

  async getOperationSeries(filter: SeriesFilter): Promise<SeriesPoint[]> {
    const { rows } = await this.pool.query<Pick<SpanRow, 'start_ms' | 'duration_ms' | 'status' | 'service_version'>>(`
      SELECT start_ms, duration_ms, status, service_version FROM ${SPANS}
      WHERE start_ms >= $1 AND start_ms < $2 AND name = $3 ${filter.service ? 'AND service = $4' : ''}`,
      [filter.fromMs, filter.toMs, filter.operation, ...(filter.service ? [filter.service] : [])])
    return seriesOf(rows.map((r) => ({ startTimeMs: r.start_ms, durationMs: r.duration_ms, status: r.status, serviceVersion: r.service_version })), filter)
  }

  getOverview(query: OverviewQuery): Promise<Overview> {
    return postgresOverview(this.pool, query)
  }

  async querySpans(filter: SpanFilter = {}): Promise<NormalizedSpan[]> {
    const params = new PgParameters()
    const where = spanFilter(filter, params)
    const { rows } = await this.pool.query<Pick<SpanRow, 'body'>>(
      `SELECT body FROM ${SPANS} ${where} ORDER BY seq DESC LIMIT ${params.add(filter.limit ?? 100)}`, params.values)
    return rows.map(({ body }) => body)
  }

  async getServices(): Promise<ServiceInfo[]> {
    const { rows } = await this.pool.query<{ service: string; service_version: string | null; n: number; last: number }>(`
      SELECT service, service_version, count(*)::float8 AS n, max(start_ms) AS last
      FROM ${SPANS} GROUP BY service, service_version ORDER BY min(seq)`)
    const services = new Map<string, ServiceInfo>()
    for (const { service, service_version: version, n, last } of rows) {
      const info = services.get(service) ?? { name: service, versions: [], spanCount: 0, lastSeenMs: 0, versionLastSeenMs: {} }
      info.spanCount += n
      info.lastSeenMs = Math.max(last, info.lastSeenMs)
      if (version) {
        info.versions.push(version)
        info.versionLastSeenMs[version] = last
      }
      services.set(service, info)
    }
    return [...services.values()]
  }

  async count(): Promise<number> {
    const { rows } = await this.pool.query<{ count: number }>(`SELECT count(*)::float8 AS count FROM ${SPANS}`)
    return rows[0].count
  }

  isColdStart(span: NormalizedSpan): boolean {
    const key = firstRequestKey(span)
    const first = key && this.firstRequests.get(key)
    return Boolean(first && first.trace_id === span.traceId && first.span_id === span.spanId)
  }

  isHistoryComplete(): boolean {
    return !this.lostHistory
  }

  async close(): Promise<void> {
    await this.writes
    await this.metrics.close()
    await this.pool.end()
  }
}
