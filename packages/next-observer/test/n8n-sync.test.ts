import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { N8nSettings } from '../src/settings/n8n.js'
import { executionCollection, N8nSync, syncProgressSchema } from '../src/settings/n8n-sync.js'
import { MemoryRecordStore } from './contract/memory-record-store.js'

const day = 86_400_000
const workflow = { id: 'one', name: 'Webhook', active: true }
const start = Date.UTC(2026, 11, 22)
const dbs: DatabaseSync[] = []

function run(id: string, age: number, status = 'success') {
  return {
    id, status, mode: 'webhook', workflowId: workflow.id, createdAt: new Date(start - age).toISOString(),
    startedAt: null, stoppedAt: null, waitTill: null, retryOf: null, data: { payload: 'must not be retained' },
  }
}

async function fixture() {
  let now = start
  let executions: typeof fetch = async () => Response.json({ data: [], nextCursor: null })
  const request = vi.fn<typeof fetch>(async (input, init) => {
    const url = new URL(String(input))
    if (url.pathname === '/api/v1/workflows') return Response.json({ data: [workflow], nextCursor: null })
    if (url.pathname.endsWith('/workflows/one')) return Response.json(workflow)
    return executions(input, init)
  })
  const db = new DatabaseSync(':memory:')
  dbs.push(db)
  const store = MemoryRecordStore.open()
  const settings = new N8nSettings(store, db, request)
  const sync = () => new N8nSync(db, store, (project, through) => settings.connections(project, through), request, () => now)
  const progress = () => store.collection<Record<string, unknown>>('n8n_sync_progress', syncProgressSchema)
  const connect = (url = 'https://workflows.example.test', historyDays: 1 | 7 | 30 = 1) =>
    settings.save({ url, project: 'demo', key: 'secret-key', workflowIds: ['one'], historyDays })
  const connection = await connect()
  return {
    db, store, settings, request, connection, connect,
    sync, progress,
    runs: async () => (await executionCollection(store)).find({ orderBy: [['id', 'asc']] }),
    status: async (id = connection.id, worker = sync()) => worker.status((await settings.connections()).find(item => item.id === id)!),
    route: (handler: typeof fetch) => { executions = handler },
    advance: (ms: number) => { now += ms },
  }
}

afterEach(() => {
  for (const db of dbs.splice(0)) db.close()
})

