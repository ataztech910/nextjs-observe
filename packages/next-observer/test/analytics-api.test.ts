import { afterEach, describe, expect, it } from 'vitest'
import { startCollector, type Collector } from '../src/collector/index.js'
import { SemanticStore } from '../src/collector/semantic.js'

let collector: Collector | undefined
let semantic: SemanticStore | undefined
afterEach(async () => {
  await collector?.close()
  semantic?.close()
  collector = undefined
  semantic = undefined
})

const NOW = Date.now()
async function record(s: SemanticStore, session: string, routes: string[], action?: string) {
  const steps = [...routes.map((route) => ({ route })), ...(action ? [{ route: routes.at(-1)!, action }] : [])]
  for (const [i, step] of steps.entries()) await s.append(JSON.stringify({
    schema: 'next-observer/semantic-checkpoint@1', app: 'shop', sessionId: session, id: `${session}-${i + 1}`,
    previousId: i ? `${session}-${i}` : null, sequence: i + 1, timestamp: NOW - 60_000 + i * 2000,
    reason: i === 0 ? 'initial' : 'action' in step ? 'action' : 'navigation',
    state: { route: step.route, components: [] }, ...('action' in step ? { action: { type: step.action } } : {}),
  }))
}

async function start(extra: Parameters<typeof startCollector>[0] = {}) {
  semantic = new SemanticStore(':memory:')
  await record(semantic, 'a', ['/', '/markets/btc'], 'market.open-venue')
  await record(semantic, 'b', ['/'])
  collector = await startCollector({ port: 0, uiDir: false, semantic, ...extra })
  return collector
}
const call = (path: string, init: { body?: unknown; headers?: Record<string, string> } = {}) => fetch(`${collector!.url}${path}`, {
  method: init.body === undefined ? 'GET' : 'POST',
  headers: { ...(init.body === undefined ? {} : { 'content-type': 'application/json' }), ...init.headers },
  ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
})

