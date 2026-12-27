import type { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'
import { n8nRunDetail } from './n8n-run-detail.js'
import { SettingsError } from './ai.js'
import { readN8n } from './n8n-http.js'
import { flowStatuses, type FlowReport, type FlowRun, type FlowRunPage, type FlowSearch, type FlowSource, type FlowStats, type FlowSummary } from './n8n-flow-types.js'
import { executionCollection, type StoredExecution } from './n8n-sync.js'
import type { N8nConnections, N8nStoredConnection } from './n8n-types.js'
import type { Collection, Condition, RecordStore, Value, Where } from '../storage/record-store.js'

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
/** The runs of one monitored connection in scope: its selected workflows, from `lo` to `hi`, the status filter. */
type Part = { connection: N8nStoredConnection; lo: number; hi: number; where: Where }
type Scope = { days: number; from: number; parts: Part[] }
type Counts = { runs: number; failures: number; completed: number; lastRunMs: number | null; measured: number }
type Key = [occurredAt: number, sourceId: string, id: string]

const order = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0
const compareKeys = (a: Key, b: Key) => a[0] - b[0] || order(a[1], b[1]) || order(a[2], b[2])
// SQLite's NOCASE folds ASCII letters only.
const nocase = (text: string) => text.replace(/[A-Z]+/g, letters => letters.toLowerCase())

// The RecordStore has no joins: each connection is queried on its own and the results are combined in code.
function select(search: FlowSearch, now: number, connections: N8nStoredConnection[]): Scope {
  const { project, source, workflow } = search
  const days = search.days ?? 7
  const from = now - days * day
  const statuses = search.status ? executionStatuses[search.status] : []
  const parts = connections.filter(item => (!project || item.project === project) && (!source || item.id === source))
    .map(item => ({ ...item, workflows: item.workflows.filter(selected => !workflow || selected.id === workflow) }))
    .filter(item => item.workflows.length)
    .map((connection): Part => ({
      connection, lo: Math.max(from, now - connection.historyDays * day), hi: now,
      where: {
        connectionId: connection.id, url: connection.url, workflowId: { in: connection.workflows.map(item => item.id) },
        ...(statuses.length ? { status: { in: statuses } } : {}),
      },
    }))
  return { days, from, parts }
}

/** The part's filter, with more conditions on `occurredAt` (a `gte` here may only narrow the part's own). */
function at(part: Part, occurredAt: Exclude<Condition, Value | null> = {}, more: Where = {}): Where {
  return { ...part.where, ...more, occurredAt: { gte: part.lo, lte: part.hi, ...occurredAt } }
}

function flowRun(connection: N8nStoredConnection, row: StoredExecution): FlowRun {
  const { id, workflowId, status, mode, occurredAt, durationMs, retryOf } = row
  const name = connection.workflows.find(item => item.id === workflowId)?.name ?? workflowId
  return {
    id, sourceId: connection.id, project: connection.project, workflowId, name, status, mode, occurredAt, durationMs,
    retryOf, sourceLabel: label(connection.url),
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

/** A Context of the `RecordStore` Strategy for the Flows report, history, run detail and the event lookup. */
export class N8nFlowReport {
  private opened?: Promise<Collection<StoredExecution>>

  constructor(
    _db: DatabaseSync, // unused; the parameter goes when the sync stops writing the SQLite copy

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
    if (!connection || !row || !connection.workflows.some(item => item.id === row.workflowId)) {
      throw new SettingsError(404, 'This imported workflow run is unavailable.')
    }
    return n8nRunDetail(this.request, connection.url, connection.apiKey, flowRun(connection, row))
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
    const scope = select(search, now, await this.connections())
    const counts = await this.counts(scope)
    const [total, series, workflows] = await Promise.all([
      this.stats(scope, counts), this.series(scope),
      Promise.all(scope.parts.flatMap((part, index) => part.connection.workflows.map(async ({ id: workflowId, name, active }): Promise<FlowSummary> => {
        const { measured, ...stats } = counts[index].get(workflowId) ?? { runs: 0, failures: 0, completed: 0, lastRunMs: null, measured: 0 }
        const p95Ms = await this.p95([{ where: at(part, {}, { workflowId }), measured }])
        return {
          sourceId: part.connection.id, project: part.connection.project, workflowId, name, active, ...stats, p95Ms,
          sourceLabel: label(part.connection.url),
        }
      }))),
    ])
    workflows.sort((a, b) => (b.lastRunMs ?? -Infinity) - (a.lastRunMs ?? -Infinity) || order(nocase(a.name), nocase(b.name))
      || order(a.sourceId, b.sourceId) || order(a.workflowId, b.workflowId))
    return { fromMs: scope.from, toMs: now, total, series, workflows }
  }

  /** For each part, the counts of each of its workflows. */
  private async counts({ parts }: Scope): Promise<Map<string, Counts>[]> {
    const executions = await this.open()
    return Promise.all(parts.map(async (part) => {
      const [grouped, measured] = await Promise.all([
        executions.aggregate({
          where: at(part), groupBy: ['workflowId'],
          aggregate: { runs: { count: true }, failures: { sum: 'failed' }, completed: { sum: 'completed' }, lastRunMs: { max: 'occurredAt' } },
        }),
        executions.aggregate({ where: at(part, {}, { durationMs: { isNull: false } }), groupBy: ['workflowId'], aggregate: { measured: { count: true } } }),
      ])
      return new Map(grouped.map(row => [String(row.workflowId), {
        runs: Number(row.runs), failures: Number(row.failures ?? 0), completed: Number(row.completed ?? 0),
        lastRunMs: row.lastRunMs === null ? null : Number(row.lastRunMs),
        measured: Number(measured.find(item => item.workflowId === row.workflowId)?.measured ?? 0),
      }]))
    }))
  }

  private async stats(scope: Scope, counts?: Map<string, Counts>[]): Promise<FlowStats> {
    const all = (counts ?? await this.counts(scope)).map(part => [...part.values()])
    const sum = (field: 'runs' | 'failures' | 'completed' | 'measured', rows: Counts[]) => rows.reduce((total, row) => total + row[field], 0)
    const times = all.flat().flatMap(row => row.lastRunMs ?? [])
    return {
      runs: sum('runs', all.flat()), failures: sum('failures', all.flat()), completed: sum('completed', all.flat()),
      lastRunMs: times.length ? Math.max(...times) : null,
      p95Ms: await this.p95(scope.parts.map((part, index) => ({ where: at(part), measured: sum('measured', all[index]) }))),
    }
  }

  /** The measured run at rank `(95 · measured + 99) / 100` in ascending duration, over all the given filters. */
  private async p95(items: { where: Where; measured: number }[]): Promise<number | null> {
    const measured = items.reduce((total, item) => total + item.measured, 0)
    if (!measured) return null
    const executions = await this.open()
    const rank = Math.floor((95 * measured + 99) / 100)
    const timed = (where: Where) => ({ ...where, durationMs: { isNull: false } })
    if (items.length === 1) {
      const [row] = await executions.find({ where: timed(items[0].where), orderBy: [['durationMs', 'asc']], offset: rank - 1, limit: 1 })
      return row?.durationMs ?? null
    }
    // The same run counted from the top: the longest `measured − rank + 1` of each filter hold it.
    const top = measured - rank + 1
    const longest = (await Promise.all(items.filter(item => item.measured).map(item =>
      executions.find({ where: timed(item.where), orderBy: [['durationMs', 'desc']], limit: top }))))
      .flat().map(row => row.durationMs ?? 0).sort((a, b) => b - a)
    return longest[top - 1] ?? null
  }

  private async series({ days, from, parts }: Scope): Promise<FlowReport['series']> {
    const count = days === 1 ? 24 : days
    const width = days * day / count
    const executions = await this.open()
    return Promise.all(Array.from({ length: count }, async (_, index) => {
      const startMs = from + index * width
      const rows = (await Promise.all(parts.map(part => executions.aggregate({
        where: at(part, { gte: Math.max(part.lo, startMs), ...(index < count - 1 ? { lt: startMs + width } : {}) }),
        aggregate: { runs: { count: true }, failures: { sum: 'failed' } },
      })))).flat()
      return {
        startMs,
        runs: rows.reduce((total, row) => total + Number(row.runs ?? 0), 0),
        failures: rows.reduce((total, row) => total + Number(row.failures ?? 0), 0),
      }
    }))
  }

  async metrics(search: FlowSearch) {
    return this.stats(select(search, this.now(), await this.connections()))
  }

  async trend(search: FlowSearch) {
    const toMs = this.now()
    const scope = select(search, toMs, await this.connections())
    return { fromMs: scope.from, toMs, series: await this.series(scope) }
  }

  async history(search: FlowSearch, rawCursor: string | null): Promise<FlowRunPage> {
    const cursor = readCursor(rawCursor)
    const { parts } = select(search, this.now(), await this.connections())
    const executions = await this.open()
    // The newest runs of a part, plus every run in the millisecond of the last one: the order inside a millisecond is
    // then decided here, whatever the database's text collation.
    const newest = async (part: Part, occurredAt: Exclude<Condition, Value | null>) => {
      const rows = await executions.find({ where: at(part, occurredAt), orderBy: [['occurredAt', 'desc']], limit: limit + 1 })
      const edge = rows.length > limit ? rows[limit].occurredAt : undefined
      return edge === undefined ? rows : [...rows, ...await executions.find({ where: at(part, { ...occurredAt, eq: edge }) })]
    }
    const found = await Promise.all(parts.map(async (part) => {
      const rows = !cursor ? await newest(part, {}) : [
        ...await newest(part, { lt: cursor[0] }),
        ...order(part.connection.id, cursor[1]) <= 0 ? await executions.find({ where: at(part, { eq: cursor[0] }) }) : [],
      ]
      return [...new Map(rows.map(row => [row.id, row])).values()].map(row => flowRun(part.connection, row))
    }))
    const key = (run: FlowRun): Key => [run.occurredAt, run.sourceId, run.id]
    const rows = found.flat().filter(run => !cursor || compareKeys(key(run), cursor) < 0)
      .sort((a, b) => compareKeys(key(b), key(a)))
    const runs = rows.slice(0, limit)
    const last = runs.at(-1)
    return {
      runs,
      nextCursor: last && rows.length > limit
        ? Buffer.from(JSON.stringify([last.occurredAt, last.sourceId, last.id])).toString('base64url')
        : null,
    }
  }
}
