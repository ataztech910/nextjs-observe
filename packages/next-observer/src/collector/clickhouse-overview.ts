import type { Overview, OverviewQuery } from './overview.js'
import { overviewFromAggregates, type OverviewAggregate } from './overview-aggregates.js'

export async function clickHouseOverview(query: OverviewQuery, spansTable: string, firstTable: string,
  run: (sql: string, parameters: Record<string, unknown>) => Promise<OverviewAggregate[]>): Promise<Overview> {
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

  return overviewFromAggregates(rows, query)
}