describe('product analytics API', () => {
  it('creates a goal and reports its conversion; lists what the application records', async () => {
    await start()
    const created = await call('/api/analytics/goals', { body: { app: 'shop', kind: 'event', name: 'Opened a venue', conditions: [{ on: 'event', op: 'equals', value: 'market.open-venue' }] } })
    expect(created.status).toBe(201)
    const goal = await created.json() as { id: string }
    const report = await (await call('/api/analytics/conversions?app=shop')).json() as { bucketMs: number; goals: { goalId: string; sessions: number; convertedSessions: number; conversion: number }[] }
    expect(report.bucketMs).toBe(3_600_000)
    expect(report.goals).toMatchObject([{ goalId: goal.id, sessions: 2, convertedSessions: 1, conversion: 0.5 }])
    const catalog = await (await call('/api/analytics/catalog?app=shop')).json() as { routes: { route: string }[]; events: { type: string }[] }
    expect(catalog.routes.map((r) => r.route)).toEqual(['/', '/markets/btc'])
    expect(catalog.events.map((e) => e.type)).toEqual(['market.open-venue'])
    expect(await (await call('/api/analytics/apps')).json()).toEqual(['shop'])
    const detail = await (await call(`/api/analytics/goals/${goal.id}`)).json() as { goal: { id: string }; result: { conversion: number }; byEntry: { route: string }[]; visits: { session: string; reached: boolean }[]; bucketMs: number }
    expect(detail).toMatchObject({ goal: { id: goal.id }, result: { conversion: 0.5 }, bucketMs: 3_600_000 })
    expect(detail.visits.map((v) => [v.session, v.reached])).toEqual([['a', true], ['b', false]])
    expect((await call('/api/analytics/goals/0123456789abcdef')).status).toBe(404)
  })

  it('updates, archives, restores and deletes a goal', async () => {
    await start()
    const goal = await (await call('/api/analytics/goals', { body: { app: 'shop', kind: 'depth', name: 'Two pages', depth: 2 } })).json() as { id: string }
    const updated = await (await call(`/api/analytics/goals/${goal.id}`, { body: { action: 'update', goal: { app: 'shop', kind: 'depth', name: 'Three pages', depth: 3 } } })).json()
    expect(updated).toMatchObject({ name: 'Three pages', version: 2 })
    await call(`/api/analytics/goals/${goal.id}`, { body: { action: 'archive' } })
    expect(await (await call('/api/analytics/goals?app=shop')).json()).toEqual([])
    expect(await (await call('/api/analytics/goals?app=shop&archived=true')).json()).toHaveLength(1)
    await call(`/api/analytics/goals/${goal.id}`, { body: { action: 'restore' } })
    expect(await (await call('/api/analytics/goals?app=shop')).json()).toHaveLength(1)
    expect((await call(`/api/analytics/goals/${goal.id}`, { body: { action: 'delete' } })).status).toBe(200)
    expect((await call(`/api/analytics/goals/${goal.id}`, { body: { action: 'archive' } })).status).toBe(404)
  })

  it('refuses another origin, bad goals and bad periods; needs Semantic; stays behind the UI password', async () => {
    await start()
    expect((await call('/api/analytics/goals', { body: { app: 'shop', kind: 'depth', name: 'x', depth: 2 }, headers: { origin: 'https://evil.example' } })).status).toBe(403)
    expect((await call('/api/analytics/goals', { body: { app: 'shop', kind: 'depth', name: 'x', depth: 1 } })).status).toBe(400)
    expect((await call('/api/analytics/conversions?app=shop&fromMs=10&toMs=5')).status).toBe(400)
    expect((await call('/api/analytics/conversions')).status).toBe(400)
    await collector!.close()
    collector = await startCollector({ port: 0, uiDir: false })
    expect((await call('/api/analytics/goals')).status).toBe(404)
    await collector.close()
    collector = await startCollector({ port: 0, uiDir: false, semantic, uiPassword: 'secret' })
    expect((await call('/api/analytics/goals')).status).toBe(401)
  })
})

describe('a goal next to its traces, over the API', () => {
  it('joins the visits to the stored spans through the checkpoints\' trace ids', async () => {
    const { MemoryStorage } = await import('../src/collector/memory-storage.js')
    const storage = new MemoryStorage()
    semantic = new SemanticStore(':memory:')
    const traceId = 'a'.repeat(32)
    await semantic.append(JSON.stringify({ schema: 'next-observer/semantic-checkpoint@1', app: 'shop', appVersion: 'v2', sessionId: 'traced', id: 't-1',previousId: null, sequence: 1, timestamp: NOW - 60_000, reason: 'initial', state: { route: '/', components: [] }, traceId }))
    await record(semantic, 'untraced', ['/'])
    await storage.insertSpans([{ traceId, spanId: 'b'.repeat(16), parentSpanId: null, name: 'GET /', kind: 'server', service: 'shop', serviceVersion: 'v2', scope: null, startTimeMs: NOW - 60_500, durationMs: 80, status: 'error', statusMessage: 'boom', attributes: {}, resource: {}, events: [] }])
    collector = await startCollector({ port: 0, uiDir: false, semantic, storage })
    const goal = await semantic.goals.create({ app: 'shop', kind: 'depth', name: 'Two pages', depth: 2 })
    const res = await call(`/api/analytics/goals/${goal.id}/traces`)
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({
      visits: 2, examined: 2,
      cohorts: [{ cohort: 'errors', sessions: 1 }, { cohort: 'clean', sessions: 0 }, { cohort: 'unknown', sessions: 1 }],
      byVersion: [{ version: 'unknown', sessions: 1, requests: 0 }, { version: 'v2', sessions: 1, requests: 1, p95Ms: 80, errorRate: 1 }],
    })
    expect((await call('/api/analytics/goals/0123456789abcdef/traces')).status).toBe(404)
  })
})
