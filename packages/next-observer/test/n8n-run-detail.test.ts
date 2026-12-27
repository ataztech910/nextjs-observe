import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { N8nFlowReport } from '../src/settings/n8n-flow-report.js'
import { N8nSync } from '../src/settings/n8n-sync.js'
import { MemoryRecordStore } from './contract/memory-record-store.js'

const source = '00000000-0000-4000-8000-000000000001'
const url = 'https://workflows.example.test/n8n'
const dbs: DatabaseSync[] = []

const graph = {
  id: 'one',
  nodes: ['Trigger', 'Condition', 'Taken', 'Untaken'].map((name, i) => ({
    name, type: 'n8n-nodes-base.noOp', position: [i * 200, 0],
    parameters: { payload: 'sensitive workflow configuration' },
  })),
  connections: {
    Trigger: { main: [[{ node: 'Condition', type: 'main', index: 0 }]] },
    Condition: { main: [[{ node: 'Taken', type: 'main', index: 0 }], [{ node: 'Taken', type: 'main', index: 0 }, { node: 'Untaken', type: 'main', index: 0 }]] },
  },
}

function fixture() {
  const db = new DatabaseSync(':memory:')
  dbs.push(db)
  new N8nSync(db, MemoryRecordStore.open(), async () => [])
  const connection = { id: source, project: 'alpha', url, apiKey: 'private-key', checkedAt: 1, historyDays: 7 as const, workflows: [{ id: 'one', name: 'Orders', active: true }] }
  const loaded = async (project?: string) => [connection].filter(item => !project || item.project === project)
  const add = (id: string, instance = url, workflow = 'one', status = 'success') => db.prepare(`
    INSERT INTO n8n_executions (connectionId,url,id,workflowId,status,mode,occurredAt,startedAt,stoppedAt,checkedAt,pending)
    VALUES (?,?,?,?,?,'webhook',1000,1000,1100,1100,0)`).run(source, instance, id, workflow, status)
  add('42')
  return { add, report: (fetch: typeof globalThis.fetch) => new N8nFlowReport(db, loaded, Date.now, fetch) }
}

afterEach(() => {
  for (const db of dbs.splice(0)) db.close()
})

