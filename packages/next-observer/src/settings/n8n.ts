import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'
import type { N8nConnection, N8nProbe, N8nStoredConnection, N8nTarget, N8nWorkflow } from './n8n-types.js'
import { readN8n } from './n8n-http.js'
import type { N8nFailure } from './n8n-flow-types.js'
import { N8nFlowReport } from './n8n-flow-report.js'
import { N8nSync } from './n8n-sync.js'
import { SettingsError } from './ai.js'

const workflow = z.object({ id: z.string().min(1).max(128), name: z.string(), active: z.boolean() })
const workflowPage = z.object({ data: z.array(workflow).max(100), nextCursor: z.string().max(4096).nullable() })
const executionPage = z.object({ data: z.array(z.object({ id: z.string().min(1).max(128) })).max(1) })
const target = z.strictObject({
  id: z.uuid().optional(),
  url: z.string().trim().min(1).max(2048),
  key: z.string().trim().min(1).max(4096).regex(/^[!-~]+$/).optional(),
})
const configuration = target.extend({
  project: z.string().trim().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/),
  historyDays: z.union([z.literal(1), z.literal(7), z.literal(30)]).optional(),
  workflowIds: z.array(workflow.shape.id).min(1).max(1000),
})

type StoredConnection = Omit<N8nConnection, 'workflows' | 'sync'> & { apiKey: string; selection: string }

function instanceUrl(input: string): string {
  let url: URL
  try { url = new URL(input) }
  catch { throw new SettingsError(400, 'Enter the n8n instance URL, including http:// or https://.') }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new SettingsError(400, 'Use an HTTP or HTTPS instance URL without credentials, query parameters or a fragment.')
  }
  return url.origin + url.pathname.replace(/\/+$/, '').replace(/\/api\/v1$/, '')
}

export class N8nSettings {
  private readonly sync: N8nSync
  readonly flows: N8nFlowReport

