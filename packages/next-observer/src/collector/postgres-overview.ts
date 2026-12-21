import type { Pool } from 'pg'
import type { Overview, OverviewQuery } from './overview.js'
import { overviewFromAggregates, type OverviewAggregate } from './overview-aggregates.js'

export async function postgresOverview(pool: Pool, query: OverviewQuery): Promise<Overview> {
  const from = query.nowMs - query.windowMs
  const { rows } = await pool.query<OverviewAggregate>(`
    WITH requests AS (
      SELECT s.service, s.name, s.request_status, s.duration_ms, s.seq,
        (s.start_ms >= $1::float8)::int AS period,
        least($2::integer, greatest(0, floor((s.start_ms - $1::float8) / $3::float8)))::int AS bucket,
        coalesce((f.trace_id, f.span_id) = (s.trace_id, s.span_id), false) AS cold
      FROM observer_telemetry.spans s
      LEFT JOIN observer_telemetry.first_requests f ON f.first_key = s.first_key
      WHERE s.kind = 'server' AND s.start_ms >= $4::float8 AND s.start_ms ${query.endExclusive ? '<' : '<='} $5::float8
        ${query.service ? 'AND s.service = $6' : ''}
    )
    SELECT period, bucket, grouping(bucket) * grouping(service) AS is_total, 1 - grouping(service) AS is_route,
      service, name, count(*)::float8 AS requests,
      count(*) FILTER (WHERE request_status = 'ok')::float8 AS ok,
      count(*) FILTER (WHERE request_status = 'client')::float8 AS client_errors,
      count(*) FILTER (WHERE request_status = 'server')::float8 AS server_errors,
      avg(duration_ms) FILTER (WHERE NOT cold) AS avg_ms,
      percentile_disc(0.95) WITHIN GROUP (ORDER BY duration_ms) FILTER (WHERE NOT cold) AS p95_ms,
      coalesce(percentile_disc(0.95) WITHIN GROUP (ORDER BY duration_ms) FILTER (WHERE NOT cold),
        percentile_disc(0.95) WITHIN GROUP (ORDER BY duration_ms)) AS route_p95_ms
    FROM requests
    GROUP BY GROUPING SETS ((period), (period, bucket), (period, service, name))
    HAVING period = 1 OR grouping(bucket) * grouping(service) = 1
    ORDER BY max(seq) DESC`, [from, query.buckets - 1, query.windowMs / query.buckets,
    from - query.windowMs, query.nowMs, ...(query.service ? [query.service] : [])])
  return overviewFromAggregates(rows, query)
}
