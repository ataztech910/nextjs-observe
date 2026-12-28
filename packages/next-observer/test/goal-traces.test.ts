import { createHash } from 'node:crypto'
import { afterEach, describe, expect, it } from 'vitest'
import { cohortOf, failed, failedRequests, goalTraces } from '../src/collector/goal-traces.js'
import { MemoryStorage } from '../src/collector/memory-storage.js'
import { SemanticStore } from '../src/collector/semantic.js'
import type { NormalizedSpan } from '../src/collector/types.js'

const T0 = 1_700_000_000_000
const APP = 'site'
let store: SemanticStore | undefined
afterEach(() => store?.close())

// Readable trace names in the fixtures, real 32-hex trace ids in the data.
const tid = (name: string) => createHash('md5').update(name).digest('hex')
function span(o: Partial<NormalizedSpan> = {}): NormalizedSpan {
  return {
    spanId: 's1', parentSpanId: null, name: 'GET /', kind: 'server', service: 'site', serviceVersion: 'v1', scope: null,
    startTimeMs: T0, durationMs: 100, status: 'unset', statusMessage: null, attributes: {}, resource: {}, events: [], ...o, traceId: tid(o.traceId ?? 't1'),
  }
}

type Step = { at: number; route: string; action?: string; traceId?: string }
async function visit(s: SemanticStore, session: string, version: string, steps: Step[]) {
  for (const [i, step] of steps.entries()) await s.append(JSON.stringify({
    schema: 'next-observer/semantic-checkpoint@1', app: APP, appVersion: version, sessionId: session, id: `${session}-${i + 1}`,
    previousId: i ? `${session}-${i}` : null, sequence: i + 1, timestamp: step.at, reason: i === 0 ? 'initial' : step.action ? 'action' : 'navigation',
    state: { route: step.route, components: [] }, ...(step.action ? { action: { type: step.action } } : {}), ...(step.traceId ? { traceId: tid(step.traceId) } : {}),
  }))
}

describe('what counts as a failure', () => {
  it('is an error status or a 5xx answer, and a request failed when anything under it did', () => {
    expect(failed(span({ status: 'error' }))).toBe(true)
    expect(failed(span({ attributes: { 'http.status_code': 502 } }))).toBe(true)
    expect(failed(span({ attributes: { 'http.response.status_code': '503' } }))).toBe(true)
    expect(failed(span({ attributes: { 'http.status_code': 404 } }))).toBe(false)
    // Two requests of one trace (a browser's traceparent is their parent, not in the trace); the email under the first threw.
    const trace = [
      span({ spanId: 'r1', parentSpanId: 'browser' }), span({ spanId: 'c1', parentSpanId: 'r1' }), span({ spanId: 'e1', parentSpanId: 'c1', status: 'error' }),
      span({ spanId: 'r2', parentSpanId: 'browser' }),
    ]
    expect([...failedRequests(trace)]).toEqual(['r1'])
  })

  it('puts a visit by the failures before it reached the goal: one after the conversion cannot have kept it from converting', () => {
    const event = (timestamp: number, traceId: string | null) => ({ timestamp, pageView: true, route: '/', action: null, payload: null, traceId })
    const session = { session: 's', startMs: 0, browser: null, version: null, events: [event(0, 'early'), event(10, 'reach'), event(20, 'late')] }
    const broken = [span({ status: 'error' })]
    const ok = [span()]
    expect(cohortOf({ session, reachedAt: 10, traces: new Map() })).toBe('unknown')
    expect(cohortOf({ session, reachedAt: 10, traces: new Map([['early', ok], ['reach', broken], ['late', broken]]) })).toBe('clean')
    expect(cohortOf({ session, reachedAt: 10, traces: new Map([['early', broken], ['late', ok]]) })).toBe('errors')
    // Not converted: the whole visit counts.
    expect(cohortOf({ session, reachedAt: null, traces: new Map([['early', ok], ['late', broken]]) })).toBe('errors')
    // Traced, but nothing before the reach: no failure met.
    expect(cohortOf({ session, reachedAt: 0, traces: new Map([['early', broken]]) })).toBe('clean')
  })
})

