import { afterEach, describe, expect, it } from 'vitest'
import { SemanticStore } from '../src/collector/semantic.js'

const APP = 'shop'
const HOUR = 3_600_000
// In the past: goals are created now, after these sessions were recorded.
const T0 = 1_700_000_000_000
const browser = (n: number) => n.toString(16).padStart(64, '0')

let store: SemanticStore | undefined
afterEach(() => { store?.close(); store = undefined })

type Step = { at: number; route: string; reason?: 'initial' | 'navigation' | 'action'; action?: { type: string; payload?: Record<string, unknown> } }

/** Records one session: its checkpoints in order, from one browser (or none), maybe from an automated browser. */
async function visit(s: SemanticStore, session: string, steps: Step[], opts: { browser?: number; automated?: boolean; version?: string } = {}) {
  for (const [i, step] of steps.entries()) {
    await s.append(JSON.stringify({
      schema: 'next-observer/semantic-checkpoint@1', app: APP, ...(opts.version ? { appVersion: opts.version } : {}), sessionId: session, id: `${session}-${i + 1}`,
      previousId: i ? `${session}-${i}` : null, sequence: i + 1, timestamp: step.at,
      reason: step.reason ?? (i === 0 ? 'initial' : step.action ? 'action' : 'navigation'),
      state: { route: step.route, components: [] }, ...(step.action ? { action: step.action } : {}),
    }), opts.browser === undefined ? undefined : browser(opts.browser), opts.automated)
  }
}

async function seeded() {
  store = new SemanticStore(':memory:')
  // a: home → market → opened Kalshi twice in one second (one reach), then again later (second reach)
  await visit(store, 'a', [
    { at: T0 + 1000, route: '/' },
    { at: T0 + 2000, route: '/markets/btc-100k' },
    { at: T0 + 3000, route: '/markets/btc-100k', action: { type: 'market.open-venue', payload: { venue: 'kalshi', label: 'Opened Kalshi' } } },
    { at: T0 + 3500, route: '/markets/btc-100k', action: { type: 'market.open-venue', payload: { venue: 'kalshi' } } },
    { at: T0 + 9000, route: '/markets/btc-100k', action: { type: 'market.open-venue', payload: { venue: 'polymarket' } } },
  ], { browser: 1 })
  // b: one page and gone (a bounce), same browser as a
  await visit(store, 'b', [{ at: T0 + HOUR, route: '/' }], { browser: 1 })
  // c: three pages, watched a market; no browser id
  await visit(store, 'c', [
    { at: T0 + 2 * HOUR, route: '/markets' },
    { at: T0 + 2 * HOUR + 10, route: '/markets/eth?ref=x' },
    { at: T0 + 2 * HOUR + 20, route: '/markets/eth', action: { type: 'market.watch' } },
    { at: T0 + 2 * HOUR + 5000, route: '/movers', reason: 'navigation' },
  ])
  // an automated browser doing everything: never a visit
  await visit(store, 'robot', [{ at: T0 + 5000, route: '/markets/btc-100k' }, { at: T0 + 6000, route: '/markets/btc-100k', action: { type: 'market.open-venue' } }], { browser: 9, automated: true })
  // started before the period: neither in the denominator nor the numerator, even though it converts inside it
  await visit(store, 'early', [{ at: T0 - 10, route: '/' }, { at: T0 + 10, route: '/markets/x', action: { type: 'market.open-venue' } }], { browser: 7 })
  return store
}

const report = (s: SemanticStore) => s.goals.conversions(APP, T0, T0 + 24 * HOUR, 6 * HOUR)
const goal = (s: SemanticStore, input: Record<string, unknown>) => s.goals.create({ app: APP, ...input })

