import { request as httpRequest } from 'node:http'
import { DatabaseSync } from 'node:sqlite'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { expect, it, vi } from 'vitest'
import { OwnerAuthStore, SqliteOwnerData } from '../src/auth/owner-store.js'
import { MemoryStorage } from '../src/collector/memory-storage.js'
import { startCollector } from '../src/collector/server.js'
import { demoSpans } from '../src/debug/demo.js'
import { McpKeys } from '../src/mcp/keys.js'
import { N8nSettings } from '../src/settings/n8n.js'
import { executionCollection } from '../src/settings/n8n-sync.js'
import { MemoryAuthStore } from './contract/memory-auth-store.js'
import { MemoryRecordStore } from './contract/memory-record-store.js'

const alpha = '00000000-0000-4000-8000-000000000001'
const beta = '00000000-0000-4000-8000-000000000002'

it('stores hashes, expires assistant keys and restricts key creation to monitored projects', async () => {
  const db = new DatabaseSync(':memory:')
  let now = 1_000
  const keys = new McpKeys(SqliteOwnerData.prepare(db), () => now)
  try {
    await expect(keys.change({ action: 'create', label: 'Client', project: 'beta' }, new Set(['alpha']))).rejects.toThrow('Choose a monitored project.')
    const token = (await keys.change({ action: 'create', label: 'Client', project: 'alpha' }, new Set(['alpha'])))!
    const entry = (await keys.list())[0]
    expect(await keys.authenticate('Bearer ' + token)).toBe('alpha')
    expect(JSON.stringify(db.prepare('SELECT * FROM mcp_keys').get())).not.toContain(token)
    expect(JSON.stringify(entry)).not.toContain(token)
    now = entry.expiresAt
    expect(await keys.authenticate('Bearer ' + token)).toBeUndefined()
    expect(await keys.change({ action: 'revoke', id: entry.id }, new Set())).toBeUndefined()
    await expect(keys.change({ action: 'revoke', id: entry.id }, new Set())).rejects.toThrow('The assistant key no longer exists.')
    expect(await keys.list()).toEqual([])
  } finally { db.close() }
})

it('works with the keys only through the AuthStore it is given, and setStrategy replaces it', async () => {
  const first = new MemoryAuthStore()
  const second = new MemoryAuthStore()
  const keys = new McpKeys(first, () => 1_000)
  const projects = new Set(['alpha'])
  const before = (await keys.change({ action: 'create', label: 'Before', project: 'alpha' }, projects))!
  expect((await first.listKeys()).map(key => key.label)).toEqual(['Before'])
  for (let i = 1; i < 20; i++) await keys.change({ action: 'create', label: `Key ${i}`, project: 'alpha' }, projects)
  await expect(keys.change({ action: 'create', label: 'Too many', project: 'alpha' }, projects)).rejects.toThrow('Revoke an assistant key before creating another.')
  keys.setStrategy(second)
  expect(await keys.authenticate('Bearer ' + before)).toBeUndefined()
  const after = (await keys.change({ action: 'create', label: 'After', project: 'alpha' }, projects))!
  expect(await keys.authenticate('Bearer ' + after)).toBe('alpha')
  expect((await keys.list()).map(key => key.label)).toEqual(['After'])
  expect(await first.listKeys()).toHaveLength(20)
})

