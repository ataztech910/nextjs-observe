import type { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'
import { SettingsError } from './ai.js'
import { readN8n } from './n8n-http.js'
import type { N8nFailure } from './n8n-flow-types.js'
import type { N8nConnections, N8nHistoryDays, N8nStoredConnection, N8nSyncStatus } from './n8n-types.js'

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

const workflowsFromConnections = `
  FROM c
  LEFT JOIN n8n_sync_progress p
    ON p.connectionId = c.id AND p.url = c.url AND p.workflowId = c.workflowId AND p.historyDays = c.historyDays
`

export class N8nSync {
  private work?: Promise<void>
  private lastPrune?: number

  constructor(
    private readonly db: DatabaseSync,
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
      CREATE TABLE IF NOT EXISTS n8n_failure_events (
        sourceId TEXT NOT NULL, url TEXT NOT NULL, workflowId TEXT NOT NULL, runId TEXT NOT NULL, failedAt INTEGER NOT NULL,
        PRIMARY KEY (sourceId, url, runId)
      );
      CREATE TABLE IF NOT EXISTS n8n_sync_progress (
        connectionId TEXT NOT NULL, url TEXT NOT NULL, workflowId TEXT NOT NULL,
        historyDays INTEGER NOT NULL, cursor TEXT, cutoff INTEGER, lastSyncedAt INTEGER,
        scanStartedAt INTEGER, checkpointAt INTEGER,
        dueAt INTEGER NOT NULL, error TEXT,
        PRIMARY KEY (connectionId, url, workflowId)
      );
    `)
  }

  status(connection: N8nStoredConnection): N8nSyncStatus {
    const monitored = monitoredRows([connection])
    const { workflows, ready, lastSyncedAt, error } = this.db.prepare(`
      WITH c AS (${monitoredSql})
      SELECT count(*) AS workflows, count(p.lastSyncedAt) AS ready, min(p.lastSyncedAt) AS lastSyncedAt, max(p.error) AS error
      ${workflowsFromConnections}
    `).get(monitored) as Omit<N8nSyncStatus, 'executions'>
    const { executions } = this.db.prepare(`
      WITH c AS (${monitoredSql})
      SELECT count(*) AS executions FROM n8n_executions e
      JOIN c ON c.id = e.connectionId AND c.url = e.url AND c.workflowId = e.workflowId
      WHERE e.occurredAt >= ? - c.historyDays * ?
    `).get(monitored, this.now(), day) as { executions: number }
    return { workflows, ready, executions, lastSyncedAt: ready === workflows ? lastSyncedAt : null, error }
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
      this.db.prepare('DELETE FROM n8n_failure_events WHERE failedAt < ?').run(now - day)
      this.lastPrune = now
    }
    const jobs = this.db.prepare(`
      WITH c AS (${monitoredSql})
      SELECT c.id, c.url, c.apiKey, c.checkedAt, c.historyDays, c.workflowId,
        p.cursor, p.cutoff, p.lastSyncedAt, p.scanStartedAt, p.checkpointAt, coalesce(p.dueAt, 0) AS dueAt
      ${workflowsFromConnections}
      WHERE coalesce(p.dueAt, 0) <= ?
      ORDER BY coalesce(p.dueAt, 0), c.id, c.workflowId LIMIT 5
    `).all(monitoredRows(await this.connections()), now) as Job[]
    for (const job of jobs) {
      if (signal.aborted) break
      try { await this.syncPage(job, signal) }
      catch (error) {
        if (signal.aborted) break
        if (!(error instanceof SettingsError)) throw error
        await this.commit(job, () => {
          this.progress(job, { ...job, dueAt: this.now() + 60_000, error: error.message })
        })
      }
    }
    if (!signal.aborted && onFailure) await this.deliverFailures(onFailure)
  }

  private async deliverFailures(send: (event: N8nFailure) => Promise<void>) {
    const events = this.db.prepare(`
      WITH c AS (${monitoredSql})
      SELECT e.*, c.project, c.name
      FROM n8n_failure_events e JOIN c ON c.id = e.sourceId AND c.url = e.url AND c.workflowId = e.workflowId
      WHERE e.failedAt >= ? ORDER BY e.failedAt LIMIT 4
    `).all(monitoredRows(await this.connections()), this.now() - day) as N8nFailure[]
    await Promise.allSettled(events.map(async event => {
      await send(event)
      this.db.prepare('DELETE FROM n8n_failure_events WHERE sourceId = ? AND url = ? AND runId = ?')
        .run(event.sourceId, event.url, event.runId)
    }))
  }

  // The connection comes from the Context, so it is checked just before the SQLite transaction, not inside it, until
  // the sync progress joins it in one RecordStore transaction: a page fetched with settings saved in between keeps
  // the old URL or historyDays, which every query filters out.
  private async commit(job: Job, write: () => void) {
    const connection = (await this.connections()).find(item => item.id === job.id)
    if (!connection || connection.url !== job.url || connection.apiKey !== job.apiKey || connection.checkedAt !== job.checkedAt
      || connection.historyDays !== job.historyDays || !connection.workflows.some(item => item.id === job.workflowId)) return
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const progress = this.db.prepare(`
        SELECT dueAt, cursor FROM n8n_sync_progress WHERE connectionId = ? AND url = ? AND workflowId = ? AND historyDays = ?
      `).get(job.id, job.url, job.workflowId, job.historyDays) as { dueAt: number; cursor: string | null } | undefined
      if ((progress?.dueAt ?? 0) === job.dueAt && (progress?.cursor ?? null) === job.cursor) write()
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
      const active = this.db.prepare(`
        SELECT id FROM n8n_executions WHERE connectionId = ? AND url = ? AND workflowId = ?
          AND pending = 1 AND unavailable = 0 AND occurredAt >= ?
        ORDER BY checkedAt, id LIMIT 8
      `).all(job.id, job.url, job.workflowId, oldest) as { id: string }[]
      for (const { id } of active) {
        if (runs.has(id)) continue
        const run = await detail(id)
        if (run) runs.set(id, run)
        else missing.push(id)
      }
    }
    if (stop.aborted) return
    const syncedAt = this.now()
    await this.commit(job, () => {
      for (const run of runs.values()) this.upsert(job, run, syncedAt)
      for (const id of missing) {
        this.db.prepare('UPDATE n8n_executions SET unavailable = 1 WHERE connectionId = ? AND url = ? AND id = ?').run(job.id, job.url, id)
      }
      this.progress(job, {
        cursor: more ? page.nextCursor : null,
        cutoff: more ? cutoff : null,
        scanStartedAt: more ? scanStartedAt : null,
        checkpointAt: more ? job.checkpointAt : scanStartedAt,
        lastSyncedAt: more ? job.lastSyncedAt : syncedAt,
        dueAt: more ? syncedAt : syncedAt + pollInterval,
        error: null,
      })
    })
  }

  private upsert(job: Job, run: Execution, checkedAt: number) {
    if (job.lastSyncedAt !== null && failed.has(run.status)) {
      this.db.prepare(`
        INSERT INTO n8n_failure_events (sourceId, url, workflowId, runId, failedAt)
        SELECT ?, ?, ?, ?, ? WHERE NOT EXISTS (
          SELECT 1 FROM n8n_executions WHERE connectionId = ? AND url = ? AND id = ? AND status IN ('error', 'crashed')
        ) ON CONFLICT DO NOTHING
      `).run(job.id, job.url, job.workflowId, run.id, run.stoppedAt ?? run.occurredAt, job.id, job.url, run.id)
    }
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

  private progress(job: Job, state: Pick<Job, 'cursor' | 'cutoff' | 'lastSyncedAt' | 'scanStartedAt' | 'checkpointAt'> & {
    dueAt: number; error: string | null
  }) {
    this.db.prepare(`
      INSERT INTO n8n_sync_progress (connectionId, url, workflowId, historyDays, cursor, cutoff, lastSyncedAt,
        scanStartedAt, checkpointAt, dueAt, error)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(connectionId, url, workflowId) DO UPDATE SET historyDays = excluded.historyDays,
        cursor = excluded.cursor, cutoff = excluded.cutoff, lastSyncedAt = excluded.lastSyncedAt,
        scanStartedAt = excluded.scanStartedAt, checkpointAt = excluded.checkpointAt,
        dueAt = excluded.dueAt, error = excluded.error
    `).run(job.id, job.url, job.workflowId, job.historyDays, state.cursor, state.cutoff, state.lastSyncedAt,
      state.scanStartedAt, state.checkpointAt, state.dueAt, state.error)
  }
}
