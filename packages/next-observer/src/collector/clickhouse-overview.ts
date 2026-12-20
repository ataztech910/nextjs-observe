import type { Overview, OverviewQuery, RouteRow } from './overview.js'

interface Aggregate {
  period: 0 | 1
  bucket: number
  is_total: 0 | 1
  is_route: 0 | 1
  service: string
  name: string
  requests: number
  ok: number
  client_errors: number
  server_errors: number
  avg_ms: number | null
  p95_ms: number | null
  route_p95_ms: number
}

const round = (n: number) => Math.round(n * 100) / 100
const change = (current: number | null, previous: number | null) =>
  current === null || previous === null || previous === 0 ? null : round((current - previous) / previous)

export async function clickHouseOverview(query: OverviewQuery, spansTable: string, firstTable: string,
  run: (sql: string, parameters: Record<string, unknown>) => Promise<Aggregate[]>): Promise<Overview> {
  const { nowMs, windowMs, buckets } = query
  const fromMs = nowMs - windowMs
  const bucketMs = windowMs / buckets
  const rows = await run(`
    WITH first_requests AS (
      SELECT first_key, argMinMerge(first) AS first FROM ${firstTable} GROUP BY first_key
    ), prepared AS (
      SELECT s.service AS service, s.name AS name, s.request_status AS request_status, s.duration_ms AS duration_ms, s.revision AS revision,
        toUInt8(s.start_ms >= {currentFrom:Float64}) AS period,
        least({lastBucket:UInt32}, greatest(0, toInt32(floor((s.start_ms - {currentFrom:Float64}) / {bucketMs:Float64})))) AS bucket,
        s.trace_id = tupleElement(f.first, 1) AND s.span_id = tupleElement(f.first, 2) AS cold
      FROM (SELECT * FROM ${spansTable} FINAL WHERE kind = 'server' AND start_ms >= {from:Float64}
        AND start_ms ${query.endExclusive ? '<' : '<='} {to:Float64}
        AND recorded >= fromUnixTimestamp64Milli(toInt64({from:Float64}))
        ${query.service ? 'AND service = {service:String}' : ''}) s
      LEFT JOIN first_requests f ON s.first_key = f.first_key
    )
    SELECT * EXCEPT (warm_durations) FROM (
    SELECT period, bucket, grouping(bucket) AND grouping(service) AS is_total, 1 - grouping(service) AS is_route,
      service, name, count() AS requests, countIf(request_status = 'ok') AS ok,
      countIf(request_status = 'client') AS client_errors, countIf(request_status = 'server') AS server_errors,
      avgOrNullIf(duration_ms, NOT cold) AS avg_ms,
      arraySort(groupArrayIf(duration_ms, NOT cold)) AS warm_durations,
      if(empty(warm_durations), NULL, warm_durations[toUInt32(ceil(length(warm_durations) * 0.95))]) AS p95_ms,
      if(is_route AND empty(warm_durations),
        arraySort(groupArray(duration_ms))[toUInt32(ceil(count() * 0.95))], coalesce(p95_ms, 0)) AS route_p95_ms
    FROM prepared
    GROUP BY GROUPING SETS ((period), (period, bucket), (period, service, name))
    HAVING is_total OR period = 1
    ORDER BY min(revision))`,
  { from: fromMs - windowMs, to: nowMs, currentFrom: fromMs, bucketMs, lastBucket: buckets - 1, ...(query.service ? { service: query.service } : {}) })

  const current = rows.find((row) => row.period === 1 && row.is_total)
  const previous = rows.find((row) => row.period === 0 && row.is_total)
  const roundNullable = (value: number | null | undefined) => value == null ? null : round(value)
  const p95 = roundNullable(current?.p95_ms)
  const total = current?.requests ?? 0
  const failures = current?.server_errors ?? 0
  const byBucket = new Map(rows.filter((row) => !row.is_total && !row.is_route).map((row) => [row.bucket, row]))
  const series = Array.from({ length: buckets }, (_, index) => {
    const row = byBucket.get(index)
    return {
      startMs: fromMs + index * bucketMs,
      ok: row?.ok ?? 0, clientErrors: row?.client_errors ?? 0, serverErrors: row?.server_errors ?? 0,
    }
  })
  const routes: RouteRow[] = rows.filter((row) => row.is_route).map((row) => ({
    service: row.service, operation: row.name, count: row.requests, p95Ms: round(row.route_p95_ms),
    errorRate: round(row.server_errors / row.requests), share: round(row.requests / total),
    ...(row.p95_ms === null ? { coldOnly: true as const } : {}),
  }))
  return {
    fromMs, toMs: nowMs, bucketMs,
    requests: { total, perSecond: round(total / (windowMs / 1000)), change: change(total, previous?.requests ?? 0), series },
    duration: {
      avgMs: roundNullable(current?.avg_ms), p95Ms: p95, change: change(p95, roundNullable(previous?.p95_ms)),
      series: series.map(({ startMs }, index) => ({
        startMs, avgMs: roundNullable(byBucket.get(index)?.avg_ms), p95Ms: roundNullable(byBucket.get(index)?.p95_ms),
      })),
    },
    errors: { count: failures, rate: total ? round(failures / total) : 0, change: change(failures, previous?.server_errors ?? 0) },
    slowest: [...routes].sort((a, b) => Number(a.coldOnly ?? false) - Number(b.coldOnly ?? false) || b.p95Ms - a.p95Ms).slice(0, 5),
    busiest: [...routes].sort((a, b) => b.count - a.count || b.p95Ms - a.p95Ms).slice(0, 5),
  }
}