describe('n8n workflow run details', () => {
  it('uses the historical snapshot and marks only the output referenced by the recorded attempt', async () => {
    const { report } = fixture()
    const fetch = vi.fn<typeof globalThis.fetch>(async (input, init) => {
      expect(String(input)).toBe(url + '/api/v1/executions/42?includeData=true&redactExecutionData=true')
      expect(new Headers(init?.headers).get('x-n8n-api-key')).toBe('private-key')
      return Response.json({
        id: '42', workflowId: 'one', status: 'success', workflowVersionId: 'version-one', workflowData: graph, customData: { trace_id: 'a'.repeat(32), secret: 'private metadata' },
        data: { resultData: { runData: {
          Taken: [
            { startTime: 1050, executionTime: 2, executionIndex: 2, executionStatus: 'success', source: [{ previousNode: 'Condition', previousNodeOutput: 0 }], data: { body: 'private payload' } },
            { startTime: 1050, executionTime: 1, executionIndex: 3, executionStatus: 'success', source: [{ previousNode: 'Condition', previousNodeOutput: 0 }] },
          ],
          Trigger: [{ startTime: 1000, executionTime: 1, executionIndex: 0, executionStatus: 'success', source: [] }],
          Condition: [{ startTime: 1000, executionTime: 3, executionIndex: 1, executionStatus: 'success', source: [{ previousNode: 'Trigger', previousNodeOutput: 0 }] }],
        } } },
      })
    })
    const detail = await report(fetch).detail(source, '42')
    expect(fetch).toHaveBeenCalledOnce()
    expect(detail.graph.kind).toBe('snapshot')
    expect(detail.graph.version).toBe('version-one')
    expect(detail.graph.nodes.find(node => node.name === 'Untaken')?.status).toBe('skipped')
    expect(detail.graph.edges.filter(edge => edge.observed)).toMatchObject([
      { to: 'Condition', output: 0 }, { to: 'Taken', output: 0 },
    ])
    expect(detail.graph.edges.find(edge => edge.to === 'Taken' && edge.output === 1)?.observed).toBe(false)
    expect(detail.steps.map(step => [step.node, step.attempt])).toEqual([['Trigger', 1], ['Condition', 1], ['Taken', 1], ['Taken', 2]])
    expect(detail.traceId).toBe('a'.repeat(32))
    expect(JSON.stringify(detail)).not.toContain('private metadata')
    expect(detail.n8nUrl).toBe(url + '/workflow/one/executions/42')
    expect(JSON.stringify(detail)).not.toMatch(/private payload|sensitive workflow configuration|private-key/)
  })

  it('shows redacted error types and no unconfirmed skipped nodes in a failed execution', async () => {
    const { report } = fixture()
    const fetch = vi.fn<typeof globalThis.fetch>(async () => Response.json({
      id: '42', workflowId: 'one', status: 'error', workflowData: graph, data: { resultData: {
        redactedError: { type: 'NodeOperationError', message: 'do not copy raw user data' },
        runData: { Condition: [{ executionStatus: 'error', redactedError: { type: 'NodeOperationError' }, error: { message: 'sensitive details' } }] },
      } },
    }))
    const detail = await report(fetch).detail(source, '42')
    expect(detail.errorType).toBe('NodeOperationError')
    expect(detail.steps[0]).toMatchObject({ node: 'Condition', status: 'error', errorType: 'NodeOperationError' })
    expect(detail.graph.nodes.find(node => node.name === 'Untaken')?.status).toBe('no-data')
    expect(JSON.stringify(detail)).not.toMatch(/sensitive details|raw user data/)
  })

  it('distinguishes an alternate output from a downstream node that failed to produce data', async () => {
    const { report } = fixture()
    const workflowData = {
      ...graph,
      nodes: [...graph.nodes, { name: 'Downstream' }],
      connections: { ...graph.connections, Taken: { main: [[{ node: 'Downstream', type: 'main', index: 0 }]] } },
    }
    const fetch = vi.fn<typeof globalThis.fetch>(async () => Response.json({
      id: '42', workflowId: 'one', status: 'error', workflowData, data: { resultData: { runData: {
        Condition: [{ executionStatus: 'success', data: { main: [[{ json: 'private value' }], []] } }],
        Taken: [{ executionStatus: 'error', source: [{ previousNode: 'Condition', previousNodeOutput: 0 }] }],
      } } },
    }))
    const detail = await report(fetch).detail(source, '42')
    expect(detail.graph.nodes.find(node => node.name === 'Untaken')?.status).toBe('skipped')
    expect(detail.graph.nodes.find(node => node.name === 'Downstream')?.status).toBe('no-data')
  })

  it('shows an explicitly current graph when n8n no longer has the execution', async () => {
    const { report } = fixture()
    const fetch = vi.fn<typeof globalThis.fetch>(async input => String(input).includes('/executions/')
      ? new Response(null, { status: 404 }) : Response.json(graph))
    const result = await report(fetch).detail(source, '42')
    expect(result.note).toMatch(/no longer available/)
    expect(result.steps).toEqual([])
    expect(result.graph.kind).toBe('current')
    expect(result.graph.edges.every(edge => !edge.observed)).toBe(true)
    expect(result.graph.nodes.every(node => node.status === 'no-data')).toBe(true)
  })

  it('keeps the recorded graph when no workflow coordinates are available', async () => {
    const { report } = fixture()
    const fetch = vi.fn<typeof globalThis.fetch>(async input => String(input).includes('/executions/')
      ? Response.json({ id: '42', workflowId: 'one', data: { resultData: {
        runData: {
          Trigger: [{ executionStatus: 'success' }],
          Taken: [{ executionStatus: 'success', source: [{ previousNode: 'Trigger' }] }],
        },
      } } })
      : new Response(null, { status: 404 }))
    const result = await report(fetch).detail(source, '42')
    expect(result.graph.kind).toBe('recorded')
    expect(result.graph.nodes.map(node => node.name)).toEqual(['Trigger', 'Taken'])
    expect(result.graph.edges).toMatchObject([{ from: 'Trigger', to: 'Taken', observed: true }])
  })

  it('does not contact n8n for runs from replaced sources or workflows no longer monitored', async () => {
    const { report, add } = fixture()
    add('43', 'https://old.example.test')
    add('44', url, 'removed')
    const fetch = vi.fn<typeof globalThis.fetch>()
    const flows = report(fetch)
    await expect(flows.detail(source, '43')).rejects.toThrow('This imported workflow run is unavailable.')
    await expect(flows.detail(source, '44')).rejects.toThrow('This imported workflow run is unavailable.')
    expect(fetch).not.toHaveBeenCalled()
  })

  it('rejects an oversized response and retains access to the run summary', async () => {
    const { report } = fixture()
    const fetch = vi.fn<typeof globalThis.fetch>(async input => String(input).includes('/executions/')
      ? new Response(' '.repeat(4 * 1024 * 1024 + 1)) : new Response(null, { status: 404 }))
    const detail = await report(fetch).detail(source, '42')
    expect(detail.note).toMatch(/more execution data/)
    expect(detail.run.id).toBe('42')
    expect(detail.graph.kind).toBe('unavailable')
  })
})
