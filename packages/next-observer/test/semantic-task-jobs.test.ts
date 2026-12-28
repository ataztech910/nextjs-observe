import { afterEach, describe, expect, it } from 'vitest'
import { startCollector, type Collector } from '../src/collector/server.js'
import { SemanticStore } from '../src/collector/semantic.js'
import type { DevelopmentTask } from '../src/collector/semantic-feedback-types.js'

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

describe('the task job queue', () => {
  it('starts a job only for an approved task of the same application, and hands it out once', async () => {
    store = new SemanticStore(':memory:')
    await expect(store.jobs.enqueue(task('draft'), 'shop', 'implement')).rejects.toThrow('approve the task')
    await expect(store.jobs.enqueue(task('approved', 'other'), 'shop', 'implement')).rejects.toThrow('another application')
    await expect(store.jobs.enqueue(task('approved'), 'shop', 'github')).rejects.toThrow('GitHub publishing')
    const job = await store.jobs.enqueue(task('approved'), 'shop', 'implement')
    expect(job).toMatchObject({ taskId: task('approved').id, action: 'implement', status: 'queued' })
    // The same job again, not a second one.
    expect((await store.jobs.enqueue(task('approved'), 'shop', 'implement')).id).toBe(job.id)
    expect(await store.jobs.claim('other')).toBeUndefined()
    const [a, b] = await Promise.all([store.jobs.claim('shop'), store.jobs.claim('shop')])
    expect([a, b].filter(Boolean)).toHaveLength(1)
    expect(await store.jobs.claim('shop')).toBeUndefined()
    expect(await store.jobs.list(job.taskId, 'shop')).toMatchObject([{ id: job.id, status: 'running' }])
  })

  it('takes a result only from the worker holding the claim, and queues a failed job again', async () => {
    store = new SemanticStore(':memory:')
    const job = await store.jobs.enqueue(task('approved'), 'shop', 'implement')
    const claim = (await store.jobs.claim('shop'))!
    await expect(store.jobs.finish('shop', job.id, 'stale-token', true, { message: 'done' })).rejects.toThrow('no longer active')
    expect(await store.jobs.finish('shop', job.id, claim.token, false, { message: 'tests failed' })).toMatchObject({ status: 'failed', result: { message: 'tests failed' } })
    await expect(store.jobs.finish('shop', job.id, claim.token, true, { message: 'again' })).rejects.toThrow('no longer active')
    expect(await store.jobs.enqueue(task('approved'), 'shop', 'implement')).toMatchObject({ id: job.id, status: 'queued' })
    expect((await store.jobs.claim('shop'))?.id).toBe(job.id)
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
