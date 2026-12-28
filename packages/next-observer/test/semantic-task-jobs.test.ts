import { afterEach, describe, expect, it, vi } from 'vitest'
import { startCollector, type Collector } from '../src/collector/server.js'
import { SemanticStore } from '../src/collector/semantic.js'
import type { DevelopmentTask } from '../src/collector/semantic-feedback-types.js'
import { SemanticTaskJobs } from '../src/collector/semantic-task-jobs.js'
import { SqliteRecordStore } from '../src/storage/sqlite-record-store.js'
import { MemoryRecordStore } from './contract/memory-record-store.js'

let collector: Collector | undefined
let store: SemanticStore | undefined
afterEach(async () => {
  await collector?.close()
  store?.close()
  collector = undefined
  store = undefined
})

const task = (status: DevelopmentTask['status'], app = 'shop'): DevelopmentTask => ({
  schema: 'next-observer/development-task@1', id: 'a'.repeat(32), title: 'Chart', status, conflicts: [],
  evidence: [{ id: 'f1', app, sessionId: 's1', checkpointId: 'c2', problem: 'p', resolution: { requirement: 'r', acceptance: 'a', topic: 't' } }],
})

describe.each([
  ['in memory', () => MemoryRecordStore.open()],
  ['in SQLite', () => SqliteRecordStore.open(':memory:')],
])('the task job queue %s', (_, open) => {
  it('starts a job only for an approved task of the same application, and hands it out once', async () => {
    const jobs = new SemanticTaskJobs(open())
    await expect(jobs.enqueue(task('draft'), 'shop', 'implement')).rejects.toThrow('approve the task')
    await expect(jobs.enqueue(task('approved', 'other'), 'shop', 'implement')).rejects.toThrow('another application')
    await expect(jobs.enqueue(task('approved'), 'shop', 'github')).rejects.toThrow('GitHub publishing')
    const job = await jobs.enqueue(task('approved'), 'shop', 'implement')
    expect(job).toMatchObject({ taskId: task('approved').id, action: 'implement', status: 'queued' })
    // The same job again, not a second one.
    expect((await jobs.enqueue(task('approved'), 'shop', 'implement')).id).toBe(job.id)
    expect(await jobs.claim('other')).toBeUndefined()
    // Both look for the oldest queued job before either takes it: only one gets it.
    const [a, b] = await Promise.all([jobs.claim('shop'), jobs.claim('shop')])
    expect([a, b].filter(Boolean)).toHaveLength(1)
    expect(await jobs.claim('shop')).toBeUndefined()
    expect(await jobs.list(job.taskId, 'shop')).toMatchObject([{ id: job.id, status: 'running' }])
  })

  it('takes a result only from the worker holding the claim, and queues a failed job again', async () => {
    const jobs = new SemanticTaskJobs(open())
    const job = await jobs.enqueue(task('approved'), 'shop', 'implement')
    const claim = (await jobs.claim('shop'))!
    await expect(jobs.finish('shop', job.id, 'stale-token', true, { message: 'done' })).rejects.toThrow('no longer active')
    expect(await jobs.finish('shop', job.id, claim.token, false, { message: 'tests failed' })).toMatchObject({ status: 'failed', result: { message: 'tests failed' } })
    await expect(jobs.finish('shop', job.id, claim.token, true, { message: 'again' })).rejects.toThrow('no longer active')
    expect(await jobs.enqueue(task('approved'), 'shop', 'implement')).toMatchObject({ id: job.id, status: 'queued' })
    expect((await jobs.claim('shop'))?.id).toBe(job.id)
  })

  it('gives a GitHub job only to a worker for its repository, and fails a claim whose lease ran out', async () => {
    const jobs = new SemanticTaskJobs(open())
    const job = await jobs.enqueue(task('approved'), 'shop', 'github', 'owner/repo')
    expect(await jobs.claim('shop')).toBeUndefined()
    expect(await jobs.claim('shop', 'owner/other')).toBeUndefined()
    const claim = (await jobs.claim('shop', 'owner/repo'))!
    expect(claim).toMatchObject({ id: job.id, action: 'github' })
    vi.useFakeTimers({ now: Date.now() + 16 * 60_000 })
    try {
      expect(await jobs.list(job.taskId, 'shop', 'owner/repo')).toMatchObject([{ status: 'failed', result: { message: expect.stringContaining('worker stopped') } }])
      await expect(jobs.finish('shop', job.id, claim.token, true, { message: 'late' })).rejects.toThrow('no longer active')
    } finally { vi.useRealTimers() }
  })
})

describe('the task workflow over HTTP', () => {
  it('answers a worker with null on an empty queue, then with the job and its task', async () => {
    store = new SemanticStore(':memory:')
    const point = (sequence: number, reason: string) => store!.append(JSON.stringify({
      schema: 'next-observer/semantic-checkpoint@1', app: 'shop', sessionId: 's1', id: `c${sequence}`,
      previousId: sequence > 1 ? `c${sequence - 1}` : null, sequence, timestamp: 100 + sequence, reason, state: { route: '/', components: [] },
    }))
    await point(1, 'initial')
    await point(2, 'feedback')
    const feedback = await store.product.create({ app: 'shop', sessionId: 's1', checkpointId: 'c2', author: 'Owner', problem: 'No chart', desired: 'Show a chart', clarify: false })
    await store.product.change(feedback.id, { action: 'approve' })
    const draft = await store.product.consolidate({ ids: [feedback.id] })
    await store.product.editTask(draft.id, { title: 'Chart', approve: true })
    const workerKey = 'local-worker-key-used-in-test'
    collector = await startCollector({ port: 0, semantic: store, taskWorkflow: { app: 'shop', workerKey }, uiDir: false })
    const post = async (path: string, body: unknown, headers: Record<string, string> = {}) =>
      (await fetch(collector!.url + path, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) })).json()
    const claim = () => post('/api/semantic/worker/claim', { app: 'shop' }, { 'x-observe-worker-key': workerKey })
    expect(await claim()).toBeNull()
    expect(await post(`/api/semantic/tasks/${draft.id}/workflow`, { action: 'implement' })).toMatchObject({ status: 'queued' })
    const work = await claim()
    expect(work).toMatchObject({ action: 'implement', task: { id: draft.id, status: 'approved' } })
    expect(await post('/api/semantic/worker/finish', { id: work.id, token: work.token, ok: true, result: { message: 'Implemented' } }, { 'x-observe-worker-key': workerKey }))
      .toMatchObject({ status: 'succeeded' })
    const workflow = await (await fetch(`${collector.url}/api/semantic/tasks/${draft.id}/workflow`)).json()
    expect(workflow).toMatchObject({ enabled: true, jobs: [{ id: work.id, status: 'succeeded', result: { message: 'Implemented' } }] })
  })
})
