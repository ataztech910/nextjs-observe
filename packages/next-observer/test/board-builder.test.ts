import { BaseLlm, type BaseLlmConnection, type LlmRequest, type LlmResponse } from '@google/adk'
import { afterEach, describe, expect, it } from 'vitest'
import { createBoardBuilder, describeBoard, type BoardTurnEvent } from '../src/boards/builder.js'
import { fetchSource } from '../src/boards/sources.js'
import { Boards } from '../src/boards/store.js'
import { MemoryStorage, startCollector, type Collector, type NormalizedSpan } from '../src/collector/index.js'
import { MemoryRecordStore } from './contract/memory-record-store.js'

type Step = { call: string; args: Record<string, unknown> | (() => Record<string, unknown> | Promise<Record<string, unknown>>) } | { text: string } | 'hang'

/** A model that follows a script: each request gets the next step — a function call or the final text. */
class ScriptedLlm extends BaseLlm {
  readonly requests: LlmRequest[] = []
  private next = 0
  constructor(private readonly steps: Step[]) {
    super({ model: 'scripted' })
  }
  async *generateContentAsync(request: LlmRequest, _stream?: boolean, signal?: AbortSignal): AsyncGenerator<LlmResponse, void> {
    this.requests.push(request)
    const step = this.steps[this.next++] ?? { text: '(no script)' }
    if (step === 'hang') await new Promise((_, reject) => signal?.addEventListener('abort', () => reject(new Error('aborted'))))
    else if ('call' in step) yield { content: { role: 'model', parts: [{ functionCall: { name: step.call, args: typeof step.args === 'function' ? await step.args() : step.args } }] }, turnComplete: true }
    else yield { content: { role: 'model', parts: [{ text: step.text }] }, turnComplete: true }
  }
  async connect(): Promise<BaseLlmConnection> {
    throw new Error('no live')
  }
  /** What the tools answered, in order. */
  responses(): unknown[] {
    return this.requests.at(-1)!.contents.flatMap((c) => c.parts ?? []).filter((p) => p.functionResponse).map((p) => p.functionResponse!.response)
  }
  prompt(index = 0): string {
    return this.requests[index].contents.flatMap((c) => c.parts ?? []).find((p) => p.text)?.text ?? ''
  }
}

let seq = 0
function span(o: Partial<NormalizedSpan> = {}): NormalizedSpan {
  seq++
  return {
    traceId: seq.toString(16).padStart(32, '0'), spanId: seq.toString(16).padStart(16, '0'), parentSpanId: null,
    name: 'POST /api/checkout', kind: 'server', service: 'shop', serviceVersion: 'v1', scope: null, startTimeMs: Date.now() - 60_000,
    durationMs: 250, status: 'unset', statusMessage: null, attributes: {}, resource: {}, events: [], ...o,
  }
}

async function setup(steps: Step[]) {
  const storage = new MemoryStorage()
  await storage.insertSpans([span(), span({ durationMs: 900 })])
  const boards = new Boards(MemoryRecordStore.open())
  const board = await boards.create({ title: 'Checkout' })
  const llm = new ScriptedLlm(steps)
  const builder = createBoardBuilder({ boards, sources: { storage, now: Date.now }, model: llm })
  const events: BoardTurnEvent[] = []
  return { boards, board, llm, builder, events, emit: (e: BoardTurnEvent) => events.push(e) }
}

const p95 = { title: 'p95 checkout', source: { kind: 'operation', operation: 'POST /api/checkout', window: '1h', metric: 'p95' } }

