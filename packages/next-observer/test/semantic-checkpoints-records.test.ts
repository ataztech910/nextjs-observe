import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it } from 'vitest'
import { SemanticStore } from '../src/collector/semantic.js'

let store: SemanticStore | undefined
let dir: string | undefined
afterEach(() => {
  store?.close()
  if (dir) rmSync(dir, { recursive: true, force: true })
  store = dir = undefined
})

const browser = (n: number) => n.toString(16).padStart(64, '0')
/** Checkpoint `sequence` of session s1, after `previousId` (by default the one before it in order). */
function point(sequence: number, extra: Record<string, unknown> = {}, id = `c${sequence}`, previousId: string | null = sequence > 1 ? `c${sequence - 1}` : null) {
  return JSON.stringify({
    schema: 'next-observer/semantic-checkpoint@1', app: 'shop', sessionId: 's1', id, previousId, sequence,
    timestamp: 1000 + sequence, reason: sequence === 1 ? 'initial' : 'navigation', state: { route: '/', components: [] }, ...extra,
  })
}

describe('checkpoints in their collection', () => {
  it('stores one of two checkpoints written for the same place at the same time, and answers the other 409', async () => {
    store = new SemanticStore(':memory:')
    await store.append(point(1))
    const results = await Promise.allSettled([store.append(point(2, {}, 'c2a', 'c1')), store.append(point(2, {}, 'c2b', 'c1'))])
    expect(results.map((result) => result.status).sort()).toEqual(['fulfilled', 'rejected'])
    expect(results.find((result) => result.status === 'rejected')).toMatchObject({ reason: { status: 409 } })
    const stored = (results.find((result) => result.status === 'fulfilled') as PromiseFulfilledResult<{ id: string }>).value
    expect((await store.read('shop', 's1')).id).toBe(stored.id)
    // One id with two bodies: the second is a conflict, not a new checkpoint.
    const sameId = await Promise.allSettled([store.append(point(3, {}, 'c3', stored.id)), store.append(point(3, { timestamp: 9 }, 'c3', stored.id))])
    expect(sameId.map((result) => result.status).sort()).toEqual(['fulfilled', 'rejected'])
    expect(await store.timeline('shop', 's1', 0)).toHaveLength(3)
  })

  it('answers the same checkpoint posted twice at the same time both times, and stores it once', async () => {
    store = new SemanticStore(':memory:')
    const [a, b] = await Promise.all([store.append(point(1)), store.append(point(1))])
    expect(a).toEqual(b)
    expect(await store.timeline('shop', 's1', 0)).toEqual([{ id: 'c1', sequence: 1, timestamp: 1001, reason: 'initial', route: '/' }])
    await expect(store.append(point(3))).rejects.toMatchObject({ status: 409 })
  })

  it('refuses a 501st checkpoint of a session', async () => {
    store = new SemanticStore(':memory:')
    for (let sequence = 1; sequence <= 500; sequence++) await store.append(point(sequence))
    await expect(store.append(point(501))).rejects.toMatchObject({ status: 413 })
  })

  it('writes the session browser and automation mark on all its checkpoints, the ones before them too', async () => {
    dir = mkdtempSync(join(tmpdir(), 'semantic-checkpoints-'))
    const path = join(dir, 'semantic.sqlite')
    store = new SemanticStore(path)
    await store.append(point(1))
    await store.append(point(2), browser(7))
    await store.append(point(3), browser(8), true)
    await store.append(point(4, { reason: 'action', interaction: { id: 'm1', prompt: 'Hi', status: 'completed' } }), browser(9))
    const db = new DatabaseSync(path)
    try {
      expect(db.prepare('SELECT seq, browser, automated, sessionStart, prompt FROM session_checkpoints ORDER BY seq').all().map((row) => ({ ...row }))).toEqual(
        [1, 2, 3, 4].map((seq) => ({ seq, browser: browser(7), automated: 1, sessionStart: 1001, prompt: seq === 4 ? 'Hi' : null })),
      )
      expect(db.prepare("SELECT name FROM sqlite_master WHERE name LIKE 'semantic_session_%'").all()).toEqual([])
    } finally { db.close() }
    const [summary] = (await store.sessionIndex({ offset: 0, traffic: 'automated' })).sessions
    expect(summary).toMatchObject({ sessionId: 's1', source: 'automated' })
    expect((await store.sessionIndex({ offset: 0, traffic: 'people' })).sessions).toEqual([])
    expect(await store.recordedVisits(0, 2000)).toEqual({ sessions: 1, browsers: 1, sessionsWithoutBrowser: 0 })
  })

  it('gives a session its browser when a stored checkpoint is posted again with one', async () => {
    dir = mkdtempSync(join(tmpdir(), 'semantic-checkpoints-'))
    const path = join(dir, 'semantic.sqlite')
    store = new SemanticStore(path)
    await store.append(point(1))
    await store.append(point(2))
    await store.append(point(1), browser(7))
    await store.append(point(2), browser(8))
    const db = new DatabaseSync(path)
    try {
      expect(db.prepare('SELECT browser FROM session_checkpoints ORDER BY seq').all().map((row) => row.browser)).toEqual([browser(7), browser(7)])
    } finally { db.close() }
  })

  it('finds sessions by a route or a prompt of any checkpoint and by the session id, in any case', async () => {
    store = new SemanticStore(':memory:')
    await store.append(point(1))
    await store.append(point(2, { state: { route: '/Cart/Checkout', components: [] } }))
    await store.append(point(3, { reason: 'action', interaction: { id: 'm1', prompt: 'Show BITCOIN', status: 'completed' } }))
    await store.append(point(1, { sessionId: 's2' }))
    await store.append(point(1, { sessionId: 'needle-ABC' }))
    const found = async (query: string) => (await store!.sessionIndex({ offset: 0, query })).sessions.map((session) => session.sessionId)
    expect(await found('checkout')).toEqual(['s1'])
    expect(await found('bitcoin')).toEqual(['s1'])
    expect(await found('abc')).toEqual(['needle-ABC'])
    expect(await found('nowhere')).toEqual([])
  })

  it('gives each session of a page its first route, first prompt cut to 200 characters, latest checkpoint and feedback', async () => {
    store = new SemanticStore(':memory:')
    const long = '😀'.repeat(250)
    await store.append(point(1, { state: { route: '/start', components: [] } }))
    await store.append(point(2, { reason: 'action', interaction: { id: 'm1', prompt: long, status: 'completed' } }))
    await store.append(point(3, { reason: 'action', interaction: { id: 'm2', prompt: 'later', status: 'completed' } }))
    await store.append(point(1, { sessionId: 's2', timestamp: 900, reason: 'feedback' }))
    await store.product.create({ app: 'shop', sessionId: 's2', checkpointId: 'c1', author: 'Ann', problem: 'Slow', desired: 'Faster', clarify: false })
    const { sessions, nextOffset } = await store.sessionIndex({ offset: 0 })
    expect(nextOffset).toBeNull()
    expect(sessions).toEqual([
      { app: 'shop', sessionId: 's1', count: 3, startedAt: 1001, updatedAt: 1003, firstRoute: '/start', firstPrompt: '😀'.repeat(200), latestCheckpointId: 'c3', feedbackCount: 0, source: null },
      { app: 'shop', sessionId: 's2', count: 1, startedAt: 900, updatedAt: 900, firstRoute: '/', firstPrompt: null, latestCheckpointId: 'c1', feedbackCount: 1, source: null },
    ])
  })

  it('pages sessions 50 at a time', async () => {
    store = new SemanticStore(':memory:')
    for (let n = 0; n < 51; n++) await store.append(point(1, { sessionId: `s${n}`, timestamp: 1000 + n }))
    const first = await store.sessionIndex({ offset: 0 })
    expect([first.sessions.length, first.sessions[0].sessionId, first.nextOffset]).toEqual([50, 's50', 50])
    const second = await store.sessionIndex({ offset: 50 })
    expect([second.sessions.map((session) => session.sessionId), second.nextOffset]).toEqual([['s0'], null])
  })

  it('counts visits and browsers per application, and sessions without a browser', async () => {
    store = new SemanticStore(':memory:')
    await store.append(point(1), browser(7))
    await store.append(point(1, { sessionId: 's2' }))
    await store.append(point(1, { app: 'blog' }), browser(7))
    expect(await store.recordedVisits(0, 2000)).toEqual({ sessions: 3, browsers: 2, sessionsWithoutBrowser: 1 })
    expect(await store.recordedVisits(0, 2000, 'shop')).toEqual({ sessions: 2, browsers: 1, sessionsWithoutBrowser: 1 })
    expect(await store.recordedApplications()).toEqual(['blog', 'shop'])
  })

  it('puts the end of the chart window in the last bucket, or leaves it out when the end is exclusive', async () => {
    store = new SemanticStore(':memory:')
    for (const [session, timestamp] of [['a', 1000], ['b', 1050], ['c', 1100], ['d', 999]] as const) {
      await store.append(point(1, { sessionId: session, timestamp }), browser(timestamp))
    }
    const sessions = (series: { sessions: number }[]) => series.map((bucket) => bucket.sessions)
    const traffic = await store.recordedTraffic(1000, 1100, 2)
    expect([sessions(traffic.series), traffic.sessions, traffic.browsers]).toEqual([[1, 2], 3, 3])
    expect([sessions(traffic.previousSeries), traffic.previous.sessions]).toEqual([[0, 1], 1])
    expect(sessions((await store.recordedTraffic(1000, 1100, 2, { endExclusive: true })).series)).toEqual([1, 1])
  })

  it('shows the last state with components on the same route for a turn without its own', async () => {
    store = new SemanticStore(':memory:')
    const table = { id: 'table', type: 'markets' }
    await store.append(point(1, { state: { route: '/a', components: [table] } }))
    await store.append(point(2, { state: { route: '/b', components: [table] } }))
    await store.append(point(3, { reason: 'action', state: { route: '/a', components: [] }, interaction: { id: 'm1', prompt: 'Hi', status: 'completed' } }))
    expect((await store.stateAt('shop', 's1', 'c3')).id).toBe('c1')
    expect(await store.interactions('shop', 's1', 0)).toEqual([{ checkpointId: 'c3', sequence: 3, route: '/a', interaction: { id: 'm1', prompt: 'Hi', status: 'completed' } }])
  })
})