describe('a goal next to its traces', () => {
  it('splits conversion by version with the p95 and failures of those visits, and every visit into exactly one cohort', async () => {
    store = new SemanticStore(':memory:')
    const storage = new MemoryStorage()
    // v1: two clean visits, one pays. v2: one paid despite a failed request, one failed to pay, one without trace ids,
    // one whose trace is gone (past retention).
    await visit(store, 'a', 'v1', [{ at: T0, route: '/', traceId: 'ta1' }, { at: T0 + 1000, route: '/', action: 'paid', traceId: 'ta2' }])
    await visit(store, 'b', 'v1', [{ at: T0 + 10, route: '/', traceId: 'tb1' }])
    await visit(store, 'c', 'v2', [{ at: T0 + 20, route: '/', traceId: 'tc1' }, { at: T0 + 2000, route: '/', action: 'paid', traceId: 'tc2' }])
    await visit(store, 'd', 'v2', [{ at: T0 + 30, route: '/', traceId: 'td1' }])
    await visit(store, 'e', 'v2', [{ at: T0 + 40, route: '/' }, { at: T0 + 50, route: '/', action: 'paid' }])
    await visit(store, 'f', 'v2', [{ at: T0 + 60, route: '/', traceId: 'gone' }])
    await storage.insertSpans([
      span({ traceId: 'ta1', spanId: 'a1', durationMs: 100 }), span({ traceId: 'ta2', spanId: 'a2', durationMs: 200 }),
      span({ traceId: 'tb1', spanId: 'b1', durationMs: 300 }),
      span({ traceId: 'tc1', spanId: 'c1', durationMs: 1000, serviceVersion: 'v2', attributes: { 'http.status_code': 500 } }), span({ traceId: 'tc2', spanId: 'c2', durationMs: 2000, serviceVersion: 'v2' }),
      span({ traceId: 'td1', spanId: 'd1', durationMs: 3000, serviceVersion: 'v2', status: 'error' }),
    ])
    const goal = await store.goals.create({ app: APP, kind: 'event', name: 'Paid', conditions: [{ on: 'event', op: 'equals', value: 'paid' }] })
    const result = await goalTraces(store.goals, storage, goal.id, T0 - 1, T0 + 60_000)
    expect(result).toMatchObject({ visits: 6, examined: 6 })
    expect(result.steps).toBeUndefined()
    expect(result.byVersion).toEqual([
      { version: 'v2', sessions: 4, convertedSessions: 2, conversion: 0.5, requests: 3, p95Ms: 3000, errorRate: 0.6667 },
      { version: 'v1', sessions: 2, convertedSessions: 1, conversion: 0.5, requests: 3, p95Ms: 300, errorRate: 0 },
    ])
    expect(result.cohorts).toEqual([
      { cohort: 'errors', sessions: 2, convertedSessions: 1, conversion: 0.5 },
      { cohort: 'clean', sessions: 2, convertedSessions: 1, conversion: 0.5 },
      { cohort: 'unknown', sessions: 2, convertedSessions: 1, conversion: 0.5 },
    ])
  })

  it('shows, for a funnel step, the failures and slow requests of the visits that stopped before it, next to those that went on', async () => {
    store = new SemanticStore(':memory:')
    const storage = new MemoryStorage()
    // All opened checkout; "x" and "y" stopped there after a failed or slow payment, "z" paid quickly.
    // x's failure on the product page, before checkout, is not about this step.
    await visit(store, 'x', 'v2', [{ at: T0, route: '/product', traceId: 'x0' }, { at: T0 + 100, route: '/checkout', traceId: 'x1' }, { at: T0 + 200, route: '/checkout', action: 'pay-failed', traceId: 'x2' }])
    await visit(store, 'y', 'v2', [{ at: T0, route: '/product' }, { at: T0 + 100, route: '/checkout', traceId: 'y1' }])
    await visit(store, 'z', 'v2', [{ at: T0, route: '/product' }, { at: T0 + 100, route: '/checkout', traceId: 'z1' }, { at: T0 + 300, route: '/checkout', action: 'paid', traceId: 'z2' }, { at: T0 + 400, route: '/thanks', traceId: 'z3' }])
    // "w" stopped too, from a build without tracing: counted as dropped, not as traced.
    await visit(store, 'w', 'v2', [{ at: T0, route: '/product' }, { at: T0 + 100, route: '/checkout' }])
    await storage.insertSpans([
      span({ traceId: 'x0', spanId: 'x0', name: 'GET /api/stock', status: 'error', statusMessage: 'stock down' }),
      span({ traceId: 'x1', spanId: 'x1', name: 'GET /checkout', durationMs: 50 }),
      span({ traceId: 'x2', spanId: 'x2', name: 'POST /api/pay', durationMs: 9000, status: 'error', statusMessage: 'timeout' }),
      // The cause is deeper than the request that answered with it.
      span({ traceId: 'x2', spanId: 'x2c', parentSpanId: 'x2', name: 'chargePayment', status: 'error', statusMessage: 'provider down' }),
      span({ traceId: 'y1', spanId: 'y1', name: 'POST /api/pay', durationMs: 7000 }),
      span({ traceId: 'z1', spanId: 'z1', name: 'GET /checkout', durationMs: 40 }),
      span({ traceId: 'z2', spanId: 'z2', name: 'POST /api/pay', durationMs: 300 }),
      // After the step: not part of how long the step took.
      span({ traceId: 'z3', spanId: 'z3', name: 'GET /checkout', durationMs: 5000 }),
    ])
    const goal = await store.goals.create({
      app: APP, kind: 'steps', name: 'Buy', steps: [
        { name: 'Product', conditions: [{ on: 'route', op: 'equals', value: '/product' }] },
        { name: 'Checkout', conditions: [{ on: 'route', op: 'equals', value: '/checkout' }] },
        { name: 'Paid', conditions: [{ on: 'event', op: 'equals', value: 'paid' }] },
      ],
    })
    const { steps } = await goalTraces(store.goals, storage, goal.id, T0 - 1, T0 + 60_000)
    expect(steps).toEqual([
      { step: 1, name: 'Checkout', dropped: 0, traced: 0, errors: [], slow: [] },
      {
        step: 2, name: 'Paid', dropped: 3, traced: 2,
        errors: [{ name: 'POST /api/pay', message: 'provider down', visits: 1 }],
        slow: [
          { name: 'POST /api/pay', p95Ms: 9000, visits: 2, continuedP95Ms: 300 },
          { name: 'GET /checkout', p95Ms: 50, visits: 1, continuedP95Ms: 40 },
        ],
      },
    ])
  })
})

