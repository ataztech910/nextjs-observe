import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { N8nConnection, N8nProbe, N8nStoredConnection, N8nTarget, N8nWorkflow } from './n8n-types.js'
import { readN8n } from './n8n-http.js'
import type { N8nFailure } from './n8n-flow-types.js'
import { N8nFlowReport } from './n8n-flow-report.js'
import { N8nSync } from './n8n-sync.js'
import { SettingsError } from './ai.js'
import type { Collection, CollectionSchema, RecordStore } from '../storage/record-store.js'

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

type ConnectionRecord = Omit<N8nStoredConnection, 'workflows'>
type WorkflowRecord = { connectionId: string; workflowId: string; name: string; active: boolean; position: number }
type Collections = [Collection<ConnectionRecord>, Collection<WorkflowRecord>]

const connectionSchema: CollectionSchema = {
  key: ['id'], unique: [['project', 'url']],
  fields: { id: 'text', project: 'text', url: 'text', apiKey: 'text', checkedAt: 'integer', historyDays: 'integer' },
}
// The selected workflows of a connection; `position` keeps the order they were selected in.
const workflowSchema: CollectionSchema = {
  key: ['connectionId', 'workflowId'],
  fields: { connectionId: 'text', workflowId: 'text', name: 'text', active: 'boolean', position: 'integer' },
}

function collections(store: RecordStore): Promise<Collections> {
  return Promise.all([
    store.collection<ConnectionRecord>('n8n_connections', connectionSchema),
    store.collection<WorkflowRecord>('n8n_workflows', workflowSchema),
  ])
}

function instanceUrl(input: string): string {
  let url: URL
  try { url = new URL(input) }
  catch { throw new SettingsError(400, 'Enter the n8n instance URL, including http:// or https://.') }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new SettingsError(400, 'Use an HTTP or HTTPS instance URL without credentials, query parameters or a fragment.')
  }
  return url.origin + url.pathname.replace(/\/+$/, '').replace(/\/api\/v1$/, '')
}

/**
 * A Context of the `RecordStore` Strategy: the n8n connections and their selected workflows. The imported runs, the
 * failure events and the sync progress are in the same store, through `N8nSync` and `N8nFlowReport`.
 */
export class N8nSettings {
  private readonly sync: N8nSync
  readonly flows: N8nFlowReport
  private opened?: Promise<Collections>

  constructor(private store: RecordStore, private readonly request: typeof fetch = fetch) {
    const connections = (project?: string, through?: RecordStore) => this.connections(project, through)
    this.sync = new N8nSync(store, connections, request)
    this.flows = new N8nFlowReport(store, connections, Date.now, request)
  }

  setStrategy(store: RecordStore): void {
    this.store = store
    this.opened = undefined
    this.sync.setStrategy(store)
    this.flows.setStrategy(store)
  }

  private open(): Promise<Collections> {
    const store = this.store
    this.opened ??= collections(store).catch((error) => {
      if (this.store === store) this.opened = undefined
      throw error
    })
    return this.opened
  }

  startSync(onFailure?: (event: N8nFailure) => Promise<void>) { return this.sync.start(onFailure) }

  /** One sync, as `startSync` runs every 5 s: for an observer without timers (serverless). */
  syncOnce(onFailure?: (event: N8nFailure) => Promise<void>) { return this.sync.runOnce(undefined, onFailure) }

  /** The saved connections with their selected workflows, ordered by project and URL. Sync and Flows read them here. */
  async connections(project?: string, store?: RecordStore): Promise<N8nStoredConnection[]> {
    const [connections, workflows] = store ? await collections(store) : await this.open()
    const rows = await connections.find({ where: project === undefined ? {} : { project }, orderBy: [['project', 'asc'], ['url', 'asc']] })
    const selected = rows.length
      ? await workflows.find({ where: { connectionId: { in: rows.map(row => row.id) } }, orderBy: [['position', 'asc']] })
      : []
    return rows.map(row => ({
      ...row,
      workflows: selected.filter(item => item.connectionId === row.id).map(({ workflowId, name, active }) => ({ id: workflowId, name, active })),
    }))
  }

  async list(project?: string): Promise<N8nConnection[]> {
    return Promise.all((await this.connections(project)).map(async ({ apiKey, ...connection }) => ({ ...connection, sync: await this.sync.status({ ...connection, apiKey }) })))
  }

  private async resolve(input: N8nTarget) {
    const url = instanceUrl(input.url)
    const previous = input.id ? await (await this.open())[0].get({ id: input.id }) : undefined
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
    const { url, key } = await this.resolve(input.data)
    return this.discover(url, key)
  }

  async save(raw: unknown): Promise<N8nConnection> {
    const input = configuration.safeParse(raw)
    if (!input.success) throw new SettingsError(400, 'Enter a project ID and select at least one n8n workflow.')
    const { url, key, previous } = await this.resolve(input.data)
    const { project, workflowIds } = input.data
    const historyDays = input.data.historyDays ?? previous?.historyDays ?? 7
    const { checkedAt, workflows } = await this.discover(url, key)
    const selected = new Set(workflowIds)
    const matching = workflows.filter(item => selected.has(item.id))
    if (matching.length !== selected.size) throw new SettingsError(422, 'Some selected workflows are no longer available. Test the connection and select them again.')
    const id = previous?.id ?? randomUUID()
    const taken = new SettingsError(409, 'This n8n instance is already connected to that project.')
    // Atomic place #7: the connection is saved only if nobody changed it since it was read (`checkedAt` changes on
    // every save), and its workflows are replaced together with it.
    await this.store.transaction(async (store) => {
      const [connections, workflows] = await collections(store)
      const [collision] = await connections.find({ where: { project, url }, limit: 1 })
      if (collision && collision.id !== previous?.id) throw taken
      if (previous) {
        if (!await connections.update({ ...previous }, { project, url, apiKey: key, checkedAt, historyDays })) {
          throw new SettingsError(409, 'This connection changed. Reload Settings and try again.')
        }
        await workflows.delete({ connectionId: id })
      } else if (!await connections.insert({ id, project, url, apiKey: key, checkedAt, historyDays })) throw taken
      for (const [position, item] of matching.entries()) {
        await workflows.insert({ connectionId: id, workflowId: item.id, name: item.name, active: item.active, position })
      }
    })
    const connection = { id, project, url, checkedAt, historyDays, workflows: matching }
    return { ...connection, sync: await this.sync.status({ ...connection, apiKey: key }) }
  }
}
