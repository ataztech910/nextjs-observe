import type { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'
import { n8nRunDetail } from './n8n-run-detail.js'
import { SettingsError } from './ai.js'
import { readN8n } from './n8n-http.js'
import { flowStatuses, type FlowReport, type FlowRun, type FlowRunPage, type FlowSearch, type FlowSource, type FlowStats, type FlowSummary } from './n8n-flow-types.js'

const day = 86_400_000
const limit = 25
const executionStatuses = {
  success: ['success'], failed: ['error', 'crashed'], running: ['new', 'running'],
  waiting: ['waiting'], canceled: ['canceled', 'cancelled'],
}
const filterSchema = z.object({
  project: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/).optional(),
  source: z.uuid().optional(),
  workflow: z.string().min(1).max(128).optional(),
  status: z.enum(flowStatuses).optional(),
  days: z.enum(['1', '7', '30']).optional(),
})
const eventWindow = 10 * 60_000
const eventCandidates = 10
const eventSchema = z.object({
  project: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/),
  eventId: z.string().min(1).max(200),
  at: z.coerce.number().int().positive(),
})
const customData = z.object({
  id: z.union([z.string(), z.number()]).transform(String),
  customData: z.object({ event_id: z.unknown().optional() }).nullish(),
})
const cursorSchema = z.tuple([z.number().int().nonnegative(), z.uuid(), z.string().min(1).max(128)])
const collections = `
  SELECT c.id AS sourceId, c.url, c.project, c.historyDays,
    json_extract(w.value, '$.id') AS workflowId, json_extract(w.value, '$.name') AS name,
    json_extract(w.value, '$.active') AS active
  FROM n8n_connections c JOIN json_each(c.selection) w
  WHERE (? IS NULL OR c.project = ?) AND (? IS NULL OR c.id = ?)
    AND (? IS NULL OR json_extract(w.value, '$.id') = ?)
`
const totals = `
  count(*) AS runs, coalesce(sum(failed), 0) AS failures, coalesce(sum(completed), 0) AS completed,
  max(occurredAt) AS lastRunMs
`

function select(search: FlowSearch, now: number) {
  const { project = null, source = null, workflow = null } = search
  const days = search.days ?? 7
  const from = now - days * day
  const statuses = search.status ? executionStatuses[search.status] : []
  const data = `
    WITH monitored AS (${collections}), matched AS (
      SELECT e.*, m.project, m.name, e.status IN ('error', 'crashed') AS failed,
        e.status IN ('success', 'error', 'crashed') AS completed,
        CASE WHEN e.status IN ('success', 'error', 'crashed')
          AND e.startedAt IS NOT NULL AND e.stoppedAt >= e.startedAt
          THEN e.stoppedAt - e.startedAt END AS durationMs
      FROM monitored m JOIN n8n_executions e
        ON e.connectionId = m.sourceId AND e.url = m.url AND e.workflowId = m.workflowId
      WHERE e.occurredAt BETWEEN max(?, ? - m.historyDays * ?) AND ?
      ${statuses.length ? `AND e.status IN (${statuses.map(() => '?').join(', ')})` : ''}
    )
  `
  return {
    days, from, data, params: [project, project, source, source, workflow, workflow, from, now, day, now, ...statuses],
  }
}

function label(url: string) {
  const instance = new URL(url)
  return instance.host + instance.pathname.replace(/\/$/, '')
}

