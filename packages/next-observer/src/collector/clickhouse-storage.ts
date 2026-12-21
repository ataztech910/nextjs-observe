import { createClient, type ClickHouseClient } from '@clickhouse/client'
import { isFrameworkSpan } from './framework.js'
import { ClickHouseMetrics } from './clickhouse-metrics.js'
import { clickHouseOverview } from './clickhouse-overview.js'
import { statusClass, type Overview, type OverviewQuery, type OverviewSample } from './overview.js'
import { firstRequestKey, operationKey, operationStats, seriesOf, summarize, waterfall, type StatSpan } from './span-aggregates.js'
import type { NormalizedSpan, OperationFilter, OperationStats, SeriesFilter, SeriesPoint, ServiceInfo, SpanFilter, StorageAdapter, TraceFilter, TraceSummary } from './types.js'

const TABLE = 'observer_spans_v1'
const FIRST = 'observer_first_requests_v1'

interface FirstRequest {
  trace_id: string
  span_id: string
  start_ms: number
}

export interface ClickHouseStorageOptions {
  url: string
  database?: string
  username?: string
  password?: string
  retentionDays?: number
}

type Parameters = Record<string, unknown>
type StoredSpan = FirstRequest & {
  service: string
  service_version: string | null
  name: string
  kind: NormalizedSpan['kind']
  status: NormalizedSpan['status']
  request_status: OverviewSample['status']
  duration_ms: number
  framework: number
  first_key: string
  revision: string
  body: string
}

function spanFilter(filter: SpanFilter, params: Parameters): string {
  const conditions: string[] = []
  if (filter.service) { params.service = filter.service; conditions.push('service = {service:String}') }
  if (filter.operation) { params.operation = filter.operation; conditions.push('positionCaseInsensitiveUTF8(name, {operation:String}) > 0') }
  if (filter.kind) { params.kind = filter.kind; conditions.push('kind = {kind:String}') }
  if (filter.status) { params.status = filter.status; conditions.push('status = {status:String}') }
  if (filter.hideFramework) conditions.push('framework = 0')
  if (filter.fromMs !== undefined) { params.from = filter.fromMs; conditions.push('start_ms >= {from:Float64}') }
  if (filter.toMs !== undefined) { params.to = filter.toMs; conditions.push('start_ms <= {to:Float64}') }
  return conditions.length ? 'WHERE ' + conditions.join(' AND ') : ''
}