it('interoperates with an SDK client and scopes every workflow read to the assistant project', async () => {
  const ownerAuth = new OwnerAuthStore(':memory:')
  const db = new DatabaseSync(':memory:')
  const storage = new MemoryStorage()
  const [span] = demoSpans(Date.now())
  await storage.insertSpans([span])
  const request = vi.fn<typeof fetch>(async input => {
    const url = new URL(String(input))
    if (url.pathname === '/api/v1/executions') return Response.json({ data: [], nextCursor: null })
    return Response.json({
      id: '9', workflowId: 'workflow', status: 'error', customData: { trace_id: span.traceId, secret: 'private metadata' },
      data: { resultData: { runData: { 'Failed step': [{ executionStatus: 'error', redactedError: { type: 'NodeError' }, data: { payload: 'private message' } }] } } },
    })
  })
  const records = MemoryRecordStore.open()
  const n8n = new N8nSettings(records, db, request)
  const connections = await records.collection('n8n_connections', {
    key: ['id'], unique: [['project', 'url']],
    fields: { id: 'text', project: 'text', url: 'text', apiKey: 'text', checkedAt: 'integer', historyDays: 'integer' },
  })
  const workflows = await records.collection('n8n_workflows', {
    key: ['connectionId', 'workflowId'],
    fields: { connectionId: 'text', workflowId: 'text', name: 'text', active: 'boolean', position: 'integer' },
  })
  const executions = await executionCollection(records)
  const t = Date.now() - 3_000
  for (const [id, project, name] of [[alpha, 'alpha', 'Alpha workflow'], [beta, 'beta', 'Private beta workflow']]) {
    const url = 'https://' + project + '.example.test'
    await connections.insert({ id, project, url, apiKey: 'n8n-private-key', checkedAt: t, historyDays: 7 })
    await workflows.insert({ connectionId: id, workflowId: 'workflow', name, active: true, position: 0 })
    db.prepare(`INSERT INTO n8n_executions
      (connectionId,url,id,workflowId,status,mode,occurredAt,startedAt,stoppedAt,checkedAt,pending)
      VALUES (?, ?, '9', 'workflow', 'error', 'webhook', ?, ?, ?, ?, 0)`).run(id, url, t, t, t + 10, t)
    db.prepare(`INSERT INTO n8n_executions
      (connectionId,url,id,workflowId,status,mode,occurredAt,startedAt,stoppedAt,checkedAt,pending)
      VALUES (?, ?, '8', 'workflow', 'success', 'webhook', ?, ?, ?, ?, 0)`).run(id, url, t - 1_000, t - 1_000, t - 990, t)
    for (const [run, status, at] of [['9', 'error', t], ['8', 'success', t - 1_000]] as const) {
      await executions.insert({
        connectionId: id, url, id: run, workflowId: 'workflow', status, mode: 'webhook', occurredAt: at, startedAt: at,
        stoppedAt: at + 10, waitTill: null, retryOf: null, checkedAt: t, pending: false, unavailable: false,
        failed: Number(status === 'error'), completed: 1, durationMs: 10,
      })
    }
  }
  const collector = await startCollector({ port: 0, ownerAuth, n8n, storage, uiDir: false })
  const client = new Client({ name: 'scope-test', version: '1' })
  try {
    const base = collector.url
    const anonymous = await fetch(base + '/mcp', { method: 'POST' })
    expect(anonymous.status).toBe(401)
    const signup = await fetch(base + '/api/auth/setup', {
      method: 'POST', headers: { origin: base, 'content-type': 'application/json' },
      body: JSON.stringify({ code: ownerAuth.setupCode, email: 'owner@example.test', password: 'Local password 42' }),
    })
    expect(signup.status).toBe(200)
    const cookie = signup.headers.get('set-cookie')!.split(';')[0]
    const headers = { origin: base, cookie, 'content-type': 'application/json' }
    const change = (body: object) => fetch(base + '/api/settings/mcp', { method: 'POST', headers, body: JSON.stringify(body) })
    expect((await change({ action: 'create', label: 'Private', project: 'missing' })).status).toBe(400)
    const enrolled = await change({ action: 'create', label: 'Alpha client', project: 'alpha' })
    expect(enrolled.status).toBe(200)
    const { endpoint, token, keys } = await enrolled.json() as { endpoint: string; token: string; keys: { id: string }[] }
    expect(endpoint).toBe(base + '/mcp')
    expect(await (await fetch(base + '/api/settings/mcp', { headers })).text()).not.toContain(token)

    const authorized = { Authorization: 'Bearer ' + token }
    expect((await fetch(endpoint, { method: 'POST', headers: { ...authorized, Origin: 'https://other.example' } })).status).toBe(403)
    expect((await fetch(base + '/api/flows/report', { headers: authorized })).status).toBe(401)
    await client.connect(new StreamableHTTPClientTransport(new URL(endpoint), { requestInit: { headers: authorized } }))
    const { tools } = await client.listTools()
    expect(tools.map(tool => tool.name).sort()).toEqual(['check_connection', 'get_flow_run', 'list_failed_runs', 'list_flows', 'list_runs'])
    expect(tools.every(tool => tool.annotations?.readOnlyHint === true)).toBe(true)
    const call = (name: string, args: Record<string, unknown> = {}) => client.callTool({ name, arguments: args })
    const summary = await call('check_connection')
    expect(summary.structuredContent).toMatchObject({
      project: 'alpha', settingsUrl: base + '/settings?section=integrations', sources: [{ sourceId: alpha }],
    })
    expect((await call('check_connection', { sourceId: beta })).isError).toBe(true)
    const workflows = await call('list_flows')
    expect(workflows.structuredContent).toMatchObject({ workflows: [{ name: 'Alpha workflow', sourceId: alpha }] })
    expect(JSON.stringify(workflows)).not.toContain('Private beta')
    const failures = await call('list_failed_runs')
    expect(failures.structuredContent).toMatchObject({ runs: [{ sourceId: alpha, id: '9', url: base + '/flows/' + alpha + '/runs/9' }] })
    expect((await call('list_failed_runs', { sourceId: beta })).structuredContent).toMatchObject({ runs: [] })
    const successes = await call('list_runs', { status: 'success', workflowId: 'workflow' })
    expect((successes.structuredContent as { runs: unknown[] }).runs).toEqual([expect.objectContaining({
      sourceId: alpha, id: '8', status: 'success', url: base + '/flows/' + alpha + '/runs/8',
    })])
    expect((await call('list_runs', { status: 'failed' })).structuredContent).toMatchObject({ runs: [{ id: '9' }] })
    expect((await call('list_runs', { status: 'success', sourceId: beta })).structuredContent).toMatchObject({ runs: [] })
    expect((await call('list_runs', { status: 'unknown' })).isError).toBe(true)
    expect((await call('get_flow_run', { sourceId: beta, runId: '9' })).isError).toBe(true)
    const run = await call('get_flow_run', { sourceId: alpha, runId: '9' })
    expect(run.structuredContent).toMatchObject({
      runId: '9', status: 'error', traceUrl: base + '/traces/' + span.traceId,
      steps: [{ node: 'Failed step', errorType: 'NodeError' }],
    })
    expect(JSON.stringify(run)).not.toMatch(/n8n-private-key|private message|private metadata/)
    expect((await change({ action: 'revoke', id: keys[0].id })).status).toBe(200)
    expect((await fetch(endpoint, { method: 'POST', headers: authorized })).status).toBe(401)
  } finally { await client.close(); await collector.close(); db.close(); ownerAuth.close() }
})

it('accepts a configured HTTPS endpoint only through the matching local reverse proxy request', async () => {
  const ownerAuth = new OwnerAuthStore(':memory:')
  const db = new DatabaseSync(':memory:')
  const collector = await startCollector({
    port: 0, ownerAuth, n8n: new N8nSettings(MemoryRecordStore.open(), db), publicUrl: 'https://observer.example', apiKey: 'ingest-key', uiDir: false,
  })
  const post = (host: string, proto: string) => new Promise<number | undefined>((resolve, reject) => {
    const req = httpRequest(collector.url + '/mcp', {
      method: 'POST', headers: { Host: host, 'X-Forwarded-Proto': proto },
    }, res => { res.resume(); resolve(res.statusCode) })
    req.on('error', reject)
    req.end()
  })
  try {
    expect(await post('observer.example', 'http')).toBe(403)
    expect(await post('other.example', 'https')).toBe(403)
    expect(await post('observer.example', 'https')).toBe(401)
  } finally { await collector.close(); db.close(); ownerAuth.close() }
})