describe('goals, counted as Metrica counts them', () => {
  it('counts a Studio prompt and a completed render as separate signals across recorded visits', async () => {
    store = new SemanticStore(':memory:')
    const source = store
    const capture = (session: string, sequence: number, extra: Record<string, unknown>, components: unknown[] = []) => source.append(JSON.stringify({
      schema: 'next-observer/semantic-checkpoint@1', app: APP, sessionId: session, id: `${session}-${sequence}`,
      previousId: sequence > 1 ? `${session}-${sequence - 1}` : null, sequence, timestamp: T0 + sequence * 2000,
      reason: sequence === 1 ? 'initial' : 'generation', state: { route: '/studio/report', components }, ...extra,
    }))
    const prompt = { interaction: { id: 'prompt', status: 'completed', prompt: 'Sensitive prompt text' } }
    const reportComponent = (building: boolean) => [{ id: 'report', type: 'studio-report', data: { building, spec: { title: 'Private report' } } }]
    await capture('finished', 1, prompt)
    await capture('finished', 2, {}, reportComponent(true))
    await capture('finished', 3, {}, reportComponent(false))
    await capture('finished', 4, {}, reportComponent(false))
    await capture('failed', 1, prompt)
    await capture('failed', 2, { interaction: { id: 'error', status: 'failed' } }, reportComponent(false))
    for (const [name, value] of [['Prompt sent', 'semantic.prompt-sent'], ['Report rendered', 'semantic.report-rendered']]) {
      await goal(source, { kind: 'event', name, conditions: [{ on: 'event', op: 'equals', value }] })
    }
    const result = Object.fromEntries((await report(source)).map((row) => [row.name, row]))
    expect(result['Prompt sent']).toMatchObject({ convertedSessions: 2, reaches: 2 })
    expect(result['Report rendered']).toMatchObject({ convertedSessions: 1, reaches: 1 })
    const evidence = await source.goalEvidence({ app: APP, session: 'finished', checkpoint: 'finished-3' })
    expect(evidence?.selected).toMatchObject({ sequence: 3, events: ['semantic.report-rendered'] })
    expect(JSON.stringify(evidence)).not.toContain('Sensitive prompt text')
    expect(JSON.stringify(evidence)).not.toContain('Private report')
  })

  it('counts reaches, converted visits and visitors for an event goal; a repeat within a second is one reach', async () => {
    const s = await seeded()
    await goal(s, { kind: 'event', name: 'Opened a venue', conditions: [{ on: 'event', op: 'equals', value: 'market.open-venue' }] })
    expect((await report(s))[0]).toMatchObject({
      sessions: 3, convertedSessions: 1, conversion: 0.3333, reaches: 2,
      browsers: 1, convertedBrowsers: 1, reachesPerUser: 2, sessionsWithoutBrowser: 1, state: 'ready',
    })
  })

  it('matches page views by route: equals ignores the query and trailing marks, contains, starts with, regex', async () => {
    const s = await seeded()
    await goal(s, { kind: 'page', name: 'eq', conditions: [{ on: 'route', op: 'equals', value: '/markets/eth' }] })
    await goal(s, { kind: 'page', name: 'starts', conditions: [{ on: 'route', op: 'starts', value: '/markets/' }] })
    await goal(s, { kind: 'page', name: 'regex', conditions: [{ on: 'route', op: 'regex', value: '^/movers$' }] })
    await goal(s, { kind: 'page', name: 'contains', conditions: [{ on: 'route', op: 'contains', value: 'btc-100' }] })
    const byName = Object.fromEntries((await report(s)).map((r) => [r.name, r.convertedSessions]))
    // "/markets/eth?ref=x" is a page view of /markets/eth; the action checkpoint on that route is not a second view.
    expect(byName).toEqual({ eq: 1, starts: 2, regex: 1, contains: 1 })
    expect((await report(s)).find((r) => r.name === 'eq')!.reaches).toBe(1)
    // Visit a viewed the market page once and then acted on it three times, seconds apart: one page view, one reach.
    await goal(s, { kind: 'page', name: 'market page', conditions: [{ on: 'route', op: 'equals', value: '/markets/btc-100k' }] })
    expect((await report(s)).find((r) => r.name === 'market page')).toMatchObject({ convertedSessions: 1, reaches: 1 })
  })

  it('narrows an event by a payload field, combines conditions with OR, and counts page depth once per visit', async () => {
    const s = await seeded()
    await goal(s, { kind: 'event', name: 'Polymarket', conditions: [{ on: 'event', op: 'equals', value: 'market.open-venue', payload: { field: 'venue', equals: 'polymarket' } }] })
    await goal(s, { kind: 'any', name: 'Engaged', conditions: [{ on: 'event', op: 'contains', value: 'watch' }, { on: 'route', op: 'equals', value: '/movers' }] })
    await goal(s, { kind: 'depth', name: 'Three pages', depth: 3 })
    const byName = Object.fromEntries((await report(s)).map((r) => [r.name, [r.convertedSessions, r.reaches]]))
    expect(byName).toEqual({ Polymarket: [1, 1], Engaged: [1, 2], 'Three pages': [1, 1] })
  })

  it('compares with the period before, buckets visits by start, and says "empty" when there were no visits', async () => {
    const s = await seeded()
    await goal(s, { kind: 'depth', name: 'Two pages', depth: 2 })
    const [now] = (await report(s))
    // The early visit viewed one page (its second checkpoint is an action, not a view).
    expect(now.previous).toEqual({ sessions: 1, convertedSessions: 0, conversion: 0 })
    expect(now.series).toEqual([
      { startMs: T0, sessions: 3, convertedSessions: 2 },
      { startMs: T0 + 6 * HOUR, sessions: 0, convertedSessions: 0 },
      { startMs: T0 + 12 * HOUR, sessions: 0, convertedSessions: 0 },
      { startMs: T0 + 18 * HOUR, sessions: 0, convertedSessions: 0 },
    ])
    const [later] = await s.goals.conversions(APP, T0 + 100 * HOUR, T0 + 101 * HOUR, HOUR)
    expect(later).toMatchObject({ sessions: 0, conversion: null, reachesPerUser: null, state: 'empty' })
  })

  it('applies a goal to sessions recorded before it existed', async () => {
    const s = await seeded()
    const g = await goal(s, { kind: 'event', name: 'Watch', conditions: [{ on: 'event', op: 'equals', value: 'market.watch' }] })
    expect(g.createdAt).toBeGreaterThan(T0)
    expect((await report(s))[0].convertedSessions).toBe(1)
  })
})