describe('n8n execution synchronization', () => {
  it('resumes a cursor after recreating the worker, applies the history limit and upserts overlaps', async () => {
    const f = await fixture()
    f.route(async input => {
      const url = new URL(String(input))
      expect(url.searchParams.get('includeData')).toBeNull()
      if (url.searchParams.get('status') === 'running') return Response.json({ data: [], nextCursor: null })
      return Response.json(url.searchParams.get('cursor') === 'page-2'
        ? { data: [run('2', 10_000), run('1', 2 * day)], nextCursor: null }
        : { data: [{ ...run('3', 0), createdAt: undefined, startedAt: new Date(start).toISOString() }], nextCursor: 'page-2' })
    })
    await f.sync().runOnce()
    expect(await f.status()).toMatchObject({ executions: 1, ready: 0 })
    await f.sync().runOnce()
    expect(await f.status()).toMatchObject({ executions: 2, ready: 1, lastSyncedAt: start })
    f.advance(30_001)
    await f.sync().runOnce()
    await f.sync().runOnce()
    expect((await f.runs()).map(item => item.id)).toEqual(['2', '3'])
    expect(await (await f.progress()).find())
      .toMatchObject([{ cursor: null, scanStartedAt: null, checkpointAt: start + 30_001 }])
  })

  it('preserves the import window if an existing connection is saved without a new period', async () => {
    const { connection, settings } = await fixture()
    const saved = await settings.save({
      id: connection.id, project: connection.project, url: connection.url, workflowIds: ['one'],
    })
    expect(saved.historyDays).toBe(1)
  })

  it('updates a known pending execution by ID when it disappears from the lists', async () => {
    const f = await fixture()
    f.route(async input => {
      const url = new URL(String(input))
      return Response.json({ data: url.searchParams.get('status') === 'running' ? [run('5', 0, 'running')] : [], nextCursor: null })
    })
    await f.sync().runOnce()
    expect(await f.runs()).toMatchObject([{ status: 'running', pending: true }])
    f.advance(31_000)
    f.route(async input => new URL(String(input)).pathname.endsWith('/executions/5')
      ? Response.json({ ...run('5', 0, 'error'), retryOf: 4, stoppedAt: new Date(start + 3000).toISOString() })
      : Response.json({ data: [], nextCursor: null }))
    await f.sync().runOnce()
    expect(await f.runs()).toMatchObject([{ id: '5', status: 'error', pending: false, retryOf: '4' }])
  })

  it('keeps a finished run finished when a stale page still lists it as running', async () => {
    const f = await fixture()
    f.route(async () => Response.json({ data: [run('5', 0, 'success')], nextCursor: null }))
    await f.sync().runOnce()
    f.advance(31_000)
    f.route(async () => Response.json({ data: [run('5', 0, 'running')], nextCursor: null }))
    await f.sync().runOnce()
    expect(await f.runs()).toMatchObject([{ id: '5', status: 'success', pending: false }])
  })

  it('opens a run imported by one observer in the run detail of another on the same store', async () => {
    const f = await fixture()
    const failed = { ...run('7', 0, 'error'), startedAt: new Date(start).toISOString(), stoppedAt: new Date(start + 250).toISOString() }
    f.route(async () => Response.json({ data: [failed], nextCursor: null }))
    await f.sync().runOnce()
    expect(await f.runs()).toMatchObject([{ id: '7', failed: 1, completed: 1, durationMs: 250 }])
    const otherDb = new DatabaseSync(':memory:')
    dbs.push(otherDb)
    const other = new N8nSettings(f.store, otherDb, f.request)
    expect((await other.flows.detail(f.connection.id, '7')).run).toMatchObject({ id: '7', status: 'error', name: 'Webhook', durationMs: 250 })
  })

  it('queues a newly failed run after the baseline and retries a failed dispatch without duplicating sync events', async () => {
    const f = await fixture()
    const historical = run('1', 60_000, 'error')
    const newFailure = run('2', 0, 'error')
    const send = vi.fn(async () => {})
    f.route(async input => Response.json({
      data: new URL(String(input)).searchParams.has('status') ? [] : [historical], nextCursor: null,
    }))
    await f.sync().runOnce(undefined, send)
    expect(send).not.toHaveBeenCalled()
    f.advance(31_000)
    f.route(async input => Response.json({
      data: new URL(String(input)).searchParams.has('status') ? [] : [newFailure, historical], nextCursor: null,
    }))
    send.mockRejectedValueOnce(new Error('temporary delivery state failure'))
    await f.sync().runOnce(undefined, send)
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ runId: '2', project: 'demo' }))
    const restarted = f.sync()
    await restarted.runOnce(undefined, send)
    expect(send).toHaveBeenCalledTimes(2)
    f.advance(31_000)
    await restarted.runOnce(undefined, send)
    expect(send).toHaveBeenCalledTimes(2)
  })

  it('keeps the cursor after an upstream failure and resumes it on retry', async () => {
    const f = await fixture()
    f.route(async input => {
      const url = new URL(String(input))
      if (url.searchParams.get('status') === 'running') return Response.json({ data: [], nextCursor: null })
      return Response.json({ data: [run('2', 0)], nextCursor: 'keep-this' })
    })
    await f.sync().runOnce()
    f.route(async () => Response.json({ error: 'private upstream body' }, { status: 429 }))
    await f.sync().runOnce()
    expect(await (await f.progress()).find())
      .toMatchObject([{ cursor: 'keep-this', lastSyncedAt: null }])
    expect((await f.status()).error).toMatch(/rate limiting/)
    f.advance(60_001)
    f.route(async input => {
      expect(new URL(String(input)).searchParams.get('cursor')).toBe('keep-this')
      return Response.json({ data: [run('1', 1000)], nextCursor: null })
    })
    await f.sync().runOnce()
    expect(await f.status()).toMatchObject({ executions: 2, error: null, ready: 1 })
  })

  it('drops a page fetched with connection settings that were saved meanwhile', async () => {
    const f = await fixture()
    let moved: Promise<unknown> | undefined
    f.route(async input => {
      if (new URL(String(input)).searchParams.get('limit') === '1') return Response.json({ data: [], nextCursor: null })
      moved ??= f.settings.save({ id: f.connection.id, url: 'https://moved.example.test', key: 'secret-key', project: 'demo', workflowIds: ['one'] })
      await moved
      return Response.json({ data: [run('1', 0)], nextCursor: null })
    })
    await f.sync().runOnce()
    expect(moved).toBeDefined()
    expect(await f.runs()).toEqual([])
  })

  it('drops a page when another worker advanced the progress while it was fetched', async () => {
    const f = await fixture()
    const advanced = {
      connectionId: f.connection.id, url: f.connection.url, workflowId: 'one', historyDays: 1, cursor: null, cutoff: null,
      lastSyncedAt: start, scanStartedAt: null, checkpointAt: start, dueAt: start + 30_000, error: null,
    }
    f.route(async () => {
      await (await f.progress()).put(advanced)
      return Response.json({ data: [run('1', 0)], nextCursor: null })
    })
    await f.sync().runOnce()
    expect(await (await f.progress()).find()).toEqual([advanced])
    expect(await f.runs()).toEqual([])
  })

  it('skips overlapping polls on one worker and isolates execution IDs across sources', async () => {
    const f = await fixture()
    const other = await f.connect('https://another.example.test')
    f.route(async input => {
      const url = new URL(String(input))
      if (url.searchParams.has('status')) return Response.json({ data: [], nextCursor: null })
      return Response.json({ data: [run('1', 0, url.hostname === 'another.example.test' ? 'error' : 'success')], nextCursor: null })
    })
    f.request.mockClear()
    const worker = f.sync()
    const first = worker.runOnce()
    expect(worker.runOnce()).toBe(first)
    await first
    expect(f.request).toHaveBeenCalledTimes(4)
    expect((await f.status(other.id, worker)).executions).toBe(1)
    expect((await f.status(f.connection.id, worker)).executions).toBe(1)
    expect((await f.runs()).map(item => item.status).sort()).toEqual(['error', 'success'])
  })
})