describe('board builder', () => {
  it('looks up monitored workflows and builds an n8n failure chart and latency stat from live sources', async () => {
    const t = await setup([])
    const sourceId = '00000000-0000-4000-8000-000000000001'
    const workflowId = 'checkout'
    const sources = {
      storage: new MemoryStorage(), now: () => 1_000,
      flows: {
        sources: async () => [{
          id: sourceId, project: 'shop', label: 'n8n.example', historyDays: 7 as const,
          workflows: [{ id: workflowId, name: 'Checkout', active: true }],
        }],
        metrics: async () => ({ runs: 5, failures: 2, completed: 5, p95Ms: 120, lastRunMs: 500 }),
        trend: async () => ({ fromMs: 1, toMs: 1000, series: [{ startMs: 1, runs: 5, failures: 2 }] }),
      },
    }
    const p95 = { kind: 'flow', sourceId, workflowId, days: 7, metric: 'p95' } as const
    const trend = { kind: 'flow-trend', sourceId, workflowId, days: 7, metric: 'failures' } as const
    const llm = new ScriptedLlm([
      { call: 'list_flows', args: { name: 'checkout', project: 'shop' } },
      { call: 'add_blocks', args: { blocks: [{ title: 'Checkout failures', source: trend }, { title: 'Checkout duration', source: p95 }] } },
      { text: 'Added two live workflow blocks.' },
    ])
    await createBoardBuilder({ boards: t.boards, sources, model: llm }).turn(t.board.id, 'Show checkout workflow failures and p95.', { emit: t.emit })
    expect(llm.responses()[0]).toMatchObject({ workflows: [{ sourceId, workflowId, name: 'Checkout' }] })
    const blocks = (await t.boards.get(t.board.id)).blocks
    expect(blocks).toMatchObject([{ view: 'line', source: trend }, { view: 'stat', source: p95 }])
    expect(await fetchSource(blocks[0].source, sources)).toMatchObject({ lines: [{ points: [{ v: 2 }] }] })
    expect(await fetchSource(blocks[1].source, sources)).toMatchObject({ unit: 'ms', value: 120 })
    expect(await fetchSource({ ...p95, days: 30 }, sources)).toMatchObject({ days: 7 })
  })


  it('looks up names, adds what is valid, reports what is not, and answers', async () => {
    const t = await setup([
      { call: 'preview_source', args: { source: { kind: 'operations', window: '1h' } } },
      { call: 'preview_source', args: { source: { kind: 'operations', window: '1y' } } },
      { call: 'add_blocks', args: { blocks: [p95, { title: 'Bad', source: { kind: 'operation', operation: 'x', window: '30d', metric: 'p95' } }] } },
      { text: 'Added the checkout p95.' },
    ])
    await t.builder.turn(t.board.id, 'show me checkout latency', { emit: t.emit })
    // The preview gave the model the exact names; the bad block came back as an error, the good one is on the board.
    const [preview, refused, added] = t.llm.responses() as [{ data: { operations: { operation: string }[] } }, { error: string }, { added: string[]; errors: string[] }]
    expect(refused.error).toContain('window')
    expect(preview.data.operations.map((o) => o.operation)).toEqual(['POST /api/checkout'])
    expect(added.added).toHaveLength(1)
    expect(added.errors).toEqual([expect.stringMatching(/^block 2: /)])
    const board = await t.boards.get(t.board.id)
    expect(board.blocks).toMatchObject([{ title: 'p95 checkout', view: 'stat', source: { kind: 'operation' } }])
    expect(t.events.map((e) => e.type)).toEqual(['step', 'step', 'step', 'board', 'reply'])
    expect(t.events.at(-1)).toEqual({ type: 'reply', text: 'Added the checkout p95.' })
    expect(await t.boards.messages(t.board.id)).toMatchObject([
      { role: 'user', text: 'show me checkout latency' },
      { role: 'assistant', text: 'Added the checkout p95.', version: 2 },
    ])
  })

  it('changes, restyles and removes blocks, and the board theme', async () => {
    const t = await setup([])
    const { added: [a, b] } = await t.boards.change(t.board.id, { action: 'add', blocks: [p95, { title: 'Note', source: { kind: 'note', text: 'hi' } }] })
    const llm = new ScriptedLlm([
      { call: 'update_blocks', args: { updates: [{ id: a, patch: { style: { size: 'XL', accent: 'red' }, layout: { x: 0, y: 0, w: 12, h: 3 } } }, { id: 'b-none', patch: { title: 'x' } }] } },
      { call: 'remove_blocks', args: { ids: [b] } },
      { call: 'set_board', args: { title: 'Checkout health', theme: { scale: 'L', density: 'compact' } } },
      { text: 'Made the p95 big and red.' },
    ])
    const builder = createBoardBuilder({ boards: t.boards, sources: { storage: new MemoryStorage(), now: Date.now }, model: llm })
    await builder.turn(t.board.id, 'make p95 huge and red across the top, drop the note', { emit: t.emit })
    const board = await t.boards.get(t.board.id)
    expect(board).toMatchObject({ title: 'Checkout health', theme: { scale: 'L', density: 'compact' } })
    expect(board.blocks).toMatchObject([{ id: a, style: { size: 'XL', accent: 'red' }, layout: { x: 0, y: 0, w: 12, h: 3 } }])
    const [updated] = llm.responses() as [{ updated: number; errors: string[] }]
    expect(updated).toEqual({ updated: 1, errors: [expect.stringContaining('b-none')] })
  })

  it('puts the board on the Overview tab beside the others when asked, and takes only its own board off', async () => {
    const t = await setup([{ call: 'set_home', args: { on: true, mode: 'tabs' } }, { text: 'On the Overview, as a tab.' }, { call: 'set_home', args: { on: false } }, { text: 'Off.' }])
    await t.builder.turn(t.board.id, 'вынеси на главный экран', { emit: t.emit })
    expect(await t.boards.home()).toMatchObject({ boards: [{ id: t.board.id }], mode: 'tabs' })
    const other = await t.boards.create({ title: 'Other' })
    await t.boards.changeHome({ add: other.id })
    expect((await t.boards.home())?.boards.map((b) => b.id)).toEqual([t.board.id, other.id])
    await t.builder.turn(t.board.id, 'убери с главного', { emit: t.emit })
    expect((await t.boards.home())?.boards.map((b) => b.id)).toEqual([other.id])
  })

  it('shows the model the board and the conversation so far', async () => {
    const t = await setup([{ text: 'Nothing to change.' }, { text: 'Still nothing.' }])
    await t.boards.change(t.board.id, { action: 'add', blocks: [p95] })
    await t.builder.turn(t.board.id, 'what is on it?', { emit: t.emit })
    await t.builder.turn(t.board.id, 'and now?', { emit: t.emit })
    expect(t.llm.prompt(0)).toContain(describeBoard(await t.boards.get(t.board.id)))
    expect(t.llm.prompt(0)).toContain('Request: what is on it?')
    expect(t.llm.prompt(1)).toContain('Conversation so far:\nPerson: what is on it?\nYou: Nothing to change.')
  })

  it('takes one request per board at a time, and refuses an empty or endless one', async () => {
    const t = await setup(['hang'])
    const stop = new AbortController()
    const first = t.builder.turn(t.board.id, 'build it', { emit: t.emit, signal: stop.signal })
    await expect(t.builder.turn(t.board.id, 'again', { emit: t.emit })).rejects.toMatchObject({ status: 409 })
    stop.abort()
    await first
    expect(t.events.at(-1)).toEqual({ type: 'error', message: 'stopped' })
    await expect(t.builder.turn(t.board.id, '   ', { emit: t.emit })).rejects.toMatchObject({ status: 400 })
    await expect(t.builder.turn(t.board.id, 'x'.repeat(2001), { emit: t.emit })).rejects.toMatchObject({ status: 400 })
    await expect(t.builder.turn('aaaaaaaaaaaa', 'hi', { emit: t.emit })).rejects.toMatchObject({ status: 404 })
  })

  it('retries a leaked JSON call for a text answer without write tools', async () => {
    const t = await setup([{ text: '{"tool_call":{"name":"add_blocks","args":{' }, { text: 'Which metric should I add?' }])
    await t.builder.turn(t.board.id, 'add something', { emit: t.emit })
    expect(t.events.at(-1)).toEqual({ type: 'reply', text: 'Which metric should I add?' })
    expect(Object.keys(t.llm.requests.at(-1)!.toolsDict))
      .toEqual(['list_goals', 'goal_catalog', 'list_sources', 'preview_source'])
  })

  it.each([
    '<invoke name="update_blocks"><parameter name="updates">[',
    'Nothing has been changed in this reply. Here are several options for the layout.',
  ])('applies a requested move after an earlier advice turn and a failed first answer: %s', async (firstReply) => {
    const t = await setup([
      { text: 'Рекомендую сдвинуть второй блок влево.' },
      { text: firstReply },
      { call: 'update_blocks', args: () => ({ updates: [{
        id: seeded.blocks[1].id,
        patch: { layout: { x: 4, y: 0, w: 4, h: 2 }, title: 'Unrequested change' },
      }] }) },
      { text: 'A very long explanation that would be redundant after the move.' },
    ])
    const seeded = (await t.boards.change(t.board.id, { action: 'add', blocks: [
      { ...p95, layout: { x: 0, y: 0, w: 4, h: 2 } },
      { ...p95, title: 'Conversion', layout: { x: 8, y: 0, w: 4, h: 2 } },
    ] })).board
    await t.builder.turn(t.board.id, 'Порекомендуй, но не рендери.', { emit: t.emit })
    await t.builder.turn(t.board.id, 'Сдвинь второй блок влево, не меняй размер.', { emit: t.emit })

    expect(t.llm.requests[1].toolsDict).toHaveProperty('update_blocks')
    expect(Object.keys(t.llm.requests[2].toolsDict)).toEqual(['update_blocks'])
    expect(t.llm.prompt(2)).not.toContain('Conversation so far')
    expect((await t.boards.get(t.board.id)).blocks).toEqual([
      seeded.blocks[0],
      { ...seeded.blocks[1], layout: { x: 4, y: 0, w: 4, h: 2 } },
    ])
    expect(t.events.at(-1)).toEqual({ type: 'reply', text: 'Расположение блоков обновлено.' })
  })

  it('does not retry a move after the coordinates have already been saved', async () => {
    const t = await setup([
      { call: 'update_blocks', args: () => ({ updates: [{
        id: seeded.blocks[0].id,
        patch: { layout: { x: 4, y: 0, w: 4, h: 2 } },
      }] }) },
      { text: '{"tool_call":{"name":"update_blocks","args":{' },
    ])
    const seeded = (await t.boards.change(t.board.id, { action: 'add', blocks: [{ ...p95, layout: { x: 8, y: 0, w: 4, h: 2 } }] })).board
    await t.builder.turn(t.board.id, "Move the block to x=4, don't change its size.", { emit: t.emit })
    expect(t.llm.requests).toHaveLength(2)
    expect(t.events.filter((e) => e.type === 'board')).toHaveLength(1)
    expect(t.events.at(-1)).toEqual({ type: 'reply', text: 'Updated the block layout.' })
  })

  it('answers a recommendation in chat and leaves the board and goals out of the write path', async () => {
    const t = await setup([
      { text: 'Here are the metrics: <invoke name="add_blocks"><parameter name="blocks">[{"title":"Conversions"}' },
      { text: 'Рекомендую тренд конверсии и число визитов с промптом.' },
      { call: 'add_blocks', args: { blocks: [p95] } },
      { text: 'Добавил p95.' },
    ])
    await t.builder.turn(t.board.id, 'порекомендуй, но не рендери', { emit: t.emit })
    expect(await t.boards.get(t.board.id)).toEqual(t.board)
    expect(t.events).toEqual([{ type: 'reply', text: 'Рекомендую тренд конверсии и число визитов с промптом.' }])
    expect((await t.boards.messages(t.board.id)).at(-1)?.text).not.toContain('<invoke')
    for (const request of t.llm.requests) {
      expect(Object.keys(request.toolsDict))
        .toEqual(['list_goals', 'goal_catalog', 'list_sources', 'preview_source'])
    }
    await t.builder.turn(t.board.id, 'добавь p95 на борд', { emit: t.emit })
    expect((await t.boards.get(t.board.id)).blocks).toHaveLength(1)
  })
})