describe('the goal registry', () => {
  it('versions a goal when its conditions change, archives without forgetting, deletes on request', async () => {
    store = new SemanticStore(':memory:')
    const g = await goal(store, { kind: 'depth', name: 'Deep', depth: 3 })
    const changed = await store.goals.update(g.id, { app: APP, kind: 'depth', name: 'Deeper', depth: 5 })
    expect(changed).toMatchObject({ id: g.id, version: 2, depth: 5, createdAt: g.createdAt })
    await store.goals.archive(g.id, true)
    expect(await store.goals.list(APP)).toEqual([])
    expect(await store.goals.list(APP, true)).toHaveLength(1)
    expect(await store.goals.conversions(APP, T0, T0 + HOUR, HOUR)).toEqual([])
    expect((await store.goals.archive(g.id, false)).archived).toBeUndefined()
    await expect(store.goals.update(g.id, { app: 'other', kind: 'depth', name: 'x', depth: 3 })).rejects.toThrow('stays with its application')
    await store.goals.remove(g.id)
    await expect(store.goals.get(g.id)).rejects.toThrow('goal not found')
  })

  it('refuses conditions that would match almost anything or take forever, and more than 10 of them', async () => {
    store = new SemanticStore(':memory:')
    const refused = (input: Record<string, unknown>) => expect(goal(store!, input)).rejects.toThrow(expect.objectContaining({ status: 400 }))
    await refused({ kind: 'page', name: 'x', conditions: [{ on: 'route', op: 'contains', value: 'ca' }] })
    await refused({ kind: 'page', name: 'x', conditions: [{ on: 'route', op: 'regex', value: '(a+)+$' }] })
    await refused({ kind: 'page', name: 'x', conditions: [{ on: 'route', op: 'regex', value: '([unclosed' }] })
    await refused({ kind: 'page', name: 'x', conditions: Array.from({ length: 11 }, (_, i) => ({ on: 'route', op: 'equals', value: `/p${i}` })) })
    await refused({ kind: 'page', name: 'x', conditions: [{ on: 'event', op: 'equals', value: 'market.watch' }] })
    await refused({ kind: 'event', name: 'x', conditions: [{ on: 'event', op: 'starts', value: 'market' }] })
    await refused({ kind: 'depth', name: 'x', depth: 1 })
    await refused({ kind: 'funnel', name: 'x' })
  })

  it('holds at most 200 goals per application', async () => {
    store = new SemanticStore(':memory:')
    for (let i = 0; i < 200; i++) await goal(store, { kind: 'depth', name: `g${i}`, depth: 2 })
    await expect(goal(store, { kind: 'depth', name: 'one more', depth: 2 })).rejects.toThrow(expect.objectContaining({ status: 409 }))
    await expect(store.goals.create({ app: 'other', kind: 'depth', name: 'elsewhere', depth: 2 })).resolves.toMatchObject({ app: 'other' })
  })
})

