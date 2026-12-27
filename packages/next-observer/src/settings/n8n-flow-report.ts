import type { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'
import { n8nRunDetail } from './n8n-run-detail.js'
import { SettingsError } from './ai.js'
import { readN8n } from './n8n-http.js'
import { flowStatuses, type FlowReport, type FlowRun, type FlowRunPage, type FlowSearch, type FlowSource, type FlowStats, type FlowSummary } from './n8n-flow-types.js'
import { executionCollection, monitoredRows, monitoredSql, type StoredExecution } from './n8n-sync.js'
import type { N8nConnections, N8nStoredConnection } from './n8n-types.js'
import type { Collection, Condition, RecordStore } from '../storage/record-store.js'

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
  SELECT id AS sourceId, url, apiKey, project, historyDays, workflowId, name, active FROM (${monitoredSql})
`
const totals = `
  count(*) AS runs, coalesce(sum(failed), 0) AS failures, coalesce(sum(completed), 0) AS completed,
  max(occurredAt) AS lastRunMs
`

function select(search: FlowSearch, now: number, connections: N8nStoredConnection[]) {
  const { project, source, workflow } = search
  const monitored = connections.filter(item => (!project || item.project === project) && (!source || item.id === source))
    .map(item => ({ ...item, workflows: item.workflows.filter(selected => !workflow || selected.id === workflow) }))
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
    days, from, data, params: [monitoredRows(monitored), from, now, day, now, ...statuses],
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

/**
 * A Context of the `RecordStore` Strategy for run detail and the event lookup; the report and the history still read
 * the SQLite copy in `db`.
 */
export class N8nFlowReport {
  private opened?: Promise<Collection<StoredExecution>>

  constructor(
    private readonly db: DatabaseSync,
    private store: RecordStore,
    private readonly connections: N8nConnections,
    private readonly now = Date.now,
    private readonly request: typeof fetch = fetch,
  ) {}

  setStrategy(store: RecordStore): void {
    this.store = store
    this.opened = undefined
  }

  private open(): Promise<Collection<StoredExecution>> {
    const store = this.store
    this.opened ??= executionCollection(store).catch((error) => {
      if (this.store === store) this.opened = undefined
      throw error
    })
    return this.opened
  }

  async detail(sourceId: string, encodedRunId: string, project?: string) {
    let runId: string
    try { runId = decodeURIComponent(encodedRunId) }
    catch { throw new SettingsError(400, 'Invalid workflow run ID.') }
    if (!z.uuid().safeParse(sourceId).success || !runId || runId.length > 128 || runId === '.' || runId === '..') {
      throw new SettingsError(400, 'Invalid workflow run ID.')
    }
    const connection = (await this.connections(project)).find(item => item.id === sourceId)
    const row = connection && await (await this.open()).get({ connectionId: sourceId, url: connection.url, id: runId })
    const workflow = row && connection.workflows.find(item => item.id === row.workflowId)
    if (!connection || !row || !workflow) throw new SettingsError(404, 'This imported workflow run is unavailable.')
    const { id, workflowId, status, mode, occurredAt, retryOf, durationMs } = row
    const run: FlowRun = {
      id, sourceId, project: connection.project, workflowId, name: workflow.name, status, mode, occurredAt, retryOf,
      durationMs, sourceLabel: label(connection.url),
    }
    return n8nRunDetail(this.request, connection.url, connection.apiKey, run)
  }

  /** The imported run whose n8n custom data carries this event_id, started near the time the message arrived. */
  async findByEvent(raw: unknown): Promise<{ sourceId: string; runId: string }> {
    const input = eventSchema.safeParse(raw)
    if (!input.success) throw new SettingsError(400, 'Invalid run lookup.')
    const { project, eventId, at } = input.data
    // n8n returns custom data only with the whole run and cannot filter by it: read the closest candidates one by one.
    // The closest runs of each connection before and after the message, merged in code (no joins in the RecordStore).
    const executions = await this.open()
    const nearest = (connection: N8nStoredConnection, occurredAt: Condition, direction: 'asc' | 'desc') => executions.find({
      where: {
        connectionId: connection.id, url: connection.url, workflowId: { in: connection.workflows.map(item => item.id) }, occurredAt,
      },
      orderBy: [['occurredAt', direction], ['id', 'asc']], limit: eventCandidates,
    }).then(rows => rows.map(row => ({ sourceId: connection.id, id: row.id, url: connection.url, apiKey: connection.apiKey, distance: Math.abs(row.occurredAt - at) })))
    const monitored = (await this.connections(project)).filter(item => item.workflows.length)
    const candidates = (await Promise.all(monitored.flatMap(connection => [
      nearest(connection, { gte: at - eventWindow, lte: at }, 'desc'),
      nearest(connection, { gt: at, lte: at + eventWindow }, 'asc'),
    ]))).flat().sort((a, b) => a.distance - b.distance || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)).slice(0, eventCandidates)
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

  async sources(): Promise<FlowSource[]> {
    return (await this.connections()).map(({ id, project, url, historyDays, workflows }) => ({ id, project, historyDays, label: label(url), workflows }))
  }

  async report(search: FlowSearch): Promise<FlowReport> {
    const now = this.now()
    const { days, from, data, params } = select(search, now, await this.connections())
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

  async metrics(search: FlowSearch) {
    return this.stats(select(search, this.now(), await this.connections()))
  }

  async trend(search: FlowSearch) {
    const toMs = this.now()
    const scope = select(search, toMs, await this.connections())
    return { fromMs: scope.from, toMs, series: this.series(scope) }
  }

  async history(search: FlowSearch, rawCursor: string | null): Promise<FlowRunPage> {
    const cursor = readCursor(rawCursor)
    const { data, params } = select(search, this.now(), await this.connections())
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