describe('board chat API', () => {
  let collector: Collector | undefined
  afterEach(async () => { await collector?.close(); collector = undefined })

  it('streams the turn: steps, the board as it changes, then the answer; keeps the chat', async () => {
    const llm = new ScriptedLlm([{ call: 'add_blocks', args: { blocks: [{ title: 'Services', source: { kind: 'services' } }] } }, { text: 'Added services.' }])
    const boards = new Boards(MemoryRecordStore.open())
    collector = await startCollector({ port: 0, uiDir: false, boardModel: llm, boards })
    expect(await (await fetch(`${collector.url}/api/boards/builder`)).json()).toEqual({ enabled: true })
    const board = await (await fetch(`${collector.url}/api/boards`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ title: 'B' }) })).json() as { id: string }
    const res = await fetch(`${collector.url}/api/boards/${board.id}/chat`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ message: 'add services' }) })
    expect(res.headers.get('content-type')).toBe('application/x-ndjson')
    const events = (await res.text()).trim().split('\n').map((line) => JSON.parse(line) as BoardTurnEvent)
    expect(events.map((e) => e.type)).toEqual(['step', 'board', 'reply'])
    expect(events[1]).toMatchObject({ type: 'board', board: { blocks: [{ title: 'Services' }] } })
    expect(await (await fetch(`${collector.url}/api/boards/${board.id}/messages`)).json()).toMatchObject([{ role: 'user' }, { role: 'assistant', text: 'Added services.' }])
    await boards.addMessage(board.id, { role: 'assistant', text: '<invoke name="add_blocks">', atMs: Date.now() })
    const messages = await (await fetch(`${collector.url}/api/boards/${board.id}/messages`)).text()
    expect(messages).not.toContain('<invoke')
    expect(messages).toContain('The model returned an incomplete answer.')
    const foreign = await fetch(`${collector.url}/api/boards/${board.id}/chat`, { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://evil.example' }, body: JSON.stringify({ message: 'x' }) })
    expect(foreign.status).toBe(403)
  })

  it('attaches only countable evidence from the selected session to the confirmed chat turn', async () => {
    const { SemanticStore } = await import('../src/collector/semantic.js')
    const semantic = new SemanticStore(':memory:')
    await semantic.append(JSON.stringify({
      schema: 'next-observer/semantic-checkpoint@1', app: 'site', sessionId: 'session', id: 'open',
      previousId: null, sequence: 1, timestamp: Date.now(), reason: 'initial',
      interaction: { id: 'prompt', prompt: 'PRIVATE MESSAGE', status: 'completed' },
      state: { route: '/studio?private=value', components: [] },
    }))
    const boards = new Boards(MemoryRecordStore.open())
    const board = await boards.create({ title: 'Test' })
    const llm = new ScriptedLlm([{ text: 'Which of these actions should count?' }])
    collector = await startCollector({ port: 0, uiDir: false, boards, semantic, boardModel: llm })
    const goalSource = { app: 'site', session: 'session', checkpoint: 'open' }
    const chat = (source: unknown) => fetch(`${collector!.url}/api/boards/${board.id}/chat`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ message: 'Help me define success', goalSource: source }),
    })
    expect((await chat({ ...goalSource, checkpoint: 'missing' })).status).toBe(404)
    expect(await boards.messages(board.id)).toEqual([])
    expect(await (await chat(goalSource)).text()).toContain('Which of these actions should count?')
    expect(llm.prompt()).toContain('"selected":{"checkpoint":"open","sequence":1,"route":"/studio","pageView":true,"events":["semantic.prompt-sent"]}')
    expect(llm.prompt()).not.toContain('PRIVATE MESSAGE')
    expect(llm.prompt()).not.toContain('private=value')
    expect((await boards.messages(board.id))[0]).toMatchObject({ role: 'user', goalSource })
  })

  it('answers 409 to a second request while the first is still changing the board', async () => {
    collector = await startCollector({ port: 0, uiDir: false, boardModel: new ScriptedLlm(['hang']) })
    const board = await (await fetch(`${collector.url}/api/boards`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ title: 'B' }) })).json() as { id: string }
    const stop = new AbortController()
    const first = fetch(`${collector.url}/api/boards/${board.id}/chat`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ message: 'build it' }), signal: stop.signal }).catch(() => undefined)
    await new Promise((r) => setTimeout(r, 100))
    const second = await fetch(`${collector.url}/api/boards/${board.id}/chat`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ message: 'again' }) })
    expect(second.status).toBe(409)
    expect(((await second.json()) as { error: string }).error).toContain('earlier request')
    stop.abort()
    await first
  })

  it('says chat needs a model when there is none', async () => {
    collector = await startCollector({ port: 0, uiDir: false })
    expect(await (await fetch(`${collector.url}/api/boards/builder`)).json()).toMatchObject({ enabled: false, reason: expect.stringContaining('OBSERVE_AI=real') })
    const board = await (await fetch(`${collector.url}/api/boards`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ title: 'B' }) })).json() as { id: string }
    const res = await fetch(`${collector.url}/api/boards/${board.id}/chat`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ message: 'x' }) })
    expect(res.status).toBe(503)
  })
})