describe('the catalog of what an application records', () => {
  it('lists routes and action types by how many visits have them, with the payload fields to filter on', async () => {
    const s = await seeded()
    const catalog = await s.goals.catalog(APP, T0, T0 + 24 * HOUR)
    expect(catalog.routes.slice(0, 2)).toEqual([
      { route: '/', views: 2, sessions: 2 },
      { route: '/markets/btc-100k', views: 1, sessions: 1 },
    ])
    expect(catalog.events).toEqual([
      // The values of each field, most frequent first: what a payload condition can be set to.
      { type: 'market.open-venue', count: 3, sessions: 1, fields: ['venue'], values: { venue: ['kalshi', 'polymarket'] } },
      { type: 'market.watch', count: 1, sessions: 1, fields: [], values: {} },
    ])
  })
})

describe('demo visits for --demo --semantic-db', () => {
  it('records a week of shop visits once, with three goals, and payment converts worse after v2', async () => {
    const { seedDemoSessions } = await import('../src/debug/demo-sessions.js')
    store = new SemanticStore(':memory:')
    const now = Date.now()
    expect(await seedDemoSessions(store, now)).toBe(360)
    expect(await seedDemoSessions(store, now)).toBe(0)
    expect((await store.goals.list('shop')).map((g) => g.name).sort()).toEqual(['Added to cart', 'Paid', 'Purchase funnel', 'Viewed a product'])
    const paid = async (fromMs: number, toMs: number) => (await store!.goals.conversions('shop', fromMs, toMs, 86_400_000)).find((g) => g.name === 'Paid')!
    const v1 = await paid(now - 7 * 86_400_000, now - 2 * 86_400_000)
    const v2 = await paid(now - 2 * 86_400_000, now)
    expect(v1.sessions + v2.sessions).toBe(360)
    expect(v1.conversion!).toBeGreaterThan(v2.conversion!)
    expect(v2.browsers).toBeLessThan(v2.sessions)
  })
})

describe('goal regular expressions', () => {
  it('accept the usual patterns and refuse the ones that could block the observer', async () => {
    const { safePattern } = await import('../src/collector/semantic-goals.js')
    for (const ok of ['^/markets/[^/]+$', 'btc|eth', '^market\\.(open-venue|watch)$', '/products/\\d+', '.*checkout.*']) expect(safePattern(ok), ok).toBeUndefined()
    for (const bad of ['(a|aa)+', '((a+))+', '(\\w|\\d)*', '(ab){2,}', '.*.*.*x', 'a+b+c+', '(a)\\1', '(?=x)y', '(?<!x)y', 'x'.repeat(201), '([unclosed'])
      expect(safePattern(bad), bad).toBeDefined()
  })

  it('match quickly even against a long route built to make backtracking explode', async () => {
    store = new SemanticStore(':memory:')
    await visit(store, 'evil', [{ at: T0 + 1, route: '/' + 'a'.repeat(1000) + '!' }])
    await goal(store, { kind: 'page', name: 'Two greedy parts', conditions: [{ on: 'route', op: 'regex', value: '^/a*a*!$' }] })
    const started = performance.now()
    await report(store)
    expect(performance.now() - started).toBeLessThan(200)
  })
})

