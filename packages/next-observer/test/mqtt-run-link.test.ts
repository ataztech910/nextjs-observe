import { DatabaseSync } from 'node:sqlite'
import { afterEach, expect, it, vi } from 'vitest'
import { OwnerAuthStore } from '../src/auth/owner-store.js'
import { MemoryStorage } from '../src/collector/memory-storage.js'
import { startCollector } from '../src/collector/server.js'
import { N8nFlowReport } from '../src/settings/n8n-flow-report.js'
import { N8nSettings } from '../src/settings/n8n.js'
import { executionCollection } from '../src/settings/n8n-sync.js'
import { MemoryRecordStore } from './contract/memory-record-store.js'

const at = Date.UTC(2026, 11, 25, 10)
const minute = 60_000
const alpha = '00000000-0000-4000-8000-000000000001'
const beta = '00000000-0000-4000-8000-000000000002'
const url = 'https://workflows.example.test'
const dbs: DatabaseSync[] = []
afterEach(() => { for (const db of dbs.splice(0)) db.close() })

/** Imported runs and the custom data n8n returns for each of them. */
async function fixture(runs: { id: string; source?: string; offset: number; eventId?: string; workflow?: string; status?: number }[]) {
  const db = new DatabaseSync(':memory:')
  dbs.push(db)
  const store = MemoryRecordStore.open()
  const executions = await executionCollection(store)
  const workflows = [{ id: 'devices', name: 'Device events', active: true }]
  const connections = [
    { id: alpha, project: 'shop', url, apiKey: 'alpha-key', checkedAt: at, historyDays: 7 as const, workflows },
    { id: beta, project: 'other', url, apiKey: 'beta-key', checkedAt: at, historyDays: 7 as const, workflows },
  ]
  const loaded = async (project?: string) => connections.filter(item => !project || item.project === project)
  for (const run of runs) {
    await executions.insert({
      connectionId: run.source ?? alpha, url, id: run.id, workflowId: run.workflow ?? 'devices', status: 'success', mode: 'trigger',
      occurredAt: at + run.offset, startedAt: at + run.offset, stoppedAt: null, waitTill: null, retryOf: null, checkedAt: at,
      pending: false, unavailable: false, failed: 0, completed: 1, durationMs: null,
    })
  }
  const transport = vi.fn<typeof fetch>(async input => {
    const id = decodeURIComponent(/\/executions\/([^?]+)/.exec(String(input))![1])
    const run = runs.find(item => item.id === id)!
    if (run.status) return new Response('{}', { status: run.status })
    return Response.json({ id, workflowId: run.workflow ?? 'devices', customData: run.eventId ? { event_id: run.eventId } : {} })
  })
  const looked = () => transport.mock.calls.map(([input]) => /\/executions\/([^?]+)/.exec(String(input))![1])
  return { report: new N8nFlowReport(db, store, loaded, () => at, transport), transport, looked }
}

it('opens the run whose custom data carries the event_id, not the closest run', async () => {
  const { report, transport, looked } = await fixture([
    { id: 'closest', offset: 1_000, eventId: 'evt-other' },
    { id: 'match', offset: 90_000, eventId: 'evt-1' },
    { id: 'other-project', source: beta, offset: 0, eventId: 'evt-1' },
    { id: 'unwatched', offset: 500, eventId: 'evt-1', workflow: 'not-selected' },
  ])
  await expect(report.findByEvent({ project: 'shop', eventId: 'evt-1', at: String(at) })).resolves.toEqual({ sourceId: alpha, runId: 'match' })
  expect(looked()).toEqual(['closest', 'match'])
  expect(String(transport.mock.calls[0][0])).toBe(url + '/api/v1/executions/closest?includeData=true&redactExecutionData=true')
  expect(new Headers(transport.mock.calls[0][1]?.headers).get('x-n8n-api-key')).toBe('alpha-key')
})

it('looks only within 10 minutes of the message and at most at 10 runs', async () => {
  const outside = await fixture([{ id: 'late', offset: 10 * minute + 1, eventId: 'evt-1' }, { id: 'early', offset: -10 * minute - 1, eventId: 'evt-1' }])
  await expect(outside.report.findByEvent({ project: 'shop', eventId: 'evt-1', at })).rejects.toMatchObject({
    status: 404, message: 'No n8n run with this event_id was found within 10 minutes of the message.',
  })
  expect(outside.transport).not.toHaveBeenCalled()

  const many = await fixture(Array.from({ length: 12 }, (_, index) => ({ id: `run-${index}`, offset: index * 1_000, eventId: index === 11 ? 'evt-1' : 'evt-x' })))
  await expect(many.report.findByEvent({ project: 'shop', eventId: 'evt-1', at })).rejects.toMatchObject({ status: 404 })
  expect(many.transport).toHaveBeenCalledTimes(10)
})

it('keeps looking past an n8n error and reports it when nothing matched', async () => {
  const found = await fixture([{ id: 'broken', offset: 0, status: 500 }, { id: 'match', offset: 2_000, eventId: 'evt-1' }])
  await expect(found.report.findByEvent({ project: 'shop', eventId: 'evt-1', at })).resolves.toEqual({ sourceId: alpha, runId: 'match' })
  const failed = await fixture([{ id: 'broken', offset: 0, status: 500 }, { id: 'miss', offset: 2_000, eventId: 'evt-x' }])
  await expect(failed.report.findByEvent({ project: 'shop', eventId: 'evt-1', at })).rejects.toMatchObject({ status: 502, message: 'The n8n API returned HTTP 500.' })
  await expect(failed.report.findByEvent({ project: 'shop', eventId: '', at })).rejects.toMatchObject({ status: 400 })
})

it('serves the lookup only to the signed-in owner', async () => {
  const ownerAuth = new OwnerAuthStore(':memory:')
  const db = new DatabaseSync(':memory:')
  dbs.push(db)
  const n8n = new N8nSettings(MemoryRecordStore.open(), db)
  const collector = await startCollector({ port: 0, ownerAuth, n8n, storage: new MemoryStorage(), uiDir: false })
  try {
    const base = collector.url
    const path = `/api/flows/runs/by-event?project=shop&eventId=evt-1&at=${at}`
    expect((await fetch(base + path, { headers: { origin: base } })).status).toBe(401)
    const signup = await fetch(base + '/api/auth/setup', {
      method: 'POST', headers: { origin: base, 'content-type': 'application/json' },
      body: JSON.stringify({ code: ownerAuth.setupCode, email: 'owner@example.test', password: 'Local password 42' }),
    })
    const headers = { origin: base, cookie: signup.headers.get('set-cookie')!.split(';')[0] }
    const missing = await fetch(base + path, { headers })
    expect(missing.status).toBe(404)
    expect(await missing.json()).toMatchObject({ error: 'No n8n run with this event_id was found within 10 minutes of the message.' })
    expect((await fetch(base + '/api/flows/runs/by-event?project=shop&at=1', { headers })).status).toBe(400)
  } finally {
    await collector.close(); ownerAuth.close()
  }
})
