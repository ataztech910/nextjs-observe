import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it } from 'vitest'
import { flowFilters, N8nFlowReport } from '../src/settings/n8n-flow-report.js'
import { N8nSync } from '../src/settings/n8n-sync.js'
import { MemoryRecordStore } from './contract/memory-record-store.js'

const now = Date.UTC(2026, 11, 22)
const day = 86_400_000
const first = '00000000-0000-4000-8000-000000000001'
const second = '00000000-0000-4000-8000-000000000002'
const url = 'https://workflows.example.test/n8n'
const dbs: DatabaseSync[] = []

function fixture() {
  const db = new DatabaseSync(':memory:')
  dbs.push(db)
  new N8nSync(db, MemoryRecordStore.open(), async () => [])
  const workflow = (id: string, name: string) => ({ id, name, active: true })
  const connections = [
    { id: first, project: 'alpha', url, apiKey: 'private-key', checkedAt: now, historyDays: 7 as const, workflows: [workflow('one', 'Orders'), workflow('empty', 'No runs yet')] },
    { id: second, project: 'beta', url, apiKey: 'private-key', checkedAt: now, historyDays: 1 as const, workflows: [workflow('one', 'Invoices')] },
  ]
  const loaded = async (project?: string) => connections.filter(item => !project || item.project === project)
  const insert = db.prepare(`
    INSERT INTO n8n_executions (connectionId, url, id, workflowId, status, mode, occurredAt, startedAt, stoppedAt, checkedAt, pending, retryOf)
    VALUES (?, ?, ?, ?, ?, 'webhook', ?, ?, ?, ?, ?, ?)
  `)
  function add(id: string, options: { source?: string; instance?: string; workflow?: string; status?: string; age?: number; duration?: number; retryOf?: string } = {}) {
    const { source = first, instance = url, workflow = 'one', status = 'success', age = 56_789, duration, retryOf = null } = options
    const time = now - age
    insert.run(source, instance, id, workflow, status, time, time, duration === undefined ? null : time + duration, now,
      Number(status === 'running' || status === 'waiting'), retryOf)
  }
  return { report: new N8nFlowReport(db, MemoryRecordStore.open(), loaded, () => now), add }
}

afterEach(() => {
  for (const db of dbs.splice(0)) db.close()
})

describe('Flows reports', () => {
  it('uses the same project, workflow, period and status scope for chart, totals and history', async () => {
    const { report, add } = fixture()
    add('a', { duration: 100 })
    add('b', { status: 'error', duration: 200, retryOf: 'a' })
    add('c', { status: 'waiting', duration: 250 })
    add('d', { status: 'crashed', age: 2 * day, duration: 300 })
    add('e', { source: second, duration: 900 })
    add('f', { source: second, age: 2 * day, duration: 1000 })
    add('g', { instance: 'https://replaced.example.test', duration: 420 })
    add('h', { workflow: 'removed', duration: 450 })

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
    const { report, add } = fixture()
    for (let id = 1; id <= 28; id++) add(`run-${id}`, { source: id % 2 ? first : second })
    add('retired', { instance: 'https://retired.example.test' })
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

  it('validates URL filters before querying owner data', () => {
    expect(flowFilters(new URLSearchParams('project=alpha&days=30&status=waiting'))).toMatchObject({ project: 'alpha', days: 30, status: 'waiting' })
    expect(() => flowFilters(new URLSearchParams('days=999'))).toThrow('Invalid Flows filters.')
    expect(() => flowFilters(new URLSearchParams('status=unknown'))).toThrow('Invalid Flows filters.')
  })
})
