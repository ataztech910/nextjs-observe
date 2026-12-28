import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { SemanticStore } from '../src/collector/semantic.js'
import { taskMarkdown, taskPrompt } from '../src/collector/semantic-task-format.js'

function capture(sequence: number, previousId: string | null = null) {
  return JSON.stringify({
    schema: 'next-observer/semantic-checkpoint@1', app: 'predictboard', sessionId: 'existing-id', id: 'c' + sequence,
    previousId, sequence, timestamp: 100 - sequence, reason: 'feedback', traceId: 'f'.repeat(32),
    state: { route: '/', components: [{ id: 'table', type: 'markets', data: { probability: sequence } }] },
  })
}

let db: SemanticStore | undefined
let directory: string | undefined
afterEach(() => {
  db?.close()
  db = undefined
  if (directory) rmSync(directory, { recursive: true, force: true })
  directory = undefined
})

describe('semantic checkpoints', () => {
  it('persists immutable points, detects gaps and retries without duplicating', async () => {
    directory = mkdtempSync(join(tmpdir(), 'semantic-test-'))
    const path = join(directory, 'db.sqlite')
    db = new SemanticStore(path)
    await expect(db.append(capture(2, 'c1'))).rejects.toThrow('predecessor')
    await db.append(capture(1))
    await db.append(capture(2, 'c1'))
    await db.append(capture(1))
    await expect(db.append(capture(1).replace('probability":1', 'probability":2'))).rejects.toThrow('different content')
    db.close()
    db = new SemanticStore(path)
    expect((await db.timeline('predictboard', 'existing-id', 0)).map((value) => value.sequence)).toEqual([2, 1])
    expect((await db.read('predictboard', 'existing-id', 'c1')).state.components[0]?.data).toEqual({ probability: 1 })
    expect(await db.list(0)).toEqual([{ app: 'predictboard', sessionId: 'existing-id', count: 2, updatedAt: 99 }])
  })

  it('counts active sessions and distinct recorded browsers without treating old sessions as browsers', async () => {
    db = new SemanticStore(':memory:')
    const first = 'a'.repeat(64)
    const second = 'b'.repeat(64)
    const append = (app: string, sessionId: string, timestamp: number, browser?: string) =>
      db!.append(JSON.stringify({ ...JSON.parse(capture(1)), app, sessionId, timestamp }), browser)
    await append('predictboard', 'one', 100, first)
    await db.append(JSON.stringify({ ...JSON.parse(capture(2, 'c1')), sessionId: 'one', timestamp: 110 }), first)
    await append('predictboard', 'two', 120, first)
    await append('predictboard', 'unknown', 125)
    await append('predictboard', 'outside', 99, second)
    await append('another-app', 'one', 125, first)
    expect(await db.recordedVisits(100, 125)).toEqual({ sessions: 4, browsers: 2, sessionsWithoutBrowser: 1 })
    expect(await db.recordedVisits(110, 110)).toEqual({ sessions: 1, browsers: 1, sessionsWithoutBrowser: 0 })
    expect(await db.recordedVisits(130, 140)).toEqual({ sessions: 0, browsers: 0, sessionsWithoutBrowser: 0 })
    expect(await db.recordedApplications()).toEqual(['another-app', 'predictboard'])
    const filtered = await db.recordedTraffic(100, 125, 2, { app: 'predictboard', endExclusive: true })
    expect(filtered).toMatchObject({
      sessions: 2, browsers: 1, sessionsWithoutBrowser: 0,
      previous: { sessions: 1, browsers: 1 },
      series: [{ sessions: 1, browsers: 1 }, { sessions: 1, browsers: 1 }],
    })
    expect((await db.recordedTraffic(100, 125, 2, { app: 'missing' })).sessions).toBe(0)
    expect(await db.recordedTraffic(100, 125, 2)).toMatchObject({
      sessions: 4, browsers: 2, sessionsWithoutBrowser: 1,
      previous: { sessions: 1, browsers: 1, sessionsWithoutBrowser: 0 },
      series: [{ startMs: 100, sessions: 1, browsers: 1 }, { startMs: 112.5, sessions: 3, browsers: 2 }],
      previousSeries: [{ startMs: 75, sessions: 0, browsers: 0 }, { startMs: 87.5, sessions: 1, browsers: 1 }],
    })

    // A replay of unchanged bytes can associate an existing session without rewriting evidence.
    await append('predictboard', 'unknown', 125, second)
    await append('predictboard', 'unknown', 125, first)
    expect(await db.recordedVisits(125, 125)).toEqual({ sessions: 2, browsers: 2, sessionsWithoutBrowser: 0 })
    expect(await db.read('predictboard', 'unknown')).not.toHaveProperty('browser')
  })

  it('returns conversation parts in sequence and resolves the preceding rendered state', async () => {
    db = new SemanticStore(':memory:')
    await db.append(capture(1))
    const turn = JSON.parse(capture(2, 'c1'))
    turn.state.components = []
    turn.interaction = { id: 'm1', conversationId: 'report', prompt: 'Question', status: 'completed' }
    await db.append(JSON.stringify(turn))
    expect(await db.interactions('predictboard', 'existing-id', 0)).toEqual([
      { checkpointId: 'c2', sequence: 2, route: '/', interaction: turn.interaction },
    ])
    expect((await db.stateAt('predictboard', 'existing-id', 'c2')).id).toBe('c1')
    expect(await db.interactions('predictboard', 'other-session', 0)).toEqual([])
  })

  it('indexes sessions by prompt, route and period and separates replies from committed reports', async () => {
    db = new SemanticStore(':memory:')
    const first = JSON.parse(capture(1))
    first.reason = 'initial'
    first.timestamp = 1
    await db.append(JSON.stringify(first))
    const turn = JSON.parse(capture(2, 'c1'))
    turn.reason = 'action'
    turn.state.route = '/studio/alpha'
    turn.state.components = []
    turn.timestamp = 2
    turn.interaction = { id: 'm1', prompt: 'Покажи БИТКОИН', status: 'completed' }
    await db.append(JSON.stringify(turn))
    const reply = { ...turn, id: 'c3', previousId: 'c2', sequence: 3, timestamp: 3, interaction: { id: 'm2', response: 'The market is active.', status: 'completed' } }
    await db.append(JSON.stringify(reply))
    const report = { ...reply, id: 'c4', previousId: 'c3', sequence: 4, timestamp: 4, interaction: undefined, state: {
      ...reply.state, components: [{ id: 'report', type: 'studio-report', data: { spec: { title: 'Market outlook' }, building: false } }],
    } }
    await db.append(JSON.stringify(report))
    await db.append(JSON.stringify({ ...report, id: 'c5', previousId: 'c4', sequence: 5, timestamp: 5, reason: 'feedback' }))
    await db.product.create({ app: 'predictboard', sessionId: 'existing-id', checkpointId: 'c5', author: 'Owner', problem: 'Explore prices', desired: 'Show prices', clarify: false })
    expect(await db.sessionIndex({ offset: 0, query: 'биткоин' })).toMatchObject({
      sessions: [{ firstPrompt: 'Покажи БИТКОИН', firstRoute: '/', startedAt: 1, updatedAt: 5, feedbackCount: 1, latestCheckpointId: 'c5' }],
      nextOffset: null,
    })
    expect((await db.sessionIndex({ offset: 0, query: '/studio/alpha', since: 4 })).sessions).toHaveLength(1)
    expect((await db.sessionIndex({ offset: 0, since: 6 })).sessions).toEqual([])
    expect((await db.sessionIndex({ offset: 0, app: 'other' })).sessions).toEqual([])
    const events = await db.activity('predictboard', 'existing-id', 0)
    expect(events.map((event) => event.kind)).toEqual(['page', 'prompt', 'reply', 'render', 'feedback'])
    expect(events.at(-1)).toMatchObject({ summary: 'Explore prices', expected: 'Show prices' })
    expect(events.slice(0, -1).some((event) => 'expected' in event)).toBe(false)
  })

  it('shows user actions with their label and keeps automatic view changes as state', async () => {
    db = new SemanticStore(':memory:')
    const first = JSON.parse(capture(1))
    first.reason = 'initial'
    await db.append(JSON.stringify(first))
    const click = JSON.parse(capture(2, 'c1'))
    click.reason = 'action'
    click.action = { type: 'market.open-venue', componentId: 'table', payload: { label: 'Opened Kalshi', venue: 'kalshi' } }
    await db.append(JSON.stringify(click))
    const auto = JSON.parse(capture(3, 'c2'))
    auto.reason = 'action'
    auto.action = { type: 'view-changed', componentId: 'table' }
    await db.append(JSON.stringify(auto))
    const events = await db.activity('predictboard', 'existing-id', 0)
    expect(events.map((event) => event.kind)).toEqual(['page', 'action', 'state'])
    expect(events[1]).toMatchObject({ kind: 'action', summary: 'Opened Kalshi' })
    expect(events[2].summary).toBeUndefined()
  })

  it('enforces schema, limits, component identity and sensitive fields', async () => {
    db = new SemanticStore(':memory:')
    const first = capture(1)
    await expect(db.append(first.replace('checkpoint@1', 'checkpoint@2'))).rejects.toThrow('invalid semantic checkpoint')
    await expect(db.append(' '.repeat(65_537))).rejects.toThrow('64 KiB')
    await expect(db.append(first.replace('"probability"', '"auth_token"'))).rejects.toThrow('restricted field')
    await expect(db.append(first.replace('"components":[', '"components":[{"id":"table","type":"list"},'))).rejects.toThrow('duplicate')
    await expect(db.append(first.replace('"type":"markets"', '"type":"markets","parentId":"table"'))).rejects.toThrow('hierarchy')
  })

  it('requires checkpoint evidence and explicit approval for conflicting tasks', async () => {
    db = new SemanticStore(':memory:')
    await db.append(capture(1))
    await db.append(capture(2, 'c1'))
    const base = {
      app: 'predictboard', sessionId: 'existing-id', componentId: 'table', author: 'Owner',
      problem: 'Static comparison', desired: 'Historical probability chart', clarify: true,
    }
    const first = await db.product.create({ ...base, checkpointId: 'c1' })
    const second = await db.product.create({ ...base, checkpointId: 'c2' })
    expect(first.question).toContain('time ranges')
    await expect(db.product.change(first.id, { action: 'approve' })).rejects.toThrow('answered first')
    await expect(db.product.consolidate({ ids: [first.id, second.id] })).rejects.toThrow('approve all')
    for (const [feedback, answer] of [[first, '7 days'], [second, 'Only 24 hours']] as const) {
      expect((await db.product.change(feedback.id, { action: 'answer', answer })).resolution?.acceptance).toEqual(answer)
      await db.product.change(feedback.id, { action: 'approve' })
    }
    const task = await db.product.consolidate({ ids: [first.id, second.id] })
    expect(task.conflicts).toHaveLength(1)
    expect(task.evidence.map((entry) => entry.checkpointId).sort()).toEqual(['c1', 'c2'])
    expect((await db.product.consolidate({ ids: [second.id, first.id] })).id).toBe(task.id)
    await expect(db.product.editTask(task.id, { title: 'Chart', approve: true })).rejects.toThrow('alternatives')
    const approved = await db.product.editTask(task.id, { title: 'Chart', approve: true, resolutionNotes: 'Keep both ranges.' })
    expect(approved.status).toBe('approved')
    expect(taskMarkdown(approved)).toContain('/checkpoints/c1')
    expect(taskMarkdown(approved)).toContain('Keep both ranges.')
    expect(taskPrompt(approved, 'http://127.0.0.1:14318')).toContain('http://127.0.0.1:14318/api/semantic/sessions/predictboard/existing-id/checkpoints/c1')
    expect(taskPrompt(approved, 'http://127.0.0.1:14318')).toContain('regression tests')
  })
})
