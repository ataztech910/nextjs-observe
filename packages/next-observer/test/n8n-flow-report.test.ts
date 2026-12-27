import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it } from 'vitest'
import { flowFilters, N8nFlowReport } from '../src/settings/n8n-flow-report.js'
import { executionCollection } from '../src/settings/n8n-sync.js'
import { MemoryRecordStore } from './contract/memory-record-store.js'

const now = Date.UTC(2026, 11, 22)
const day = 86_400_000
const first = '00000000-0000-4000-8000-000000000001'
const second = '00000000-0000-4000-8000-000000000002'
const url = 'https://workflows.example.test/n8n'
const dbs: DatabaseSync[] = []

async function fixture() {
  const db = new DatabaseSync(':memory:')
  dbs.push(db)
  const store = MemoryRecordStore.open()
  const executions = await executionCollection(store)
  const workflow = (id: string, name: string) => ({ id, name, active: true })
  const connections = [
    { id: first, project: 'alpha', url, apiKey: 'private-key', checkedAt: now, historyDays: 7 as const, workflows: [workflow('one', 'Orders'), workflow('empty', 'No runs yet')] },
    { id: second, project: 'beta', url, apiKey: 'private-key', checkedAt: now, historyDays: 1 as const, workflows: [workflow('one', 'Invoices')] },
  ]
  const loaded = async (project?: string) => connections.filter(item => !project || item.project === project)
  async function add(id: string, options: { source?: string; instance?: string; workflow?: string; status?: string; age?: number; duration?: number; retryOf?: string } = {}) {
    const { source = first, instance = url, workflow = 'one', status = 'success', age = 56_789, duration, retryOf = null } = options
    const time = now - age
    const completed = ['success', 'error', 'crashed'].includes(status)
    await executions.insert({
      connectionId: source, url: instance, id, workflowId: workflow, status, mode: 'webhook', occurredAt: time, startedAt: time,
      stoppedAt: duration === undefined ? null : time + duration, waitTill: null, retryOf, checkedAt: now,
      pending: status === 'running' || status === 'waiting', unavailable: false, failed: Number(status === 'error' || status === 'crashed'),
      completed: Number(completed), durationMs: completed && duration !== undefined ? duration : null,
    })
  }
  return { report: new N8nFlowReport(db, store, loaded, () => now), add }
}

afterEach(() => {
  for (const db of dbs.splice(0)) db.close()
})

describe('Flows reports', () => {
  it('uses the same project, workflow, period and status scope for chart, totals and history', async () => {
    const { report, add } = await fixture()
    await add('a', { duration: 100 })
    await add('b', { status: 'error', duration: 200, retryOf: 'a' })
    await add('c', { status: 'waiting', duration: 250 })
    await add('d', { status: 'crashed', age: 2 * day, duration: 300 })
    await add('e', { source: second, duration: 900 })
    await add('f', { source: second, age: 2 * day, duration: 1000 })
    await add('g', { instance: 'https://replaced.example.test', duration: 420 })
    await add('h', { workflow: 'removed', duration: 450 })

    const all = await report.report({ days: 7 })
    expect(all.total).toMatchObject({ runs: 5, failures: 2, completed: 4, p95Ms: 900 })
    expect(all.series.reduce((count, bucket) => count + bucket.runs, 0)).toBe(all.total.runs)
    expect(all.workflows.find(row => row.workflowId === 'empty')).toMatchObject({ runs: 0, lastRunMs: null, p95Ms: null })
    expect((await report.history({}, null)).runs).toHaveLength(5)
    expect(JSON.stringify(await report.sources())).not.toContain('private-key')
    expect((await report.report({ source: second, days: 7 })).total).toMatchObject({ runs: 1, p95Ms: 900 })

    const filtered = { project: 'alpha', source: first, workflow: 'one', days: 1, status: 'failed' } as const
    const page = await report.report(filtered)
    expect(page.total).toMatchObject({ runs: 1, failures: 1, completed: 1, p95Ms: 200 })
    expect(page.workflows).toHaveLength(1)
    expect(page.series).toHaveLength(24)
    expect(page.series.at(-1)).toMatchObject({ runs: 1, failures: 1 })
    expect((await report.history(filtered, null)).runs).toMatchObject([{ id: 'b', retryOf: 'a', status: 'error' }])
    const waiting = await report.report({ status: 'waiting' })
    expect(waiting.total).toMatchObject({ runs: 1, completed: 0, p95Ms: null })
  })

  it('paginates executions with matching timestamps without duplicates or leaking old instance IDs', async () => {
    const { report, add } = await fixture()
    for (let id = 1; id <= 28; id++) await add(`run-${id}`, { source: id % 2 ? first : second })
    await add('retired', { instance: 'https://retired.example.test' })
    const page = await report.history({}, null)
    expect(page.runs).toHaveLength(25)
    expect(page.nextCursor).toBeTruthy()
    const older = await report.history({}, page.nextCursor)
    expect(older.nextCursor).toBeNull()
    expect(older.runs).toHaveLength(3)
    const keys = [...page.runs, ...older.runs].map(run => `${run.sourceId}/${run.id}`)
    expect(new Set(keys).size).toBe(28)
    expect(keys.some(key => key.includes('retired'))).toBe(false)
    await expect(report.history({}, 'not-an-encoded-cursor')).rejects.toThrow('Invalid Flows history cursor.')
  })

  it('pages through more runs of one connection in one millisecond than a page holds, in order', async () => {
    const { report, add } = await fixture()
    for (let id = 1; id <= 30; id++) await add(`run-${id}`)
    for (let id = 1; id <= 5; id++) await add(`other-${id}`, { source: second })
    await add('older', { age: 60_000 })
    const keys: string[] = []
    let cursor: string | null = null
    do {
      const page: Awaited<ReturnType<typeof report.history>> = await report.history({}, cursor)
      keys.push(...page.runs.map(run => `${run.occurredAt}/${run.sourceId}/${run.id}`))
      cursor = page.nextCursor
    } while (cursor)
    expect(keys).toHaveLength(36)
    expect(keys).toEqual([...keys].sort().reverse())
    expect(keys.at(-1)).toContain('/older')
  })

  it('validates URL filters before querying owner data', () => {
    expect(flowFilters(new URLSearchParams('project=alpha&days=30&status=waiting'))).toMatchObject({ project: 'alpha', days: 30, status: 'waiting' })
    expect(() => flowFilters(new URLSearchParams('days=999'))).toThrow('Invalid Flows filters.')
    expect(() => flowFilters(new URLSearchParams('status=unknown'))).toThrow('Invalid Flows filters.')
  })
})
