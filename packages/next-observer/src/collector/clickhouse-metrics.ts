import type { ClickHouseClient } from '@clickhouse/client'
import { metricQueryWindow, prepareMetricInsert } from './metric-storage.js'
import { OtlpValidationError } from './otlp-validation-common.js'
import type { MetricFilter, MetricObservation, MetricQueryResult, MetricStorageAdapter } from './metric-types.js'

const TABLE = 'observer_metrics_v1'
const MAX_BYTES = 16 * 1024 * 1024

export class ClickHouseMetrics implements MetricStorageAdapter {
  private queue = Promise.resolve()

  constructor(private readonly client: ClickHouseClient) {}

  async initialize(retentionDays: number): Promise<void> {
    await this.client.command({ query: `CREATE TABLE IF NOT EXISTS ${TABLE} (
      key String, fingerprint String, service Nullable(String), name String, time_ns UInt64,
      received DateTime DEFAULT now(), body String
    ) ENGINE = ReplacingMergeTree ORDER BY key TTL received + INTERVAL ${retentionDays} DAY` })
  }

  private async rows<T>(query: string, query_params?: Record<string, unknown>): Promise<T[]> {
    const response = await this.client.query({ query, query_params, format: 'JSONEachRow' })
    return response.json<T>()
  }

  async insertMetrics(points: MetricObservation[]): Promise<void> {
    const entries = prepareMetricInsert(points)
    if (!entries.size) return
    const insert = this.queue.then(async () => {
      const keys = [...entries.keys()]
      for (let offset = 0; offset < keys.length; offset += 400) {
        const batch = keys.slice(offset, offset + 400)
        const rows = await this.rows<{ key: string; fingerprint: string }>(
          `SELECT key, fingerprint FROM ${TABLE} FINAL WHERE key IN {keys:Array(String)}`, { keys: batch })
        for (const { key, fingerprint } of rows) {
          if (entries.get(key)?.fingerprint !== fingerprint) throw new OtlpValidationError('conflicting metric point for the same stream and interval')
          entries.delete(key)
        }
      }
      if (entries.size === 0) return
      await this.client.insert({ table: TABLE, format: 'JSONEachRow', values: [...entries].map(([key, { fingerprint, observation }]) => ({
        key, fingerprint, service: observation.resource.attributes?.find((a) => a.key === 'service.name')?.value?.stringValue ?? null,
        name: observation.name, time_ns: observation.point.timeUnixNano, body: JSON.stringify(observation),
      })) })
    })
    this.queue = insert.catch(() => {})
    await insert
  }

  async queryMetrics(filter: MetricFilter = {}): Promise<MetricQueryResult> {
    const { limit, offset, from, to } = metricQueryWindow(filter)
    const conditions: string[] = []
    const params: Record<string, unknown> = { limit, offset }
    if (filter.name !== undefined) { conditions.push('name = {name:String}'); params.name = filter.name }
    if (filter.service !== undefined) { conditions.push('service = {service:String}'); params.service = filter.service }
    if (from !== undefined) { conditions.push('time_ns >= {from:UInt64}'); params.from = from.toString() }
    if (to !== undefined) { conditions.push('time_ns <= {to:UInt64}'); params.to = to.toString() }
    const where = conditions.length ? 'WHERE ' + conditions.join(' AND ') : ''
    const [page, [summary]] = await Promise.all([
      this.rows<{ metric_body: string; oversized: number }>(`
        SELECT if(length(body) > {maxBytes:UInt32}, '', body) AS metric_body, length(body) > {maxBytes:UInt32} AS oversized
        FROM (
          SELECT key, time_ns, received, body,
            sum(length(body)) OVER (ORDER BY time_ns, received, key ROWS UNBOUNDED PRECEDING) AS bytes
          FROM (
            SELECT key, time_ns, received, body FROM ${TABLE} FINAL ${where}
            ORDER BY time_ns, received, key LIMIT {limit:UInt32} OFFSET {offset:UInt64}
          )
        ) WHERE bytes <= {maxBytes:UInt32} OR (bytes - length(body) = 0 AND length(body) > {maxBytes:UInt32})
        ORDER BY time_ns, received, key`, { ...params, maxBytes: MAX_BYTES }),
      this.rows<{ total: number }>(`SELECT count() AS total FROM ${TABLE} FINAL ${where}`, params),
    ])
    const points: MetricObservation[] = []
    for (const { metric_body, oversized } of page) {
      if (oversized) throw new OtlpValidationError('metric point exceeds query response byte budget')
      points.push(JSON.parse(metric_body) as MetricObservation)
    }
    const nextOffset = offset + points.length < summary.total ? offset + points.length : null
    return { points, total: summary.total, truncated: offset > 0 || nextOffset !== null, nextOffset, historyComplete: false }
  }

  close(): Promise<void> {
    return this.queue
  }
}
