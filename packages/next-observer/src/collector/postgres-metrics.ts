import type { Pool } from 'pg'
import { metricQueryWindow, prepareMetricInsert } from './metric-storage.js'
import { OtlpValidationError } from './otlp-validation-common.js'
import { PgParameters, postgresTransaction } from './postgres-query.js'
import type { MetricFilter, MetricObservation, MetricQueryResult, MetricStorageAdapter } from './metric-types.js'

const TABLE = 'observer_telemetry.metrics'
const MAX_BYTES = 16 * 1024 * 1024

export class PostgresMetrics implements MetricStorageAdapter {
  private queue = Promise.resolve()
  private nextPrune = 0

  constructor(private readonly pool: Pool, private readonly retentionMs: number) {}

  async insertMetrics(points: MetricObservation[]): Promise<void> {
    const entries = prepareMetricInsert(points)
    if (!entries.size) return
    const values = [...entries].map(([key, { fingerprint, observation }]) => ({
      key, fingerprint, service: observation.resource.attributes?.find((a) => a.key === 'service.name')?.value?.stringValue ?? null,
      name: observation.name, time_ns: observation.point.timeUnixNano, body: JSON.stringify(observation),
    }))
    const task = this.queue.then(async () => {
      await postgresTransaction(this.pool, async (client) => {
        await client.query(`INSERT INTO ${TABLE} (key, fingerprint, service, name, time_ns, body)
          SELECT key, fingerprint, service, name, time_ns, body FROM jsonb_to_recordset($1::jsonb)
            AS p(key text, fingerprint text, service text, name text, time_ns numeric, body text)
          ON CONFLICT (key) DO NOTHING`, [JSON.stringify(values)])
        const { rows } = await client.query<{ key: string; fingerprint: string }>(
          `SELECT key, fingerprint FROM ${TABLE} WHERE key = ANY($1::text[])`, [[...entries.keys()]])
        if (rows.some(({ key, fingerprint }) => entries.get(key)?.fingerprint !== fingerprint)) {
          throw new OtlpValidationError('conflicting metric point for the same stream and interval')
        }
        const now = Date.now()
        if (now >= this.nextPrune) {
          const removed = await client.query(`DELETE FROM ${TABLE} WHERE received_at < to_timestamp($1::float8 / 1000)`, [now - this.retentionMs])
          if (removed.rowCount) await client.query("INSERT INTO observer_telemetry.metadata VALUES ('metric_retention') ON CONFLICT DO NOTHING")
          this.nextPrune = now + 60_000
        }
      })
    })
    this.queue = task.catch(() => {})
    await task
  }

  async queryMetrics(filter: MetricFilter = {}): Promise<MetricQueryResult> {
    const { limit, offset, from, to } = metricQueryWindow(filter)
    const conditions: string[] = []
    const params = new PgParameters()
    if (filter.name !== undefined) conditions.push(`name = ${params.add(filter.name)}`)
    if (filter.service !== undefined) conditions.push(`service = ${params.add(filter.service)}`)
    if (from !== undefined) conditions.push(`time_ns >= ${params.add(from.toString())}`)
    if (to !== undefined) conditions.push(`time_ns <= ${params.add(to.toString())}`)
    const where = conditions.length ? 'WHERE ' + conditions.join(' AND ') : ''
    const { rows } = await this.pool.query<{ total: number; history_complete: boolean; body: string | null; oversized: boolean | null }>(`
      WITH matches AS NOT MATERIALIZED (SELECT time_ns, seq, body FROM ${TABLE} ${where}),
      page AS (
        SELECT time_ns, seq, body FROM matches ORDER BY time_ns, seq LIMIT ${params.add(limit)} OFFSET ${params.add(offset)}
      ), bounded AS (
        SELECT time_ns, seq, body, octet_length(body) AS size,
          sum(octet_length(body)) OVER (ORDER BY time_ns, seq ROWS UNBOUNDED PRECEDING) AS bytes
        FROM page
      )
      SELECT summary.total, NOT EXISTS (SELECT 1 FROM observer_telemetry.metadata WHERE key = 'metric_retention') AS history_complete,
        CASE WHEN item.size <= ${params.add(MAX_BYTES)}::int THEN item.body END AS body,
        item.size > ${params.add(MAX_BYTES)}::int AS oversized
      FROM (SELECT count(*)::float8 AS total FROM matches) summary
      LEFT JOIN bounded item ON item.bytes <= ${params.add(MAX_BYTES)}::int OR item.bytes = item.size
      ORDER BY item.time_ns, item.seq`, params.values)
    const points: MetricObservation[] = []
    for (const { body, oversized } of rows) {
      if (oversized) throw new OtlpValidationError('metric point exceeds query response byte budget')
      if (body !== null) points.push(JSON.parse(body) as MetricObservation)
    }
    const { total, history_complete } = rows[0]
    const nextOffset = offset + points.length < total ? offset + points.length : null
    return { points, total, truncated: offset > 0 || nextOffset !== null, nextOffset, historyComplete: history_complete }
  }

  close(): Promise<void> {
    return this.queue
  }
}
