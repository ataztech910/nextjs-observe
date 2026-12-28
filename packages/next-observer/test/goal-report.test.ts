import { createHash } from 'node:crypto'
import { afterEach, describe, expect, it } from 'vitest'
import { MemoryStorage } from '../src/collector/memory-storage.js'
import { SemanticStore } from '../src/collector/semantic.js'
import type { NormalizedSpan } from '../src/collector/types.js'
import { goalReport, MAX_GOAL_MINUTES } from '../src/debug/goal-report.js'

const T0 = 1_700_000_000_000
const NOW = T0 + 60_000
const APP = 'site'
let store: SemanticStore | undefined
afterEach(() => store?.close())

const tid = (name: string) => createHash('md5').update(name).digest('hex')
function span(o: Partial<NormalizedSpan> = {}): NormalizedSpan {
  return {
    spanId: 's1', parentSpanId: null, name: 'GET /', kind: 'server', service: 'site', serviceVersion: 'v1', scope: null,
    startTimeMs: T0, durationMs: 100, status: 'unset', statusMessage: null, attributes: {}, resource: {}, events: [], ...o, traceId: tid(o.traceId ?? 't1'),
  }
}
type Step = { at: number; route: string; action?: string; traceId?: string }
async function visit(s: SemanticStore, session: string, steps: Step[]) {
  for (const [i, step] of steps.entries()) await s.append(JSON.stringify({
    schema: 'next-observer/semantic-checkpoint@1', app: APP, appVersion: 'v2', sessionId: session, id: `${session}-${i + 1}`,
    previousId: i ? `${session}-${i}` : null, sequence: i + 1, timestamp: step.at, reason: i === 0 ? 'initial' : step.action ? 'action' : 'navigation',
    state: { route: step.route, components: [] }, ...(step.action ? { action: { type: step.action } } : {}), ...(step.traceId ? { traceId: tid(step.traceId) } : {}),
  }))
}
const buy = (s: SemanticStore) => s.goals.create({
  app: APP, kind: 'steps', name: 'Buy', steps: [
    { name: 'Product', conditions: [{ on: 'route', op: 'equals', value: '/product' }] },
    { name: 'Checkout', conditions: [{ on: 'route', op: 'equals', value: '/checkout' }] },
    { name: 'Paid', conditions: [{ on: 'event', op: 'equals', value: 'paid' }] },
  ],
})

describe('goal report for the AI agents', () => {
  it('gives a funnel per step, with the failures and slow requests of the visits that dropped off', async () => {
    store = new SemanticStore(':memory:')
    const storage = new MemoryStorage()
    // All four opened checkout; x and y stopped there after a failed or slow payment, z paid, w has no traces.
    await visit(store, 'x', [{ at: T0, route: '/product' }, { at: T0 + 100, route: '/checkout', traceId: 'x1' }, { at: T0 + 200, route: '/checkout', action: 'pay-failed', traceId: 'x2' }])
    await visit(store, 'y', [{ at: T0, route: '/product' }, { at: T0 + 100, route: '/checkout', traceId: 'y1' }])
    await visit(store, 'z', [{ at: T0, route: '/product' }, { at: T0 + 100, route: '/checkout', traceId: 'z1' }, { at: T0 + 300, route: '/checkout', action: 'paid', traceId: 'z2' }])
    await visit(store, 'w', [{ at: T0, route: '/product' }, { at: T0 + 100, route: '/checkout' }])
    await storage.insertSpans([
      span({ traceId: 'x2', spanId: 'x2', name: 'POST /api/pay', durationMs: 9000, status: 'error', statusMessage: 'timeout' }),
      span({ traceId: 'x2', spanId: 'x2c', parentSpanId: 'x2', name: 'chargePayment', status: 'error', statusMessage: 'Card declined' }),
      span({ traceId: 'y1', spanId: 'y1', name: 'POST /api/pay', durationMs: 7000 }),
      span({ traceId: 'z2', spanId: 'z2', name: 'POST /api/pay', durationMs: 300 }),
    ])
    await buy(store)
    const report = await goalReport(store.goals, storage, { goal: 'buy' }, NOW)
    expect(report).toMatchObject({
      goal: { name: 'Buy', kind: 'steps', app: APP, steps: ['Product', 'Checkout', 'Paid'] },
      sinceMinutes: 24 * 60, visits: 4, converted: 1, conversion: 0.25,
    })
    expect(report).not.toHaveProperty('note')
    expect('steps' in report && report.steps).toEqual([
      { name: 'Product', visits: 4, conversion: 1, dropped: 0, medianMs: 0 },
      { name: 'Checkout', visits: 4, conversion: 1, dropped: 0, medianMs: 100, droppedTraced: 0, failures: [], slow: [] },
      {
        name: 'Paid', visits: 1, conversion: 0.25, dropped: 3, medianMs: 200, droppedTraced: 2,
        failures: [{ name: 'POST /api/pay', message: 'Card declined', visits: 1 }],
        slow: [{ name: 'POST /api/pay', p95Ms: 9000, visits: 2, continuedP95Ms: 300 }],
      },
    ])
    // Compact: no visit lists, no session ids.
    expect(JSON.stringify(report)).not.toMatch(/"(x|y|z|w)"/)
  })

  it('finds a goal by name case-insensitively, exact match first, and says when several match or none does', async () => {
    store = new SemanticStore(':memory:')
    const storage = new MemoryStorage()
    await buy(store)
    await store.goals.create({ app: APP, kind: 'page', name: 'Buy gift card', conditions: [{ on: 'route', op: 'equals', value: '/gift' }] })
    expect(await goalReport(store.goals, storage, { goal: 'BUY' }, NOW)).toMatchObject({ goal: { name: 'Buy' } })
    expect(await goalReport(store.goals, storage, { goal: 'gift' }, NOW)).toMatchObject({ goal: { name: 'Buy gift card', kind: 'page' } })
    const several = await goalReport(store.goals, storage, { goal: 'bu' }, NOW)
    expect(several.note).toContain('Several goals match "bu"')
    const none = await goalReport(store.goals, storage, { goal: 'refund' }, NOW)
    // Both goals were created in the same millisecond: their order in the list is not fixed.
    expect(none).toEqual({ note: expect.stringContaining('No goal is named like "refund"'), goals: expect.arrayContaining([{ name: 'Buy gift card', app: APP }, { name: 'Buy', app: APP }]) })
    expect(none.goals).toHaveLength(2)
    const empty = new SemanticStore(':memory:')
    try {
      expect((await goalReport(empty.goals, storage, { goal: 'x' }, NOW)).note).toContain('No goals are defined yet')
    } finally { empty.close() }
  })

  it('says when no visit has trace data, and covers at most 30 days', async () => {
    store = new SemanticStore(':memory:')
    const storage = new MemoryStorage()
    await visit(store, 'old', [{ at: NOW - (MAX_GOAL_MINUTES + 60) * 60_000, route: '/product' }])
    await visit(store, 'new', [{ at: T0, route: '/product' }])
    await store.goals.create({ app: APP, kind: 'page', name: 'Product page', conditions: [{ on: 'route', op: 'equals', value: '/product' }] })
    const report = await goalReport(store.goals, storage, { goal: 'product page', sinceMinutes: 10 * MAX_GOAL_MINUTES }, NOW)
    expect(report).toMatchObject({ sinceMinutes: MAX_GOAL_MINUTES, visits: 1, converted: 1 })
    expect(report.note).toContain('No visit has trace data')
  })
})
