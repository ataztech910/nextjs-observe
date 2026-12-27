import type { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'
import { SettingsError } from './ai.js'
import { readN8n } from './n8n-http.js'
import type { N8nFailure } from './n8n-flow-types.js'
import type { N8nConnections, N8nHistoryDays, N8nStoredConnection, N8nSyncStatus } from './n8n-types.js'
import type { Collection, CollectionSchema, RecordStore } from '../storage/record-store.js'

const day = 86_400_000
const overlap = day
const pollInterval = 30_000
const executionId = z.union([z.string().min(1).max(128), z.number().safe().int().nonnegative()]).transform(String)
const timestamp = z.string().refine(value => Number.isFinite(Date.parse(value))).transform(Date.parse)
const execution = z.object({
  id: executionId, workflowId: z.string().min(1).max(128),
  status: z.string().min(1).max(32), mode: z.string().min(1).max(32),
  createdAt: timestamp.nullish(), startedAt: timestamp.nullish(), stoppedAt: timestamp.nullish(),
  waitTill: timestamp.nullish(), retryOf: executionId.nullish(),
})
const executionPage = z.object({
  data: z.array(execution).max(100), nextCursor: z.string().max(4096).nullable(),
})
const failed = new Set(['error', 'crashed'])
const pending = new Set(['new', 'running', 'waiting', 'unknown'])

type ExecutionFields = z.output<typeof execution>
type Execution = ExecutionFields & { occurredAt: number }

function timedExecution(run: ExecutionFields): Execution | undefined {
  const occurredAt = run.startedAt ?? run.createdAt ?? run.stoppedAt
  return occurredAt === undefined || occurredAt === null ? undefined : { ...run, occurredAt }
}
type Job = {
  id: string; url: string; apiKey: string; checkedAt: number; workflowId: string; historyDays: N8nHistoryDays
  cursor: string | null; cutoff: number | null; lastSyncedAt: number | null
  scanStartedAt: number | null; checkpointAt: number | null; dueAt: number
}
type Progress = Pick<Job, 'workflowId' | 'url' | 'historyDays' | 'cursor' | 'cutoff' | 'lastSyncedAt' | 'scanStartedAt' | 'checkpointAt' | 'dueAt'> & {
  connectionId: string; error: string | null
}
type FailureEvent = Omit<N8nFailure, 'project' | 'name'>
/** An imported run; `failed`, `completed` (0/1) and `durationMs` are derived when it is written, for the report. */
export type StoredExecution = {
  connectionId: string; url: string; id: string; workflowId: string; status: string; mode: string; occurredAt: number
  startedAt: number | null; stoppedAt: number | null; waitTill: number | null; retryOf: string | null; checkedAt: number
  pending: boolean; unavailable: boolean; failed: number; completed: number; durationMs: number | null
}
type Collections = { progress: Collection<Progress>; failures: Collection<FailureEvent>; executions: Collection<StoredExecution> }

export const syncProgressSchema: CollectionSchema = {
  key: ['connectionId', 'url', 'workflowId'],
  fields: {
    connectionId: 'text', url: 'text', workflowId: 'text', historyDays: 'integer', cursor: 'text', cutoff: 'integer',
    lastSyncedAt: 'integer', scanStartedAt: 'integer', checkpointAt: 'integer', dueAt: 'integer', error: 'text',
  },
}
const failureSchema: CollectionSchema = {
  key: ['sourceId', 'url', 'runId'], indexes: [['failedAt']],
  fields: { sourceId: 'text', url: 'text', workflowId: 'text', runId: 'text', failedAt: 'integer' },
}

const executionSchema: CollectionSchema = {
  key: ['connectionId', 'url', 'id'], indexes: [['connectionId', 'url', 'workflowId', 'occurredAt'], ['occurredAt']],
  fields: {
    connectionId: 'text', url: 'text', id: 'text', workflowId: 'text', status: 'text', mode: 'text', occurredAt: 'integer',
    startedAt: 'integer', stoppedAt: 'integer', waitTill: 'integer', retryOf: 'text', checkedAt: 'integer',
    pending: 'boolean', unavailable: 'boolean', failed: 'integer', completed: 'integer', durationMs: 'integer',
  },
}

export function executionCollection(store: RecordStore): Promise<Collection<StoredExecution>> {
  return store.collection<StoredExecution>('n8n_executions', executionSchema)
}

function collections(store: RecordStore): Promise<Collections> {
  return Promise.all([
    store.collection<Progress>('n8n_sync_progress', syncProgressSchema),
    store.collection<FailureEvent>('n8n_failure_events', failureSchema),
    executionCollection(store),
  ]).then(([progress, failures, executions]) => ({ progress, failures, executions }))
}

function storedExecution(job: Job, run: Execution, checkedAt: number): StoredExecution {
  const startedAt = run.startedAt ?? null
  const stoppedAt = run.stoppedAt ?? null
  const completed = run.status === 'success' || failed.has(run.status)
  return {
    connectionId: job.id, url: job.url, id: run.id, workflowId: run.workflowId, status: run.status, mode: run.mode,
    occurredAt: run.occurredAt, startedAt, stoppedAt, waitTill: run.waitTill ?? null, retryOf: run.retryOf ?? null,
    checkedAt, pending: pending.has(run.status), unavailable: false, failed: Number(failed.has(run.status)),
    completed: Number(completed),
    durationMs: completed && startedAt !== null && stoppedAt !== null && stoppedAt >= startedAt ? stoppedAt - startedAt : null,
  }
}

/** Insert, or update the stored copy unless it is already final and this one is still pending. */
async function upsertExecution(executions: Collection<StoredExecution>, record: StoredExecution) {
  if (await executions.insert(record)) return
  const { connectionId, url, id, workflowId: _workflow, occurredAt: _occurred, ...patch } = record
  await executions.update({ connectionId, url, id, ...(record.pending ? { pending: true } : {}) }, patch)
}

/** The progress of one monitored workflow; a row from another history period does not count. */
function progressOf(rows: Progress[], connection: N8nStoredConnection, workflowId: string) {
  return rows.find(row => row.connectionId === connection.id && row.url === connection.url
    && row.workflowId === workflowId && row.historyDays === connection.historyDays)
}

function progressRecord(job: Job, state: Pick<Job, 'cursor' | 'cutoff' | 'lastSyncedAt' | 'scanStartedAt' | 'checkpointAt'> & {
  dueAt: number; error: string | null
}): Progress {
  const { cursor, cutoff, lastSyncedAt, scanStartedAt, checkpointAt, dueAt, error } = state
  return { connectionId: job.id, url: job.url, workflowId: job.workflowId, historyDays: job.historyDays,
    cursor, cutoff, lastSyncedAt, scanStartedAt, checkpointAt, dueAt, error }
}

const order = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0

/** The selected workflows of these connections, one row each, as the JSON parameter of `monitoredSql`. */
export function monitoredRows(connections: N8nStoredConnection[]): string {
  return JSON.stringify(connections.flatMap(({ workflows, ...connection }) =>
    workflows.map(item => ({ ...connection, workflowId: item.id, name: item.name, active: item.active }))))
}

// The connections come from the N8nSettings Context (joined in code, as the RecordStore has no joins); until the
// executions leave SQLite, the queries read the loaded connections from one JSON parameter instead of a table.
export const monitoredSql = `
  SELECT json_extract(value, '$.id') AS id, json_extract(value, '$.project') AS project,
    json_extract(value, '$.url') AS url, json_extract(value, '$.apiKey') AS apiKey,
    json_extract(value, '$.checkedAt') AS checkedAt, json_extract(value, '$.historyDays') AS historyDays,
    json_extract(value, '$.workflowId') AS workflowId, json_extract(value, '$.name') AS name,
    json_extract(value, '$.active') AS active
  FROM json_each(?)
`

/**
 * A Context of the `RecordStore` Strategy for the sync progress, the queued failure events and the imported runs; the
 * runs are also copied to the SQLite `db` while the Flows report still reads them there.
 */
export class N8nSync {
  private work?: Promise<void>
  private lastPrune?: number
  private opened?: Promise<Collections>

  constructor(
    private readonly db: DatabaseSync,
    private store: RecordStore,
    private readonly connections: N8nConnections,
    private readonly request: typeof fetch = fetch,
    private readonly now = Date.now,
  ) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS n8n_executions (
        connectionId TEXT NOT NULL, url TEXT NOT NULL, id TEXT NOT NULL, workflowId TEXT NOT NULL,
        status TEXT NOT NULL, mode TEXT NOT NULL, occurredAt INTEGER NOT NULL, startedAt INTEGER,
        stoppedAt INTEGER, waitTill INTEGER, retryOf TEXT, checkedAt INTEGER NOT NULL,
        pending INTEGER NOT NULL, unavailable INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (connectionId, url, id)
      );
      CREATE INDEX IF NOT EXISTS n8n_execution_workflow ON n8n_executions (connectionId, url, workflowId, occurredAt);
      CREATE INDEX IF NOT EXISTS n8n_execution_retention ON n8n_executions (occurredAt);
    `)
  }

  setStrategy(store: RecordStore): void {
    this.store = store
    this.opened = undefined
  }

  private open(): Promise<Collections> {
    const store = this.store
    this.opened ??= collections(store).catch((error) => {
      if (this.store === store) this.opened = undefined
      throw error
    })
    return this.opened
  }

  private async progressRows(connections: N8nStoredConnection[]): Promise<Progress[]> {
    if (!connections.length) return []
    return (await this.open()).progress.find({ where: { connectionId: { in: connections.map(item => item.id) } } })
  }

  async status(connection: N8nStoredConnection): Promise<N8nSyncStatus> {
    const rows = await this.progressRows([connection])
    const synced = connection.workflows.map(item => progressOf(rows, connection, item.id))
    const times = synced.flatMap(row => row?.lastSyncedAt ?? [])
    const errors = synced.flatMap(row => row?.error ?? []).sort()
    const workflows = connection.workflows.length
    const [counted] = workflows ? await (await this.open()).executions.aggregate({
      where: {
        connectionId: connection.id, url: connection.url, workflowId: { in: connection.workflows.map(item => item.id) },
        occurredAt: { gte: this.now() - connection.historyDays * day },
      },
      aggregate: { executions: { count: true } },
    }) : []
    const executions = Number(counted?.executions ?? 0)
    return {
      workflows, ready: times.length, executions, error: errors.at(-1) ?? null,
      lastSyncedAt: times.length && times.length === workflows ? Math.min(...times) : null,
    }
  }

  start(onFailure?: (event: N8nFailure) => Promise<void>) {
    const stop = new AbortController()
    const tick = () => {
      void this.runOnce(stop.signal, onFailure).catch(error => console.error('[next-observer n8n sync]', error))
    }
    const timer = setInterval(tick, 5_000)
    timer.unref()
    tick()
    return async () => {
      clearInterval(timer)
      stop.abort()
      await this.work?.catch(() => undefined)
    }
  }

  runOnce(signal = new AbortController().signal, onFailure?: (event: N8nFailure) => Promise<void>): Promise<void> {
    this.work ??= this.run(signal, onFailure).finally(() => { this.work = undefined })
    return this.work
  }

  private async run(signal: AbortSignal, onFailure?: (event: N8nFailure) => Promise<void>) {
    const now = this.now()
    if (this.lastPrune === undefined || now - this.lastPrune >= day) {
      this.db.prepare('DELETE FROM n8n_executions WHERE occurredAt < ?').run(now - 30 * day)
      const { failures, executions } = await this.open()
      await executions.delete({ occurredAt: { lt: now - 30 * day } })
      await failures.delete({ failedAt: { lt: now - day } })
      this.lastPrune = now
    }
    const connections = await this.connections()
    const rows = await this.progressRows(connections)
    const jobs: Job[] = connections.flatMap(connection => connection.workflows.map(({ id: workflowId }) => {
      const row = progressOf(rows, connection, workflowId)
      const { id, url, apiKey, checkedAt, historyDays } = connection
      return {
        id, url, apiKey, checkedAt, historyDays, workflowId, cursor: row?.cursor ?? null, cutoff: row?.cutoff ?? null,
        lastSyncedAt: row?.lastSyncedAt ?? null, scanStartedAt: row?.scanStartedAt ?? null,
        checkpointAt: row?.checkpointAt ?? null, dueAt: row?.dueAt ?? 0,
      }
    })).filter(job => job.dueAt <= now)
      .sort((a, b) => a.dueAt - b.dueAt || order(a.id, b.id) || order(a.workflowId, b.workflowId)).slice(0, 5)
    for (const job of jobs) {
      if (signal.aborted) break
      try { await this.syncPage(job, signal) }
      catch (error) {
        if (signal.aborted) break
        if (!(error instanceof SettingsError)) throw error
        await this.commit(job, ({ progress }) => progress.put(progressRecord(job, { ...job, dueAt: this.now() + 60_000, error: error.message })))
      }
    }
    if (!signal.aborted && onFailure) await this.deliverFailures(onFailure)
  }

  private async deliverFailures(send: (event: N8nFailure) => Promise<void>) {
    const { failures } = await this.open()
    const monitored = await this.connections()
    const events = (await failures.find({ where: { failedAt: { gte: this.now() - day } }, orderBy: [['failedAt', 'asc']] }))
      .flatMap((event): N8nFailure[] => {
        const connection = monitored.find(item => item.id === event.sourceId && item.url === event.url)
        const workflow = connection?.workflows.find(item => item.id === event.workflowId)
        return connection && workflow ? [{ ...event, project: connection.project, name: workflow.name }] : []
      }).slice(0, 4)
    await Promise.allSettled(events.map(async event => {
      await send(event)
      await failures.delete({ sourceId: event.sourceId, url: event.url, runId: event.runId })
    }))
  }

  // Atomic place #8: a page (its runs, failure events and progress) is committed only while its connection and its
  // progress are unchanged, so once across observers. Until the Flows report reads the RecordStore, the same runs are
  // also copied to the SQLite table after the transaction commits.
  private async commit(job: Job, record: (collections: Collections) => Promise<void>, executions?: () => void) {
    const committed = await this.store.transaction(async (store) => {
      const connection = (await this.connections(undefined, store)).find(item => item.id === job.id)
      if (!connection || connection.url !== job.url || connection.apiKey !== job.apiKey || connection.checkedAt !== job.checkedAt
        || connection.historyDays !== job.historyDays || !connection.workflows.some(item => item.id === job.workflowId)) return false
      const opened = await collections(store)
      const row = await opened.progress.get({ connectionId: job.id, url: job.url, workflowId: job.workflowId })
      const current = row?.historyDays === job.historyDays ? row : undefined
      if ((current?.dueAt ?? 0) !== job.dueAt || (current?.cursor ?? null) !== job.cursor) return false
      await record(opened)
      return true
    })
    if (!committed || !executions) return
    this.db.exec('BEGIN IMMEDIATE')
    try {
      executions()
      this.db.exec('COMMIT')
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  private async syncPage(job: Job, stop: AbortSignal) {
    const signal = AbortSignal.any([stop, AbortSignal.timeout(12_000)])
    const read = (path: string, allowMissing = false) => readN8n(this.request, job.url, job.apiKey, path, signal, allowMissing)
    const detail = async (id: string): Promise<Execution | null> => {
      const remote = await read('/executions/' + encodeURIComponent(id), true)
      if (remote === null) return null
      const result = execution.safeParse(remote)
      const timed = result.success && timedExecution(result.data)
      if (!timed || timed.workflowId !== job.workflowId || timed.id !== id) {
        throw new SettingsError(502, 'The n8n API returned invalid execution details.')
      }
      return timed
    }
    const list = async (filters: Record<string, string>) => {
      const query = new URLSearchParams({ workflowId: job.workflowId, limit: '100', ...filters })
      const result = executionPage.safeParse(await read('/executions?' + query))
      if (!result.success || result.data.data.some(run => run.workflowId !== job.workflowId)) {
        throw new SettingsError(502, 'The n8n API returned an invalid execution page.')
      }
      const runs: Execution[] = []
      for (const row of result.data.data) {
        const run = timedExecution(row) ?? await detail(row.id)
        if (run) runs.push(run)
      }
      return { data: runs, nextCursor: result.data.nextCursor }
    }
    const now = this.now()
    const oldest = now - job.historyDays * day
    const scanStartedAt = job.scanStartedAt ?? now
    const cutoff = job.cutoff ?? Math.max(oldest, (job.checkpointAt ?? oldest) - overlap)
    const page = await list(job.cursor ? { cursor: job.cursor } : {})
    if (page.nextCursor && page.nextCursor === job.cursor) throw new SettingsError(502, 'The n8n API repeated the execution cursor.')
    const more = Boolean(page.nextCursor && (page.data.length === 0 || page.data.some(run => run.occurredAt >= cutoff)))
    const runs = new Map<string, Execution>()
    const missing: string[] = []
    if (!job.cursor) {
      const running = await list({ status: 'running' })
      for (const run of running.data) if (run.occurredAt >= oldest) runs.set(run.id, run)
    }
    for (const run of page.data) if (run.occurredAt >= cutoff) runs.set(run.id, run)
    if (!job.cursor) {
      const active = await (await this.open()).executions.find({
        where: {
          connectionId: job.id, url: job.url, workflowId: job.workflowId, pending: true, unavailable: false,
          occurredAt: { gte: oldest },
        },
        orderBy: [['checkedAt', 'asc'], ['id', 'asc']], limit: 8,
      })
      for (const { id } of active) {
        if (runs.has(id)) continue
        const run = await detail(id)
        if (run) runs.set(id, run)
        else missing.push(id)
      }
    }
    if (stop.aborted) return
    const syncedAt = this.now()
    await this.commit(job, async ({ progress, failures, executions }) => {
      // A failed run is queued once: only after the first sync, and only if it was not already recorded as failed.
      for (const run of job.lastSyncedAt === null ? [] : runs.values()) {
        if (!failed.has(run.status)) continue
        const stored = await executions.get({ connectionId: job.id, url: job.url, id: run.id })
        if (stored && failed.has(stored.status)) continue
        await failures.insert({ sourceId: job.id, url: job.url, workflowId: job.workflowId, runId: run.id, failedAt: run.stoppedAt ?? run.occurredAt })
      }
      for (const run of runs.values()) await upsertExecution(executions, storedExecution(job, run, syncedAt))
      for (const id of missing) await executions.update({ connectionId: job.id, url: job.url, id }, { unavailable: true })
      await progress.put(progressRecord(job, {
        cursor: more ? page.nextCursor : null,
        cutoff: more ? cutoff : null,
        scanStartedAt: more ? scanStartedAt : null,
        checkpointAt: more ? job.checkpointAt : scanStartedAt,
        lastSyncedAt: more ? job.lastSyncedAt : syncedAt,
        dueAt: more ? syncedAt : syncedAt + pollInterval,
        error: null,
      }))
    }, () => {
      for (const run of runs.values()) this.upsert(job, run, syncedAt)
      for (const id of missing) {
        this.db.prepare('UPDATE n8n_executions SET unavailable = 1 WHERE connectionId = ? AND url = ? AND id = ?').run(job.id, job.url, id)
      }
    })
  }

  private upsert(job: Job, run: Execution, checkedAt: number) {
    this.db.prepare(`
      INSERT INTO n8n_executions (connectionId, url, id, workflowId, status, mode, occurredAt, startedAt,
        stoppedAt, waitTill, retryOf, checkedAt, pending, unavailable)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
      ON CONFLICT(connectionId, url, id) DO UPDATE SET status = excluded.status, mode = excluded.mode,
        startedAt = excluded.startedAt, stoppedAt = excluded.stoppedAt, waitTill = excluded.waitTill,
        retryOf = excluded.retryOf, checkedAt = excluded.checkedAt, pending = excluded.pending, unavailable = 0
      WHERE n8n_executions.pending = 1 OR excluded.pending = 0
    `).run(job.id, job.url, run.id, run.workflowId, run.status, run.mode, run.occurredAt,
      run.startedAt ?? null, run.stoppedAt ?? null, run.waitTill ?? null, run.retryOf ?? null, checkedAt,
      Number(pending.has(run.status)))
  }
}