  constructor(private readonly db: DatabaseSync, private readonly request: typeof fetch = fetch) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS n8n_connections (
        id TEXT PRIMARY KEY, project TEXT NOT NULL, url TEXT NOT NULL, apiKey TEXT NOT NULL,
        checkedAt INTEGER NOT NULL, selection TEXT NOT NULL, historyDays INTEGER NOT NULL DEFAULT 7, UNIQUE (project, url)
      )
    `)
    if (!db.prepare('PRAGMA table_info(n8n_connections)').all().some(column => column.name === 'historyDays')) {
      db.exec('ALTER TABLE n8n_connections ADD COLUMN historyDays INTEGER NOT NULL DEFAULT 7')
    }
    const connections = (project?: string) => this.connections(project)
    this.sync = new N8nSync(db, connections, request)
    this.flows = new N8nFlowReport(db, connections, Date.now, request)
  }

  startSync(onFailure?: (event: N8nFailure) => Promise<void>) { return this.sync.start(onFailure) }

  /** The saved connections with their selected workflows, ordered by project and URL. Sync and Flows read them here. */
  async connections(project?: string): Promise<N8nStoredConnection[]> {
    return (this.db.prepare('SELECT * FROM n8n_connections WHERE (? IS NULL OR project = ?) ORDER BY project, url').all(project ?? null, project ?? null) as StoredConnection[])
      .map(({ selection, ...connection }) => ({ ...connection, workflows: z.array(workflow).parse(JSON.parse(selection)) }))
  }

  async list(project?: string): Promise<N8nConnection[]> {
    return (await this.connections(project)).map(({ apiKey, ...connection }) => ({ ...connection, sync: this.sync.status({ ...connection, apiKey }) }))
  }

  private resolve(input: N8nTarget) {
    const url = instanceUrl(input.url)
    const previous = input.id
      ? this.db.prepare('SELECT * FROM n8n_connections WHERE id = ?').get(input.id) as StoredConnection | undefined
      : undefined
    if (input.id && !previous) throw new SettingsError(404, 'This n8n connection no longer exists.')
    const key = input.key ?? (previous?.url === url ? previous.apiKey : undefined)
    if (!key) throw new SettingsError(400, 'Enter an API key for this n8n instance.')
    return { url, key, previous }
  }

  private async discover(url: string, key: string): Promise<N8nProbe> {
    const signal = AbortSignal.timeout(10_000)
    const read = (path: string) => readN8n(this.request, url, key, path, signal)
    const workflows = new Map<string, N8nWorkflow>()
    let cursor: string | null = null
    for (let page = 0; page < 10; page++) {
      const query = new URLSearchParams({ limit: '100' })
      if (cursor) query.set('cursor', cursor)
      const result = workflowPage.safeParse(await read('/workflows?' + query))
      if (!result.success) throw new SettingsError(502, 'The n8n API returned an invalid workflow list.')
      for (const item of result.data.data) workflows.set(item.id, item)
      cursor = result.data.nextCursor
      if (!cursor) break
    }
    const first = workflows.values().next().value
    if (first) {
      const detail = workflow.safeParse(await read('/workflows/' + encodeURIComponent(first.id)))
      if (!detail.success || detail.data.id !== first.id) throw new SettingsError(502, 'The n8n API returned invalid workflow details.')
    }
    const executions = executionPage.safeParse(await read('/executions?limit=1'))
    if (!executions.success) throw new SettingsError(502, 'The n8n API returned an invalid execution list.')
    const execution = executions.data.data[0]
    if (execution) {
      const detail = z.object({ id: z.string() }).safeParse(await read('/executions/' + encodeURIComponent(execution.id)))
      if (!detail.success || detail.data.id !== execution.id) throw new SettingsError(502, 'The n8n API returned invalid execution details.')
    }
    return { workflows: Array.from(workflows.values()), checkedAt: Date.now(), catalogPartial: Boolean(cursor) }
  }

  async test(raw: unknown) {
    const input = target.safeParse(raw)
    if (!input.success) throw new SettingsError(400, 'Enter a valid n8n URL and API key.')
    const { url, key } = this.resolve(input.data)
    return this.discover(url, key)
  }

  async save(raw: unknown): Promise<N8nConnection> {
    const input = configuration.safeParse(raw)
    if (!input.success) throw new SettingsError(400, 'Enter a project ID and select at least one n8n workflow.')
    const { url, key, previous } = this.resolve(input.data)
    const { project, workflowIds } = input.data
    const historyDays = input.data.historyDays ?? previous?.historyDays ?? 7
    const { checkedAt, workflows } = await this.discover(url, key)
    const selected = new Set(workflowIds)
    const matching = workflows.filter(item => selected.has(item.id))
    if (matching.length !== selected.size) throw new SettingsError(422, 'Some selected workflows are no longer available. Test the connection and select them again.')
    const collision = this.db.prepare('SELECT id FROM n8n_connections WHERE project = ? AND url = ?').get(project, url)
    if (collision && collision.id !== previous?.id) throw new SettingsError(409, 'This n8n instance is already connected to that project.')
    const id = previous?.id ?? randomUUID()
    const selection = JSON.stringify(matching)
    if (previous) {
      const change = this.db.prepare(`
        UPDATE n8n_connections SET project = ?, url = ?, apiKey = ?, checkedAt = ?, selection = ?, historyDays = ?
        WHERE id = ? AND project = ? AND url = ? AND apiKey = ? AND checkedAt = ? AND selection = ? AND historyDays = ?
      `).run(project, url, key, checkedAt, selection, historyDays, id, previous.project, previous.url, previous.apiKey, previous.checkedAt, previous.selection, previous.historyDays)
      if (!change.changes) throw new SettingsError(409, 'This connection changed. Reload Settings and try again.')
    } else {
      this.db.prepare('INSERT INTO n8n_connections (id, project, url, apiKey, checkedAt, selection, historyDays) VALUES (?, ?, ?, ?, ?, ?, ?)').run(id, project, url, key, checkedAt, selection, historyDays)
    }
    const connection = { id, project, url, checkedAt, historyDays, workflows: matching }
    return { ...connection, sync: this.sync.status({ ...connection, apiKey: key }) }
  }
}
