import { afterEach, describe, expect, it } from 'vitest'
import { MemoryStorage, startCollector, type Collector, type NormalizedSpan } from '../src/collector/index.js'

let collector: Collector | undefined
afterEach(async () => {
  await collector?.close()
  collector = undefined
})

let seq = 0
function span(o: Partial<NormalizedSpan> = {}): NormalizedSpan {
  seq++
  return {
    traceId: seq.toString(16).padStart(32, '0'), spanId: seq.toString(16).padStart(16, '0'), parentSpanId: null,
    name: 'GET /api/markets', kind: 'server', service: 'shop', serviceVersion: 'v1', scope: null, startTimeMs: Date.now() - 60_000,
    durationMs: 120, status: 'unset', statusMessage: null, attributes: {}, resource: {}, events: [], ...o,
  }
}

async function start(options: Parameters<typeof startCollector>[0] = {}) {
  const storage = new MemoryStorage()
  await storage.insertSpans([span({ durationMs: 100 }), span({ durationMs: 300, status: 'error', statusMessage: 'db timeout' })])
  collector = await startCollector({ port: 0, uiDir: false, storage, ...options })
  return collector
}

function call(path: string, init: { method?: string; body?: unknown; headers?: Record<string, string> } = {}) {
  const body = init.body === undefined ? undefined : typeof init.body === 'string' ? init.body : JSON.stringify(init.body)
  return fetch(`${collector!.url}${path}`, {
    method: init.method ?? (body ? 'POST' : 'GET'),
    headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...init.headers },
    body,
  })
}

describe('boards API', () => {
  it('creates a board, adds a block and serves the block’s live data', async () => {
    await start()
    expect(await (await call('/api/boards')).json()).toEqual([])
    const created = await call('/api/boards', { body: { title: 'Markets' } })
    expect(created.status).toBe(201)
    const board = await created.json() as { id: string; version: number }
    const added = await call(`/api/boards/${board.id}`, { body: { action: 'add', version: board.version, blocks: [{ title: 'p95', source: { kind: 'operation', operation: 'GET /api/markets', window: '1h', metric: 'p95' } }] } })
    expect(added.status).toBe(200)
    const { added: [blockId] } = await added.json() as { added: string[] }
    const first = await (await call(`/api/boards/${board.id}/blocks/${blockId}`)).json() as { data: unknown; fetchedAtMs: number; refreshMs: number }
    expect(first).toMatchObject({ data: { kind: 'operation', metric: 'p95', value: 300, count: 2 }, refreshMs: 15_000 })
    // A second screen a moment later gets the same answer, not a second query.
    const second = await (await call(`/api/boards/${board.id}/blocks/${blockId}`)).json() as { fetchedAtMs: number }
    expect(second.fetchedAtMs).toBe(first.fetchedAtMs)
    expect(await (await call('/api/boards')).json()).toMatchObject([{ id: board.id, title: 'Markets', blocks: 1 }])
  })

  it('pins a chat card: onto a new board, then onto that board again', async () => {
    await start()
    const card = { kind: 'errors', service: 'shop', operation: 'GET /api/markets', errorRate: 0.5, errors: 1, message: 'db timeout', traceIds: [] }
    const pinned = await call('/api/boards/pin', { body: { card } })
    expect(pinned.status).toBe(201)
    const { board, blockId } = await pinned.json() as { board: { id: string; title: string; blocks: { id: string; source: unknown }[] }; blockId: string }
    expect(board.title).toBe('Pinned from chat')
    expect(board.blocks[0]).toMatchObject({ id: blockId, source: { kind: 'errors', operation: 'GET /api/markets', window: '24h' } })
    const again = await (await call('/api/boards/pin', { body: { card: { kind: 'silent', service: 'shop', lastSpanSecondsAgo: 300 }, boardId: board.id } })).json() as { board: { id: string; blocks: unknown[] } }
    expect(again.board).toMatchObject({ id: board.id, blocks: [{}, { source: { kind: 'services' } }] })
    const data = await (await call(`/api/boards/${board.id}/blocks/${blockId}`)).json()
    expect(data).toMatchObject({ data: { kind: 'errors', rows: [{ operation: 'GET /api/markets', message: 'db timeout' }] } })
    expect((await call('/api/boards/pin', { body: { card: { kind: 'made-up' } } })).status).toBe(400)
    // A card whose names are longer than a block may hold is refused before any board is made for it.
    const before = (await (await call('/api/boards')).json() as unknown[]).length
    expect((await call('/api/boards/pin', { body: { card: { kind: 'errors', service: 'shop', operation: 'x'.repeat(201) } } })).status).toBe(400)
    expect((await (await call('/api/boards')).json() as unknown[]).length).toBe(before)
  })

  it('refuses changes from another origin, without JSON, on an older version, and answers 404 for what is not there', async () => {
    await start()
    const board = await (await call('/api/boards', { body: { title: 'B' } })).json() as { id: string }
    expect((await call('/api/boards', { body: { title: 'evil' }, headers: { origin: 'https://evil.example' } })).status).toBe(403)
    expect((await call(`/api/boards/${board.id}`, { body: { action: 'delete' }, headers: { origin: 'https://evil.example' } })).status).toBe(403)
    expect((await call('/api/boards', { method: 'POST', body: 'title=x', headers: { 'content-type': 'application/x-www-form-urlencoded' } })).status).toBe(415)
    await call(`/api/boards/${board.id}`, { body: { action: 'rename', title: 'C' } })
    const stale = await call(`/api/boards/${board.id}`, { body: { action: 'rename', title: 'D', version: 1 } })
    expect(stale.status).toBe(409)
    expect(((await stale.json()) as { error: string }).error).toContain('reload')
    expect((await call(`/api/boards/${board.id}/blocks/b-none`)).status).toBe(404)
    expect((await call('/api/boards/aaaaaaaaaaaa')).status).toBe(404)
    expect((await call(`/api/boards/${board.id}`, { body: { action: 'delete' } })).status).toBe(200)
    expect((await call(`/api/boards/${board.id}`)).status).toBe(404)
  })

  it('puts a board on the Overview tab with a layout and takes it back', async () => {
    await start()
    const board = await (await call('/api/boards', { body: { title: 'Home' } })).json() as { id: string }
    expect(await (await call('/api/boards/home')).json()).toEqual({ board: null })
    expect(await (await call('/api/boards/home', { body: { boardId: board.id } })).json()).toMatchObject({ board: { id: board.id, title: 'Home' }, mode: 'stack' })
    expect(await (await call('/api/boards/home', { body: { boardId: board.id, mode: 'tabs' } })).json()).toMatchObject({ mode: 'tabs' })
    expect((await call('/api/boards/home', { body: { boardId: board.id, mode: 'sideways' } })).status).toBe(400)
    expect(await (await call('/api/boards/home')).json()).toMatchObject({ board: { id: board.id } })
    expect((await call('/api/boards/home', { body: { boardId: null }, headers: { origin: 'https://evil.example' } })).status).toBe(403)
    expect((await call('/api/boards/home', { body: { boardId: 7 } })).status).toBe(400)
    expect((await call('/api/boards/home', { body: { boardId: 'aaaaaaaaaaaa' } })).status).toBe(404)
    expect(await (await call('/api/boards/home', { body: { boardId: null } })).json()).toEqual({ board: null })
  })

  it('stays behind the UI password', async () => {
    await start({ uiPassword: 'secret' })
    expect((await call('/api/boards')).status).toBe(401)
    const auth = { authorization: 'Basic ' + Buffer.from('me:secret').toString('base64') }
    expect((await call('/api/boards', { headers: auth })).status).toBe(200)
  })
})