describe('board builder and product goals', () => {
  it('finds the recorded application, reuses a matching goal and links the new goal to a board block', async () => {
    const { SemanticStore } = await import('../src/collector/semantic.js')
    const semantic = new SemanticStore(':memory:')
    const now = Date.now()
    await semantic.append(JSON.stringify({ schema: 'next-observer/semantic-checkpoint@1', app: 'site', sessionId: 's', id: 's-1', previousId: null, sequence: 1, timestamp: now - 1000, reason: 'initial', state: { route: '/markets/btc', components: [] } }))
    await semantic.append(JSON.stringify({ schema: 'next-observer/semantic-checkpoint@1', app: 'site', sessionId: 's', id: 's-2', previousId: 's-1', sequence: 2, timestamp: now - 500, reason: 'action', state: { route: '/markets/btc', components: [] }, action: { type: 'market.open-venue', payload: { venue: 'kalshi' } } }))
    const boards = new Boards(MemoryRecordStore.open())
    const board = await boards.create({ title: 'Product' })
    const goal = { app: 'site', kind: 'event', name: 'Went to Kalshi', conditions: [{ on: 'event', op: 'equals', value: 'market.open-venue', payload: { field: 'venue', equals: 'kalshi' } }] }
    const llm = new ScriptedLlm([
      { call: 'list_goals', args: {} },
      { call: 'goal_catalog', args: { app: 'site' } },
      { call: 'create_goal', args: { goal } },
      { call: 'create_goal', args: { goal: { ...goal, name: 'Equivalent definition' } } },
      { call: 'create_goal', args: { goal: { app: 'site', kind: 'event', name: 'Bad', conditions: [{ on: 'event', op: 'starts', value: 'x' }] } } },
      { call: 'add_blocks', args: async () => ({ blocks: [{ title: 'Conversions', source: { kind: 'goal', goalId: (await semantic.goals.list('site'))[0].id, window: '7d' } }] }) },
      { text: 'Created the goal and added the Conversions report.' },
    ])
    const builder = createBoardBuilder({ boards, sources: { storage: new MemoryStorage(), now: () => now, goals: semantic.goals, recordedApplications: () => semantic.recordedApplications() }, model: llm })
    await builder.turn(board.id, 'заведи цель переход на Kalshi и покажи конверсии', { emit: () => {} })
    const [listed, catalog, created, reused, refused] = llm.responses() as [{ goals: unknown[]; applications: string[] }, { events: { type: string; fields: string[] }[] }, { id: string; created: boolean }, { id: string; created: boolean }, { error: string }]
    expect(listed).toEqual({ goals: [], applications: ['site'] })
    expect(catalog.events).toEqual([{ type: 'market.open-venue', count: 1, sessions: 1, fields: ['venue'], values: { venue: ['kalshi'] } }])
    expect(created.id).toMatch(/^[0-9a-f]{16}$/)
    expect(created.created).toBe(true)
    expect(reused).toMatchObject({ id: created.id, created: false })
    expect(refused.error).toBeTruthy()
    expect((await semantic.goals.list('site')).map((g) => g.name)).toEqual(['Went to Kalshi'])
    expect((await boards.get(board.id)).blocks).toMatchObject([{ source: { kind: 'goal', goalId: created.id }, view: 'stat' }])
    semantic.close()
  })

  it('tells the model goals are not available without Semantic', async () => {
    const t = await setup([{ call: 'list_goals', args: {} }, { text: 'No goals here.' }])
    await t.builder.turn(t.board.id, 'goals?', { emit: t.emit })
    expect(t.llm.responses()[0]).toEqual({ error: expect.stringContaining('--semantic-db') })
  })
})