describe('demo visits with traces', () => {
  it('tell the v2 story from the traces: slower, failing payment, fewer paid; failures go with fewer conversions', async () => {
    const { seedDemoSessions } = await import('../src/debug/demo-sessions.js')
    store = new SemanticStore(':memory:')
    const storage = new MemoryStorage()
    const spans: NormalizedSpan[] = []
    const now = Date.now()
    expect(await seedDemoSessions(store, now, 360, spans)).toBe(360)
    await storage.insertSpans(spans)
    const paid = (await store.goals.list('shop')).find((g) => g.name === 'Paid')!
    const result = await goalTraces(store.goals, storage, paid.id, now - 7 * 86_400_000, now)
    expect(result.examined).toBe(360)
    const [v1, v2] = ['v1', 'v2'].map((v) => result.byVersion.find((r) => r.version === v)!)
    expect(v2.p95Ms!).toBeGreaterThan(v1.p95Ms! * 2)
    expect(v2.conversion!).toBeLessThan(v1.conversion!)
    const cohort = Object.fromEntries(result.cohorts.map((c) => [c.cohort, c]))
    expect(cohort.unknown.sessions).toBeGreaterThan(0)
    expect(cohort.errors.sessions + cohort.clean.sessions + cohort.unknown.sessions).toBe(360)
    expect(cohort.errors.conversion!).toBeLessThan(cohort.clean.conversion! / 2)
    const funnel = (await store.goals.list('shop')).find((g) => g.kind === 'steps')!
    const { steps } = await goalTraces(store.goals, storage, funnel.id, now - 7 * 86_400_000, now)
    const atPayment = steps!.find((s) => s.name === 'Paid')!
    expect(atPayment.errors[0]).toMatchObject({ name: 'POST /api/checkout', message: 'Payment provider did not answer in time' })
    const atCart = steps!.find((s) => s.name === 'Added to cart')!
    expect(atCart.errors[0]).toMatchObject({ name: 'GET /api/inventory/[id]' })
  })
})

describe('a cohorts block on a board', () => {
  it('shows the cohorts and versions of a goal for the window, and the board chat can preview it', async () => {
    const { fetchSource } = await import('../src/boards/sources.js')
    const { makeBlock } = await import('../src/boards/spec.js')
    store = new SemanticStore(':memory:')
    const storage = new MemoryStorage()
    const now = T0 + 3_600_000
    await visit(store, 'a', 'v1', [{ at: T0, route: '/', traceId: 'ta' }, { at: T0 + 1, route: '/', action: 'paid' }])
    await storage.insertSpans([span({ traceId: 'ta', spanId: 'a', durationMs: 50 })])
    const goal = await store.goals.create({ app: APP, kind: 'event', name: 'Paid', conditions: [{ on: 'event', op: 'equals', value: 'paid' }] })
    const data = await fetchSource({ kind: 'cohorts', goalId: goal.id, window: '24h' }, { storage, now: () => now, goals: store.goals })
    expect(data).toMatchObject({ kind: 'cohorts', name: 'Paid', visits: 1, cohorts: [{ cohort: 'errors', sessions: 0 }, { cohort: 'clean', sessions: 1, conversion: 1 }, { cohort: 'unknown', sessions: 0 }], byVersion: [{ version: 'v1', p95Ms: 50 }] })
    expect(makeBlock({ title: 'Failures and Paid', source: { kind: 'cohorts', goalId: goal.id, window: '7d' } }, [], 'b-1')).toMatchObject({ view: 'table', layout: { w: 6, h: 5 } })
    await expect(fetchSource({ kind: 'cohorts', goalId: goal.id, window: '24h' }, { storage, now: () => now })).rejects.toThrow('--semantic-db')
  })
})