function readCursor(raw: string | null) {
  if (raw === null) return undefined
  try {
    if (!/^[\w-]{1,2048}$/.test(raw)) throw new Error('Invalid encoded cursor')
    return cursorSchema.parse(JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')))
  } catch {
    throw new SettingsError(400, 'Invalid Flows history cursor.')
  }
}

export function flowFilters(query: URLSearchParams): FlowSearch {
  const result = filterSchema.safeParse(Object.fromEntries(query))
  if (!result.success) throw new SettingsError(400, 'Invalid Flows filters.')
  const { days, ...rest } = result.data
  return { ...rest, days: days === '1' ? 1 : days === '30' ? 30 : 7 }
}

export class N8nFlowReport {
  constructor(private readonly db: DatabaseSync, private readonly now = Date.now, private readonly request: typeof fetch = fetch) {}

  detail(sourceId: string, encodedRunId: string, project?: string) {
    let runId: string
    try { runId = decodeURIComponent(encodedRunId) }
    catch { throw new SettingsError(400, 'Invalid workflow run ID.') }
    if (!z.uuid().safeParse(sourceId).success || !runId || runId.length > 128 || runId === '.' || runId === '..') {
      throw new SettingsError(400, 'Invalid workflow run ID.')
    }
    const row = this.db.prepare(`
      SELECT e.id, e.connectionId AS sourceId, c.url, c.apiKey, c.project, e.workflowId,
        json_extract(w.value, '$.name') AS name, e.status, e.mode, e.occurredAt, e.retryOf,
        CASE WHEN e.status IN ('success', 'error', 'crashed') AND e.startedAt IS NOT NULL AND e.stoppedAt >= e.startedAt
          THEN e.stoppedAt - e.startedAt END AS durationMs
      FROM n8n_executions e JOIN n8n_connections c ON c.id = e.connectionId AND c.url = e.url
      JOIN json_each(c.selection) w ON e.workflowId = json_extract(w.value, '$.id')
      WHERE c.id = ? AND e.id = ? AND (? IS NULL OR c.project = ?)
    `).get(sourceId, runId, project ?? null, project ?? null) as (Omit<FlowRun, 'sourceLabel'> & { url: string; apiKey: string }) | undefined
    if (!row) throw new SettingsError(404, 'This imported workflow run is unavailable.')
    const { url, apiKey, ...run } = row
    return n8nRunDetail(this.request, url, apiKey, { ...run, sourceLabel: label(url) })
  }

  /** The imported run whose n8n custom data carries this event_id, started near the time the message arrived. */
  async findByEvent(raw: unknown): Promise<{ sourceId: string; runId: string }> {
    const input = eventSchema.safeParse(raw)
    if (!input.success) throw new SettingsError(400, 'Invalid run lookup.')
    const { project, eventId, at } = input.data
    // n8n returns custom data only with the whole run and cannot filter by it: read the closest candidates one by one.
    const candidates = this.db.prepare(`
      SELECT e.connectionId AS sourceId, e.id, c.url, c.apiKey
      FROM n8n_executions e JOIN n8n_connections c ON c.id = e.connectionId AND c.url = e.url
      WHERE c.project = ? AND e.occurredAt BETWEEN ? AND ?
        AND EXISTS (SELECT 1 FROM json_each(c.selection) w WHERE json_extract(w.value, '$.id') = e.workflowId)
      ORDER BY abs(e.occurredAt - ?), e.id LIMIT ?
    `).all(project, at - eventWindow, at + eventWindow, at, eventCandidates) as { sourceId: string; id: string; url: string; apiKey: string }[]
    const signal = AbortSignal.timeout(20_000)
    let failure: SettingsError | undefined
    for (const run of candidates) {
      try {
        const data = customData.safeParse(await readN8n(this.request, run.url, run.apiKey,
          '/executions/' + encodeURIComponent(run.id) + '?includeData=true&redactExecutionData=true', signal, true, 4 * 1024 * 1024))
        if (data.success && data.data.id === run.id && data.data.customData?.event_id === eventId) return { sourceId: run.sourceId, runId: run.id }
      } catch (error) {
        if (!(error instanceof SettingsError)) throw error
        failure ??= error
      }
    }
    throw failure ?? new SettingsError(404, 'No n8n run with this event_id was found within 10 minutes of the message.')
  }

  sources(): FlowSource[] {
    const rows = this.db.prepare('SELECT id, project, url, historyDays, selection FROM n8n_connections ORDER BY project, url').all() as
      (Omit<FlowSource, 'label' | 'workflows'> & { url: string; selection: string })[]
    return rows.map(({ url, selection, ...row }) => ({ ...row, label: label(url), workflows: JSON.parse(selection) }))
  }

  report(search: FlowSearch): FlowReport {
    const now = this.now()
    const { days, from, data, params } = select(search, now)
    const total = this.stats({ days, from, data, params })

    const rows = this.db.prepare(`${data}, grouped AS (
      SELECT connectionId, workflowId, ${totals} FROM matched GROUP BY connectionId, workflowId
    ), latency AS (
      SELECT connectionId, workflowId, durationMs,
        row_number() OVER (PARTITION BY connectionId, workflowId ORDER BY durationMs) AS rank,
        count(*) OVER (PARTITION BY connectionId, workflowId) AS measured
      FROM matched WHERE durationMs IS NOT NULL
    )
    SELECT m.sourceId, m.url, m.project, m.workflowId, m.name, m.active,
      coalesce(g.runs, 0) AS runs, coalesce(g.failures, 0) AS failures,
      coalesce(g.completed, 0) AS completed, g.lastRunMs, l.durationMs AS p95Ms
    FROM monitored m
    LEFT JOIN grouped g ON g.connectionId = m.sourceId AND g.workflowId = m.workflowId
    LEFT JOIN latency l ON l.connectionId = m.sourceId AND l.workflowId = m.workflowId AND l.rank = (95 * l.measured + 99) / 100
    ORDER BY g.lastRunMs DESC, m.name COLLATE NOCASE, m.sourceId, m.workflowId`).all(...params) as
      (Omit<FlowSummary, 'sourceLabel' | 'active'> & { url: string; active: number })[]

    return {
      fromMs: from, toMs: now, total, series: this.series({ days, from, data, params }),
      workflows: rows.map(({ url, active, ...row }) => ({ ...row, sourceLabel: label(url), active: Boolean(active) })),
    }
  }

  private stats({ data, params }: ReturnType<typeof select>): FlowStats {
    return this.db.prepare(`${data}, latency AS (
      SELECT durationMs, row_number() OVER (ORDER BY durationMs) AS rank, count(*) OVER () AS measured
      FROM matched WHERE durationMs IS NOT NULL
    )
    SELECT ${totals},
      (SELECT durationMs FROM latency WHERE rank = (95 * measured + 99) / 100) AS p95Ms
    FROM matched`).get(...params) as FlowStats
  }

  private series({ days, from, data, params }: ReturnType<typeof select>): FlowReport['series'] {
    const count = days === 1 ? 24 : days
    const width = days * day / count
    const buckets = this.db.prepare(`${data}
      SELECT min(?, CAST((occurredAt - ?) / ? AS INTEGER)) AS bucket, count(*) AS runs, sum(failed) AS failures
      FROM matched GROUP BY bucket
    `).all(...params, count - 1, from, width) as { bucket: number; runs: number; failures: number }[]
    const series = Array.from({ length: count }, (_, index) => ({ startMs: from + index * width, runs: 0, failures: 0 }))
    for (const { bucket, runs, failures } of buckets) Object.assign(series[bucket], { runs, failures })
    return series
  }

  metrics(search: FlowSearch) {
    return this.stats(select(search, this.now()))
  }

  trend(search: FlowSearch) {
    const toMs = this.now()
    const scope = select(search, toMs)
    return { fromMs: scope.from, toMs, series: this.series(scope) }
  }

  history(search: FlowSearch, rawCursor: string | null): FlowRunPage {
    const { data, params } = select(search, this.now())
    const cursor = readCursor(rawCursor)
    const rows = this.db.prepare(`${data}
      SELECT id, connectionId AS sourceId, url, project, workflowId, name,
        status, mode, occurredAt, durationMs, retryOf
      FROM matched
      ${cursor ? 'WHERE (occurredAt, connectionId, id) < (?, ?, ?)' : ''}
      ORDER BY occurredAt DESC, connectionId DESC, id DESC LIMIT ${limit + 1}
    `).all(...params, ...(cursor ?? [])) as (Omit<FlowRun, 'sourceLabel'> & { url: string })[]
    const runs = rows.slice(0, limit).map(({ url, ...row }) => ({ ...row, sourceLabel: label(url) }))
    const last = runs.at(-1)
    return {
      runs,
      nextCursor: last && rows.length > limit
        ? Buffer.from(JSON.stringify([last.occurredAt, last.sourceId, last.id])).toString('base64url')
        : null,
    }
  }
}
