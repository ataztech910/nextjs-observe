import { DatabaseSync } from 'node:sqlite'
import { parentPort, workerData } from 'node:worker_threads'
import { requestStatus, summarizeOverview, type OverviewQuery, type OverviewSample } from './overview.js'
import { statusCode } from './span-label.js'
import type { NormalizedSpan } from './types.js'

const { path, query } = workerData as { path: string; query: OverviewQuery }
const db = new DatabaseSync(path, { readOnly: true })
try {
  const filter = query.service ? 'AND s.service = ?' : ''
  const params = [query.nowMs - 2 * query.windowMs, query.nowMs, ...(query.service ? [query.service] : [])]
  const end = query.endExclusive ? '<' : '<='
  const rows = db.prepare(`SELECT s.service, s.name, s.start_ms, s.duration_ms, s.status,
    COALESCE(NULLIF(s.body -> '$.attributes."http.status_code"', 'null'), s.body -> '$.attributes."http.response.status_code"') AS code,
    COALESCE(f.trace_id = s.trace_id AND f.span_id = s.span_id, 0) AS cold
    FROM spans s
    LEFT JOIN first_requests f ON f.key = s.first_key
    WHERE s.kind = 'server' AND s.start_ms >= ? AND s.start_ms ${end} ? ${filter}
    ORDER BY s.seq DESC`).iterate(...params)
  const samples: OverviewSample[] = []
  for (const row of rows) {
    const code = row.code === null ? undefined : statusCode({ attributes: { 'http.status_code': JSON.parse(row.code as string) } })
    samples.push({
      service: row.service as string, name: row.name as string, startTimeMs: row.start_ms as number,
      durationMs: row.duration_ms as number, status: requestStatus(row.status as NormalizedSpan['status'], code), cold: row.cold === 1,
    })
  }
  parentPort!.postMessage(summarizeOverview(samples, query))
} finally {
  db.close()
}