describe('one goal up close', () => {
  it('breaks the conversion down by version and entry page, says where it was reached, and lists converted visits first', async () => {
    store = new SemanticStore(':memory:')
    const venue = { type: 'market.open-venue', payload: { venue: 'kalshi' } }
    await visit(store, 'v1-yes', [{ at: T0 + 1000, route: '/markets/btc' }, { at: T0 + 4000, route: '/markets/btc', action: venue }, { at: T0 + 60_000, route: '/markets/btc', action: venue }], { version: 'v1', browser: 1 })
    await visit(store, 'v1-no', [{ at: T0 + 2000, route: '/' }], { version: 'v1', browser: 2 })
    await visit(store, 'v2-yes', [{ at: T0 + 3000, route: '/' }, { at: T0 + 5000, route: '/markets/eth' }, { at: T0 + 9000, route: '/markets/eth', action: venue }], { version: 'v2', browser: 3 })
    await visit(store, 'v2-no', [{ at: T0 + 6000, route: '/markets/eth' }], { version: 'v2', browser: 4 })
    await visit(store, 'v2-no-2', [{ at: T0 + 7000, route: '/' }], { version: 'v2' })
    const g = await goal(store, { kind: 'event', name: 'Venue', conditions: [{ on: 'event', op: 'equals', value: 'market.open-venue' }] })
    const detail = await store.goals.detail(g.id, T0, T0 + HOUR, HOUR)
    expect(detail.result).toMatchObject({ sessions: 5, convertedSessions: 2, conversion: 0.4 })
    expect(detail.byVersion).toEqual([
      { version: 'v2', sessions: 3, convertedSessions: 1, conversion: 0.3333 },
      { version: 'v1', sessions: 2, convertedSessions: 1, conversion: 0.5 },
    ])
    expect(detail.byEntry).toEqual([
      { route: '/', sessions: 3, convertedSessions: 1, conversion: 0.3333 },
      { route: '/markets/btc', sessions: 1, convertedSessions: 1, conversion: 1 },
      { route: '/markets/eth', sessions: 1, convertedSessions: 0, conversion: 0 },
    ])
    expect(detail.byPage).toEqual([{ route: '/markets/btc', reaches: 2 }, { route: '/markets/eth', reaches: 1 }])
    // The first reach, not the last: how long it took to get there.
    expect(detail.visits.find((v) => v.session === 'v1-yes')?.firstReachMs).toBe(T0 + 4000)
    expect(detail.visits.map((v) => [v.session, v.reached])).toEqual([
      ['v2-yes', true], ['v1-yes', true], ['v2-no-2', false], ['v2-no', false], ['v1-no', false],
    ])
    expect(detail.visits[0]).toMatchObject({ entry: '/', pages: 2, version: 'v2', firstReachMs: T0 + 9000 })
    await expect(store.goals.detail('0123456789abcdef', T0, T0 + HOUR, HOUR)).rejects.toThrow('goal not found')
  })
})