function groupBy<T>(rows: T[], keyOf: (row: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>()
  for (const row of rows) {
    const key = keyOf(row)
    const group = groups.get(key)
    if (group) group.push(row)
    else groups.set(key, [row])
  }
  return groups
}

export class ClickHouseStorage implements StorageAdapter {
  private lastRevision = 0n
  private pendingWrite = Promise.resolve()
  private readonly firstRequests = new Map<string, FirstRequest>()

  readonly metrics: ClickHouseMetrics
  private constructor(private readonly client: ClickHouseClient) {
    this.metrics = new ClickHouseMetrics(client)
  }

  static async connect(options: ClickHouseStorageOptions): Promise<ClickHouseStorage> {
    const days = options.retentionDays ?? 14
    if (!Number.isSafeInteger(days) || days < 1) throw new Error('ClickHouse trace retention must be a positive whole number of days.')
    let endpoint: URL
    try { endpoint = new URL(options.url) } catch { throw new Error('OBSERVE_CLICKHOUSE_URL must be an HTTP(S) URL.') }
    if (!['http:', 'https:'].includes(endpoint.protocol) || endpoint.username || endpoint.password) {
      throw new Error('OBSERVE_CLICKHOUSE_URL must be an HTTP(S) URL. Set credentials in OBSERVE_CLICKHOUSE_USER and OBSERVE_CLICKHOUSE_PASSWORD.')
    }
    const client = createClient({
      url: options.url, database: options.database, username: options.username, password: options.password,
      request_timeout: 30_000,
      clickhouse_settings: { output_format_json_quote_64bit_integers: 0 },
    })
    const storage = new ClickHouseStorage(client)
    try {
      await storage.initialize(days)
      await storage.metrics.initialize(days)
      return storage
    } catch (error) {
      await client.close()
      throw error
    }
  }

  private async initialize(retentionDays: number): Promise<void> {
    await this.client.command({ query: `CREATE TABLE IF NOT EXISTS ${TABLE} (
      trace_id String, span_id String, service LowCardinality(String), service_version Nullable(String),
      name String, kind LowCardinality(String), status LowCardinality(String), request_status LowCardinality(String),
      start_ms Float64, duration_ms Float64, framework UInt8, first_key String,
      recorded DateTime MATERIALIZED fromUnixTimestamp64Milli(toInt64(start_ms)),
      revision UInt64, body String,
      INDEX by_date recorded TYPE minmax GRANULARITY 1,
      INDEX by_service service TYPE set(1000) GRANULARITY 4
    ) ENGINE = ReplacingMergeTree(revision)
    PARTITION BY toYYYYMM(recorded) ORDER BY (trace_id, span_id)
    TTL recorded + INTERVAL ${retentionDays} DAY` })
    const [ddl] = await this.rows<{ create_table_query: string }>(
      'SELECT create_table_query FROM system.tables WHERE database = currentDatabase() AND name = {table:String}', { table: TABLE })
    const retention = ddl?.create_table_query.match(/\bTTL\s+recorded\s*\+\s*(?:toIntervalDay\((\d+)\)|INTERVAL\s+(\d+)\s+DAY)/i)
    if (!retention || Number(retention[1] ?? retention[2]) !== retentionDays) {
      throw new Error('ClickHouse table retention differs from OBSERVE_TRACE_RETENTION_DAYS. Use the existing TTL or change it in ClickHouse before starting Observer.')
    }
    await this.client.command({ query: `CREATE TABLE IF NOT EXISTS ${FIRST} (
      first_key String, first AggregateFunction(argMin, Tuple(String, String, Float64), Tuple(Float64, String, String))
    ) ENGINE = AggregatingMergeTree ORDER BY first_key` })
    await this.client.command({ query: `CREATE MATERIALIZED VIEW IF NOT EXISTS observer_first_requests_mv_v1 TO ${FIRST} AS
      SELECT first_key, argMinState(tuple(trace_id, span_id, start_ms), tuple(start_ms, trace_id, span_id)) AS first
      FROM ${TABLE} WHERE first_key != '' GROUP BY first_key` })
    const rows = await this.rows<{ first_key: string; first: [string, string, number] }>(
      `SELECT first_key, argMinMerge(first) AS first FROM ${FIRST} GROUP BY first_key`)
    for (const { first_key, first: [trace_id, span_id, start_ms] } of rows) this.firstRequests.set(first_key, { trace_id, span_id, start_ms })
  }

  private async rows<T>(query: string, query_params?: Parameters): Promise<T[]> {
    const result = await this.client.query({ query, query_params, format: 'JSONEachRow' })
    return result.json<T>()
  }

  async insertSpans(spans: NormalizedSpan[]): Promise<void> {
    await this.insertSpansOnce(spans)
  }

  async insertSpansOnce(spans: NormalizedSpan[]): Promise<NormalizedSpan[]> {
    if (!spans.length) return []
    const result = this.pendingWrite.then(() => this.insertBatch(spans))
    this.pendingWrite = result.then(() => undefined, () => undefined)
    return result
  }

  private async insertBatch(spans: NormalizedSpan[]): Promise<NormalizedSpan[]> {
    const unique = new Map<string, NormalizedSpan>()
    for (const span of spans) {
      const key = `${span.traceId}:${span.spanId}`
      if (!unique.has(key)) unique.set(key, span)
    }
    const accepted: NormalizedSpan[] = []
    const values = [...unique.values()]
    for (let offset = 0; offset < values.length; offset += 400) {
      const batch = values.slice(offset, offset + 400)
      const candidates = [...new Set(batch.map((span) => span.traceId))]
      const existing = new Set((await this.rows<FirstRequest>(
        `SELECT trace_id, span_id FROM ${TABLE} FINAL WHERE trace_id IN {traces:Array(String)}`, { traces: candidates },
      )).map((row) => `${row.trace_id}:${row.span_id}`))
      const fresh = batch.filter((span) => !existing.has(`${span.traceId}:${span.spanId}`))
      if (fresh.length === 0) continue
      const rows: StoredSpan[] = fresh.map((span) => {
        const clock = BigInt(Date.now()) * 1_000_000n
        this.lastRevision = clock > this.lastRevision ? clock : this.lastRevision + 1n
        return {
          trace_id: span.traceId, span_id: span.spanId, start_ms: span.startTimeMs,
          service: span.service, service_version: span.serviceVersion, name: span.name, kind: span.kind,
          status: span.status, request_status: statusClass(span), duration_ms: span.durationMs, framework: Number(isFrameworkSpan(span)),
          first_key: firstRequestKey(span) ?? '', revision: (18_446_744_073_709_551_615n - this.lastRevision).toString(),
          body: JSON.stringify(span),
        }
      })
      await this.client.insert({ table: TABLE, values: rows, format: 'JSONEachRow' })
      for (const row of rows) {
        const prior = this.firstRequests.get(row.first_key)
        if (row.first_key && (!prior || row.start_ms < prior.start_ms || (row.start_ms === prior.start_ms
          && `${row.trace_id}:${row.span_id}` < `${prior.trace_id}:${prior.span_id}`))) this.firstRequests.set(row.first_key, row)
      }
      accepted.push(...fresh)
    }
    return accepted
  }

  async getTrace(traceId: string): Promise<NormalizedSpan[]> {
    const rows = await this.rows<Pick<StoredSpan, 'body'>>(`SELECT body FROM ${TABLE} FINAL WHERE trace_id = {traceId:String}`, { traceId })
    return waterfall(rows.map(({ body }) => JSON.parse(body) as NormalizedSpan))
  }

  async queryTraces(filter: TraceFilter = {}): Promise<TraceSummary[]> {
    const limit = filter.limit ?? 50
    const result: TraceSummary[] = []
    const having: string[] = []
    const params: Parameters = { size: Math.max(50, Math.min(250, limit * 2)) }
    if (filter.service) { params.service = filter.service; having.push('countIf(service = {service:String}) > 0') }
    if (filter.operation) {
      params.operation = filter.operation
      having.push(filter.exactOperation ? 'countIf(name = {operation:String}) > 0' : 'countIf(positionCaseInsensitiveUTF8(name, {operation:String}) > 0) > 0')
    }
    if (filter.hasError !== undefined) having.push(`countIf(status = 'error') ${filter.hasError ? '>' : '='} 0`)
    if (filter.minDurationMs !== undefined) { params.minDuration = filter.minDurationMs; having.push('max(start_ms + duration_ms) - started >= {minDuration:Float64}') }
    if (filter.fromMs !== undefined) { params.from = filter.fromMs; having.push('started >= {from:Float64}') }
    if (filter.toMs !== undefined) { params.to = filter.toMs; having.push('started <= {to:Float64}') }
    let before = filter.before
    while (result.length < limit) {
      const predicates = [...having]
      if (before) {
        params.cursorStart = before.startTimeMs
        params.cursorId = before.traceId
        predicates.push('(started, trace_id) < ({cursorStart:Float64}, {cursorId:String})')
      }
      const candidates = await this.rows<{ trace_id: string; started: number }>(`SELECT trace_id, min(start_ms) AS started
        FROM ${TABLE} FINAL GROUP BY trace_id ${predicates.length ? 'HAVING ' + predicates.join(' AND ') : ''}
        ORDER BY started DESC, trace_id DESC LIMIT {size:UInt32}`, params)
      const ids = candidates.map(({ trace_id }) => trace_id).filter((traceId) => !filter.keep || filter.keep(traceId)).slice(0, limit - result.length)
      if (ids.length > 0) {
        const rows = await this.rows<Pick<StoredSpan, 'trace_id' | 'body'>>(
          `SELECT trace_id, body FROM ${TABLE} FINAL WHERE trace_id IN {ids:Array(String)}`, { ids })
        const grouped = groupBy(rows, (row) => row.trace_id)
        for (const id of ids) {
          const spans = (grouped.get(id) ?? []).map(({ body }) => JSON.parse(body) as NormalizedSpan)
          if (spans.length === 0) continue
          const summary = summarize(id, spans)
          if (spans.some((span) => this.isColdStart(span))) summary.coldStart = true
          result.push(summary)
        }
      }
      const cursor = candidates.at(-1)
      if (!cursor || candidates.length < Number(params.size)) break
      before = { traceId: cursor.trace_id, startTimeMs: cursor.started }
    }
    return result
  }

  async getOperationStats(filter: OperationFilter = {}): Promise<OperationStats[]> {
    const params: Parameters = {}
    const rows = await this.rows<Pick<StoredSpan, 'trace_id' | 'span_id' | 'service' | 'service_version' | 'first_key' | 'name' | 'status' | 'duration_ms'>>(
      `SELECT trace_id, span_id, service, service_version, first_key, name, status, duration_ms
      FROM ${TABLE} FINAL ${spanFilter(filter, params)} ORDER BY revision DESC`, params)
    type Row = StatSpan & { traceId: string; spanId: string; firstKey: string }
    const projected: Row[] = rows.map((row) => ({
      traceId: row.trace_id, spanId: row.span_id, firstKey: row.first_key, service: row.service,
      serviceVersion: row.service_version, name: row.name, status: row.status, durationMs: row.duration_ms,
    }))
    return operationStats(groupBy(projected, (row) => operationKey(row, filter.byVersion)).values(), filter, (row) => {
      const first = this.firstRequests.get(row.firstKey)
      return first?.trace_id === row.traceId && first.span_id === row.spanId
    })
  }

  async getOperationSeries(filter: SeriesFilter): Promise<SeriesPoint[]> {
    const rows = await this.rows<Pick<StoredSpan, 'start_ms' | 'duration_ms' | 'status' | 'service_version'>>(`
      SELECT start_ms, duration_ms, status, service_version FROM ${TABLE} FINAL
      WHERE start_ms >= {from:Float64} AND start_ms < {to:Float64} AND name = {operation:String}
      ${filter.service ? 'AND service = {service:String}' : ''}`, { from: filter.fromMs, to: filter.toMs, operation: filter.operation, service: filter.service })
    return seriesOf(rows.map((r) => ({ startTimeMs: r.start_ms, durationMs: r.duration_ms, status: r.status, serviceVersion: r.service_version })), filter)
  }

  async getOverview(query: OverviewQuery): Promise<Overview> {
    return clickHouseOverview(query, TABLE, FIRST, (sql, params) => this.rows(sql, params))
  }

  async querySpans(filter: SpanFilter = {}): Promise<NormalizedSpan[]> {
    const params: Parameters = { limit: filter.limit ?? 100 }
    const rows = await this.rows<Pick<StoredSpan, 'body'>>(`
      SELECT body FROM ${TABLE} FINAL ${spanFilter(filter, params)} ORDER BY revision ASC LIMIT {limit:UInt64}`, params)
    return rows.map(({ body }) => JSON.parse(body) as NormalizedSpan)
  }

  async getServices(): Promise<ServiceInfo[]> {
    const rows = await this.rows<{ service: string; service_version: string | null; n: number; last: number }>(
      `SELECT service, service_version, count() AS n, max(start_ms) AS last FROM ${TABLE} FINAL
        GROUP BY service, service_version ORDER BY max(revision) DESC`)
    return [...groupBy(rows, (row) => row.service)].map(([name, groups]) => ({
      name, versions: groups.flatMap(({ service_version }) => service_version ? [service_version] : []),
      spanCount: groups.reduce((count, row) => count + row.n, 0), lastSeenMs: Math.max(...groups.map(({ last }) => last)),
      versionLastSeenMs: Object.fromEntries(groups.flatMap(({ service_version, last }) => service_version ? [[service_version, last]] : [])),
    }))
  }

  async count(): Promise<number> {
    const [row] = await this.rows<{ count: number }>(`SELECT count() AS count FROM ${TABLE} FINAL`)
    return row.count
  }

  isColdStart(span: NormalizedSpan): boolean {
    const key = firstRequestKey(span)
    const first = key && this.firstRequests.get(key)
    return Boolean(first && first.trace_id === span.traceId && first.span_id === span.spanId)
  }

  isHistoryComplete(): boolean {
    // Background TTL can remove spans independently of this process.
    return false
  }

  async close(): Promise<void> {
    await Promise.all([this.pendingWrite, this.metrics.close()])
    await this.client.close()
  }
}
