import type { Overview, OverviewQuery, RouteRow } from './overview.js'

export interface OverviewAggregate {
  period: 0 | 1
  bucket: number | null
  is_total: 0 | 1
  is_route: 0 | 1
  service: string | null
  name: string | null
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

export function overviewFromAggregates(rows: OverviewAggregate[], query: OverviewQuery): Overview {
  const { nowMs, windowMs, buckets } = query
  const fromMs = nowMs - windowMs
  const bucketMs = windowMs / buckets
  const current = rows.find((row) => row.period === 1 && row.is_total)
  const previous = rows.find((row) => row.period === 0 && row.is_total)
  const roundNullable = (value: number | null | undefined) => value == null ? null : round(value)
  const p95 = roundNullable(current?.p95_ms)
  const total = current?.requests ?? 0
  const failures = current?.server_errors ?? 0
  const byBucket = new Map(rows.flatMap((row) => !row.is_total && !row.is_route && row.bucket !== null ? [[row.bucket, row] as const] : []))
  const series = Array.from({ length: buckets }, (_, index) => {
    const row = byBucket.get(index)
    return {
      startMs: fromMs + index * bucketMs,
      ok: row?.ok ?? 0, clientErrors: row?.client_errors ?? 0, serverErrors: row?.server_errors ?? 0,
    }
  })
  const routes: RouteRow[] = rows.flatMap((row) => row.is_route && row.service !== null && row.name !== null ? [{
    service: row.service, operation: row.name, count: row.requests, p95Ms: round(row.route_p95_ms),
    errorRate: round(row.server_errors / row.requests), share: round(row.requests / total),
    ...(row.p95_ms === null ? { coldOnly: true as const } : {}),
  }] : [])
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