describe('funnels', () => {
  const funnel = {
    kind: 'steps', name: 'Market to venue', steps: [
      { name: 'Opened a market', conditions: [{ on: 'route', op: 'starts', value: '/markets/' }] },
      { name: 'Watched it', conditions: [{ on: 'event', op: 'equals', value: 'market.watch' }] },
      { name: 'Went to a venue', conditions: [{ on: 'event', op: 'equals', value: 'market.open-venue' }] },
    ],
  }
  const watch = { type: 'market.watch' }
  const venue = { type: 'market.open-venue' }

  async function seededFunnel() {
    store = new SemanticStore(':memory:')
    // all three steps, with other pages and actions in between: reached
    await visit(store, 'full', [{ at: T0 + 1000, route: '/' }, { at: T0 + 11_000, route: '/markets/a' }, { at: T0 + 12_000, route: '/markets/a', action: { type: 'market.share' } }, { at: T0 + 41_000, route: '/markets/a', action: watch }, { at: T0 + 101_000, route: '/markets/a', action: venue }], { version: 'v1' })
    // steps 1 and 2, then gone
    await visit(store, 'two', [{ at: T0 + 2000, route: '/markets/b' }, { at: T0 + 22_000, route: '/markets/b', action: watch }], { version: 'v2' })
    // went to a venue without watching first: step 2 skipped, so step 3 does not count
    await visit(store, 'skipped', [{ at: T0 + 3000, route: '/markets/c' }, { at: T0 + 5000, route: '/markets/c', action: venue }], { version: 'v2' })
    // watched before opening any market: the watch does not count as step 2 (the order matters)
    await visit(store, 'early', [{ at: T0 + 4000, route: '/', action: watch, reason: 'action' }, { at: T0 + 6000, route: '/markets/d' }], { version: 'v2' })
    // never opened a market
    await visit(store, 'none', [{ at: T0 + 5000, route: '/' }], { version: 'v2' })
    return store
  }

  it('counts a funnel step by step: in order, in one visit, with anything in between', async () => {
    const s = await seededFunnel()
    const g = await goal(s, funnel)
    const detail = await s.goals.detail(g.id, T0, T0 + HOUR, HOUR)
    expect(detail.result).toMatchObject({ sessions: 5, convertedSessions: 1, reaches: 1 })
    expect(detail.funnel!.map(({ droppedVisits, ...step }) => step)).toEqual([
      // Into the visit: 10 s, 0, 0 and 2 s — the median of four is the mean of the middle two.
      { name: 'Opened a market', sessions: 4, conversion: 0.8, dropped: 1, medianMs: 1000 },
      { name: 'Watched it', sessions: 2, conversion: 0.5, dropped: 2, medianMs: 25_000 },
      { name: 'Went to a venue', sessions: 1, conversion: 0.5, dropped: 1, medianMs: 60_000 },
    ])
    expect(detail.funnel![1].droppedVisits.map((v) => v.session)).toEqual(['early', 'skipped'])
    expect(detail.funnel![2].droppedVisits).toEqual([{ session: 'two', startMs: T0 + 2000, version: 'v2' }])
    expect(detail.funnel![0].droppedVisits.map((v) => v.session)).toEqual(['none'])
  })

  it('takes one step per event, and reaches the funnel once, by its last step', async () => {
    const { stepsTaken } = await import('../src/collector/semantic-goals.js')
    store = new SemanticStore(':memory:')
    const twice = { kind: 'steps', name: 'Twice', steps: [{ name: 'A', conditions: [{ on: 'event', op: 'equals', value: 'x' }] }, { name: 'B', conditions: [{ on: 'event', op: 'equals', value: 'x' }] }] }
    await visit(store, 's', [{ at: T0 + 1, route: '/' }, { at: T0 + 2000, route: '/', action: { type: 'x' } }, { at: T0 + 4000, route: '/', action: { type: 'x' } }, { at: T0 + 6000, route: '/', action: { type: 'x' } }])
    const g = await goal(store, twice)
    const [session] = await store.goals.sessions(APP, T0, T0 + HOUR)
    expect(stepsTaken(g as never, session).map((e) => e.timestamp)).toEqual([T0 + 2000, T0 + 4000])
    expect((await report(store))[0]).toMatchObject({ convertedSessions: 1, reaches: 1 })
  })

  it('needs 2 to 5 steps', async () => {
    store = new SemanticStore(':memory:')
    const step = { name: 'S', conditions: [{ on: 'route', op: 'equals', value: '/' }] }
    await expect(goal(store, { kind: 'steps', name: 'one', steps: [step] })).rejects.toThrow(expect.objectContaining({ status: 400 }))
    await expect(goal(store, { kind: 'steps', name: 'six', steps: Array(6).fill(step) })).rejects.toThrow(expect.objectContaining({ status: 400 }))
    expect((await goal(store, { kind: 'steps', name: 'five', steps: Array(5).fill(step) })).kind).toBe('steps')
  })
})
