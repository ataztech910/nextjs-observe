import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { blockFromCard } from '../src/boards/pin.js'
import { fetchSource } from '../src/boards/sources.js'
import { BoardError, makeBlock, place, refreshMs, validBlock, type Block } from '../src/boards/spec.js'
import { Boards, KEPT_MESSAGES, KEPT_VERSIONS } from '../src/boards/store.js'
import type { CollectionSchema, RecordStore } from '../src/storage/record-store.js'
import { SqliteRecordStore } from '../src/storage/sqlite-record-store.js'
import { MemoryRecordStore } from './contract/memory-record-store.js'
import type { EvidenceCard } from '../src/collector/chat.js'
import { pinnableCard } from '../src/boards/pin.js'
import { MemoryStorage } from '../src/collector/memory-storage.js'
import type { NormalizedSpan } from '../src/collector/types.js'

const NOW = 1_800_000_000_000
const MIN = 60_000
const HOUR_MS = 60 * MIN
let seq = 0
function span(o: Partial<NormalizedSpan> = {}): NormalizedSpan {
  seq++
  return {
    traceId: seq.toString(16).padStart(32, '0'), spanId: seq.toString(16).padStart(16, '0'), parentSpanId: null,
    name: 'GET /api/markets', kind: 'server', service: 'shop', serviceVersion: 'v1', scope: null, startTimeMs: NOW - MIN,
    durationMs: 100, status: 'unset', statusMessage: null, attributes: {}, resource: {}, events: [], ...o,
  }
}
const at = (block: Pick<Block, 'layout'>) => block.layout
const operation = { kind: 'operation', operation: 'GET /api/markets', window: '1h', metric: 'p95' } as const

describe('board spec', () => {
  it('gives a block its default view and the first free place, left to right, then the next row', () => {
    const blocks: Block[] = []
    for (let i = 0; i < 5; i++) blocks.push(makeBlock({ title: `p95 ${i}`, source: operation }, blocks, `b-${i}`))
    expect(blocks.map((b) => b.view)).toEqual(['stat', 'stat', 'stat', 'stat', 'stat'])
    expect(blocks.map(at)).toEqual([
      { x: 0, y: 0, w: 3, h: 2 }, { x: 3, y: 0, w: 3, h: 2 }, { x: 6, y: 0, w: 3, h: 2 }, { x: 9, y: 0, w: 3, h: 2 }, { x: 0, y: 2, w: 3, h: 2 },
    ])
    // A wide block does not squeeze into the gap after the fifth one.
    expect(place(blocks, { w: 12, h: 3 })).toEqual({ x: 0, y: 4, w: 12, h: 3 })
    expect(place(blocks, { w: 9, h: 1 })).toEqual({ x: 3, y: 2, w: 9, h: 1 })
    // Room above a block lower down is free; a tall block that would reach into it is not.
    const low = [{ layout: { x: 0, y: 5, w: 12, h: 1 } }]
    expect(place(low, { w: 3, h: 1 })).toEqual({ x: 0, y: 0, w: 3, h: 1 })
    expect(place(low, { w: 3, h: 6 })).toEqual({ x: 0, y: 6, w: 3, h: 6 })
    // Nothing free down to the last row: a 400 that says so, not a crash.
    const full = [{ layout: { x: 0, y: 0, w: 12, h: 24 } }, ...Array.from({ length: 8 }, (_, i) => ({ layout: { x: 0, y: 24 + i * 24, w: 12, h: 24 } }))]
    expect(() => place(full, { w: 1, h: 1 })).toThrow(expect.objectContaining({ status: 400, message: expect.stringContaining('the board is full') }))
  })

  it('refuses a view the source cannot be shown as, a block outside the 12 columns, and unknown fields', () => {
    expect(() => makeBlock({ title: 'x', source: operation, view: 'table' }, [], 'b-1')).toThrow('shown as stat, not table')
    expect(() => makeBlock({ title: 'x', source: operation, layout: { x: 10, y: 0, w: 3, h: 1 } }, [], 'b-1')).toThrow('12 columns')
    expect(() => makeBlock({ title: 'x', source: { ...operation, sql: 'DROP TABLE spans' } }, [], 'b-1')).toThrow(BoardError)
    expect(() => makeBlock({ title: 'x', source: { ...operation, window: '30d' } }, [], 'b-1')).toThrow(BoardError)
    expect(() => validBlock({ id: 'b-1', title: 'x', source: operation, view: 'stat', layout: { x: 0, y: 0, w: 3, h: 2 }, style: { accent: 'pink' } })).toThrow(BoardError)
  })

  it('refreshes a short window often and a long one rarely', () => {
    expect([refreshMs('15m'), refreshMs('1h'), refreshMs('24h'), refreshMs('7d'), refreshMs(undefined)]).toEqual([15_000, 15_000, 60_000, 300_000, 15_000])
  })
})

let dir: string | undefined
afterEach(() => { if (dir) rmSync(dir, { recursive: true, force: true }); dir = undefined })
const stores: [string, () => RecordStore][] = [
  ['memory', () => MemoryRecordStore.open()],
  ['sqlite', () => SqliteRecordStore.open(':memory:')],
]
/** The store with slow board reads: two changes at once both read before either saves, unless a transaction parts them. */
function slowReads(store: RecordStore): RecordStore {
  return {
    async collection<T extends object>(name: string, schema: CollectionSchema) {
      const collection = await store.collection<T>(name, schema)
      return name !== 'board_docs' ? collection : new Proxy(collection, {
        get(target, key) {
          const value = Reflect.get(target, key) as unknown
          if (typeof value !== 'function') return value
          if (key !== 'get') return value.bind(target)
          return async (...args: unknown[]) => {
            const read: unknown = await value.apply(target, args)
            await new Promise((resolve) => setTimeout(resolve, 5))
            return read
          }
        },
      })
    },
    transaction: (work) => store.transaction((tx) => work(slowReads(tx))),
    close: () => store.close(),
  }
}
/** The Overview setting as stored, read past Boards. */
const storedHome = async (store: RecordStore) =>
  (await (await store.collection<{ key: string; value: unknown }>('board_options', { key: ['key'], fields: { key: 'text', value: 'json' } })).get({ key: 'home' }))?.value

describe.each(stores)('%s board store', (_name, make) => {
  it('creates, lists newest first, changes and deletes boards', async () => {
    let clock = NOW
    const boards = new Boards(make(), () => clock++)
    const first = await boards.create({ title: 'Markets' })
    const second = await boards.create({ title: 'Checks', description: 'what the robots see' })
    expect((await boards.list()).map((b) => b.title)).toEqual(['Checks', 'Markets'])
    const { board, added } = await boards.change(first.id, { action: 'add', blocks: [{ title: 'p95', source: operation }, { title: 'Note', source: { kind: 'note', text: 'hello' } }] })
    expect(added).toHaveLength(2)
    expect(board.version).toBe(2)
    expect((await boards.list())[0]).toMatchObject({ id: first.id, blocks: 2 })
    const renamed = (await boards.change(first.id, { action: 'rename', title: 'Market health' }, 2)).board
    expect(renamed).toMatchObject({ title: 'Market health', version: 3 })
    const moved = (await boards.change(first.id, { action: 'update', id: added[0], patch: { layout: { x: 6, y: 0, w: 6, h: 3 }, style: { size: 'XL', accent: 'red' } } })).board
    expect(moved.blocks[0]).toMatchObject({ layout: { x: 6, y: 0, w: 6, h: 3 }, style: { size: 'XL', accent: 'red' } })
    expect((await boards.change(first.id, { action: 'theme', theme: { scale: 'L' } })).board.theme).toEqual({ mode: 'auto', density: 'comfortable', scale: 'L' })
    expect((await boards.change(first.id, { action: 'remove', ids: [added[1]] })).board.blocks.map((b) => b.id)).toEqual([added[0]])
    expect((await boards.versions(first.id)).map((b) => b.version)).toEqual([6, 5, 4, 3, 2, 1])
    await boards.remove(second.id)
    await expect(boards.get(second.id)).rejects.toThrow('board not found')
    expect(await boards.versions(second.id)).toEqual([])
  })

  it('saves a resized block and its displaced neighbors in one version', async () => {
    const boards = new Boards(make())
    const { id } = await boards.create({ title: 'Layout' })
    const { board, added: [left, right, bottom] } = await boards.change(id, { action: 'add', blocks: [
      { title: 'Left', source: operation, layout: { x: 0, y: 0, w: 4, h: 2 } },
      { title: 'Right', source: operation, layout: { x: 4, y: 0, w: 4, h: 2 } },
      { title: 'Bottom', source: operation, layout: { x: 0, y: 2, w: 12, h: 2 } },
    ] })
    const first = (await boards.change(id, { action: 'layout', id: left, layout: { x: 0, y: 0, w: 8, h: 2 } }, board.version)).board
    expect(first.version).toBe(board.version + 1)
    expect(first.blocks.find((block) => block.id === right)?.layout).toEqual({ x: 8, y: 0, w: 4, h: 2 })
    expect(first.blocks.find((block) => block.id === bottom)).toEqual(board.blocks[2])

    const resize = { action: 'layout', id: left, layout: { x: 0, y: 0, w: 12, h: 2 } }
    await expect(boards.change(id, resize, board.version)).rejects.toThrow('the board changed')
    const second = (await boards.change(id, resize, first.version)).board
    expect(second.blocks.find((block) => block.id === right)?.layout).toEqual({ x: 8, y: 4, w: 4, h: 2 })
    expect((await boards.change(id, resize, second.version)).board).toEqual(second)
  })

  it('accepts a complete, nonoverlapping layout and rejects missing, duplicate or overlapping blocks', async () => {
    const boards = new Boards(make())
    const { id } = await boards.create({ title: 'Board' })
    const { board, added: [left, right] } = await boards.change(id, { action: 'add', blocks: [
      { title: 'Left', source: operation, layout: { x: 0, y: 0, w: 4, h: 2 } },
      { title: 'Right', source: operation, layout: { x: 4, y: 0, w: 4, h: 2 } },
    ] })
    const positions = [
      { id: left, layout: { x: 4, y: 0, w: 4, h: 2 } },
      { id: right, layout: { x: 0, y: 0, w: 4, h: 2 } },
    ]
    const save = async (next = positions, version = board.version) => (await boards.change(id, { action: 'set_layout', positions: next }, version)).board
    await expect(save([positions[0]])).rejects.toThrow('each existing block')
    await expect(save([positions[0], positions[0]])).rejects.toThrow('each existing block')
    await expect(save([positions[0], { ...positions[1], layout: positions[0].layout }])).rejects.toThrow('cannot overlap')
    const saved = await save()
    expect(saved.version).toBe(board.version + 1)
    expect(saved.blocks).toEqual(board.blocks.map((block, index) => ({ ...block, layout: positions[index].layout })))
    await expect(save()).rejects.toThrow('the board changed')
  })

  it('refuses a change made on an older version, a block that is not there, and a new id', async () => {
    const boards = new Boards(make())
    const board = await boards.create({ title: 'B' })
    const { added } = await boards.change(board.id, { action: 'add', blocks: [{ title: 'p95', source: operation }] })
    await expect(boards.change(board.id, { action: 'rename', title: 'C' }, 1)).rejects.toThrow(expect.objectContaining({ status: 409 }))
    await expect(boards.change(board.id, { action: 'remove', ids: ['b-nope'] })).rejects.toThrow(expect.objectContaining({ status: 404 }))
    await expect(boards.change(board.id, { action: 'update', id: added[0], patch: { id: 'b-other' } })).rejects.toThrow('keeps its id')
    await expect(boards.change(board.id, { action: 'update', id: added[0], patch: { view: 'table' } })).rejects.toThrow('shown as stat')
    await expect(boards.change(board.id, { action: 'paint', color: 'pink' })).rejects.toThrow(expect.objectContaining({ status: 400 }))
    await expect(boards.create({ title: '' })).rejects.toThrow(expect.objectContaining({ status: 400 }))
    expect((await boards.get(board.id)).version).toBe(2)
  })

  it('keeps the chat of a board in order, the latest lines only, and forgets it with the board', async () => {
    const boards = new Boards(make())
    const board = await boards.create({ title: 'Talk' })
    const other = await boards.create({ title: 'Other' })
    for (let i = 0; i < KEPT_MESSAGES + 3; i++) await boards.addMessage(board.id, { role: i % 2 ? 'assistant' : 'user', text: `line ${i}`, atMs: i, ...(i % 2 ? { version: i } : {}) })
    await boards.addMessage(other.id, { role: 'user', text: 'elsewhere', atMs: 0 })
    const lines = await boards.messages(board.id)
    expect(lines).toHaveLength(KEPT_MESSAGES)
    expect(lines[0]).toEqual({ role: 'assistant', text: 'line 3', atMs: 3, version: 3 })
    expect(lines.at(-1)!.text).toBe(`line ${KEPT_MESSAGES + 2}`)
    await boards.remove(board.id)
    expect(await boards.messages(board.id)).toEqual([])
    expect(await boards.messages(other.id)).toHaveLength(1)
  })

  it('puts up to ten boards on the Overview tab, in the order they came, and forgets one when it goes', async () => {
    const store = make()
    const boards = new Boards(store)
    const a = await boards.create({ title: 'A' })
    const b = await boards.create({ title: 'B' })
    const titles = async () => (await boards.home())?.boards.map((x) => x.title)
    expect(await boards.home()).toBeUndefined()
    await boards.changeHome({ add: a.id })
    expect(await boards.home()).toMatchObject({ boards: [{ title: 'A' }], mode: 'stack' })
    await boards.changeHome({ add: a.id, mode: 'tabs' })
    // Another board joins after it — nothing is replaced — and the layout chosen before stays.
    await boards.changeHome({ add: b.id })
    expect(await titles()).toEqual(['A', 'B'])
    expect((await boards.home())?.mode).toBe('tabs')
    // Adding one already there keeps its place.
    await boards.changeHome({ add: a.id })
    expect(await titles()).toEqual(['A', 'B'])
    await boards.changeHome({ mode: 'overview-collapsed' })
    expect((await boards.home())?.mode).toBe('overview-collapsed')
    await expect(boards.changeHome({ mode: 'sideways' })).rejects.toThrow('mode is one of')
    await expect(boards.changeHome({ add: 'aaaaaaaaaaaa' })).rejects.toThrow('board not found')
    // Ten at most.
    for (let i = 0; i < 8; i++) await boards.changeHome({ add: (await boards.create({ title: `X${i}` })).id })
    expect(await titles()).toHaveLength(10)
    await expect(boards.changeHome({ add: (await boards.create({ title: 'Eleventh' })).id })).rejects.toThrow('at most 10 boards')
    await boards.changeHome({ remove: b.id })
    expect(await titles()).toEqual(['A', 'X0', 'X1', 'X2', 'X3', 'X4', 'X5', 'X6', 'X7'])
    await boards.remove(a.id)
    expect((await titles())?.[0]).toBe('X0')
    // Not just hidden: a deleted board's id is gone from the setting.
    expect((await storedHome(store) as { boardIds: string[] }).boardIds).not.toContain(a.id)
    await boards.changeHome({ clear: true })
    expect(await boards.home()).toBeUndefined()
    expect(await storedHome(store)).toBeUndefined()
  })

  it('reads the one-board setting an older observer stored', async () => {
    const { homeSetting } = await import('../src/boards/store.js')
    expect(homeSetting({ boardId: 'abc', mode: 'tabs' })).toEqual({ boardIds: ['abc'], mode: 'tabs' })
    expect(homeSetting({ boardIds: ['a', 7, 'b'], mode: 'nope' })).toEqual({ boardIds: ['a', 'b'], mode: 'stack' })
    expect(homeSetting({ boardIds: [] })).toBeUndefined()
    expect(homeSetting(null)).toBeUndefined()
  })

  it('holds at most 24 blocks and keeps the last versions only', async () => {
    const boards = new Boards(make())
    const board = await boards.create({ title: 'Full' })
    await boards.change(board.id, { action: 'add', blocks: Array.from({ length: 24 }, (_, i) => ({ title: `n${i}`, source: { kind: 'note', text: 'x' } })) })
    await expect(boards.change(board.id, { action: 'add', blocks: [{ title: 'one more', source: { kind: 'note', text: 'x' } }] })).rejects.toThrow('at most 24')
    for (let i = 0; i < KEPT_VERSIONS + 5; i++) await boards.change(board.id, { action: 'rename', title: `Full ${i}` })
    const versions = await boards.versions(board.id)
    expect(versions).toHaveLength(KEPT_VERSIONS)
    expect(versions[0].version).toBe(KEPT_VERSIONS + 7)
  })

  it('shares boards between two observers on one store and saves only one of two changes made on the same version', async () => {
    const store = slowReads(make())
    const a = new Boards(store)
    const b = new Boards(store)
    const board = await a.create({ title: 'Shared' })
    // Both list first: both are open when the two changes start, so neither waits for its collections.
    for (const observer of [a, b]) expect((await observer.list()).map((x) => x.title)).toEqual(['Shared'])
    const results = await Promise.allSettled([
      a.change(board.id, { action: 'rename', title: 'From A' }, board.version),
      b.change(board.id, { action: 'rename', title: 'From B' }, board.version),
    ])
    expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected'])
    expect(results.find((r) => r.status === 'rejected')).toMatchObject({ reason: { status: 409 } })
    expect((await b.get(board.id)).version).toBe(board.version + 1)
  })

  it('moves to another store on setStrategy', async () => {
    const first = make()
    const boards = new Boards(first)
    await boards.create({ title: 'First' })
    expect((await boards.list()).map((x) => x.title)).toEqual(['First'])
    boards.setStrategy(make())
    expect(await boards.list()).toEqual([])
    await boards.create({ title: 'Second' })
    expect((await boards.list()).map((x) => x.title)).toEqual(['Second'])
    boards.setStrategy(first)
    expect((await boards.list()).map((x) => x.title)).toEqual(['First'])
  })
})

describe('boards in a SQLite file', () => {
  it('keeps boards, their versions and the Overview setting across a restart', async () => {
    dir = mkdtempSync(join(tmpdir(), 'observer-boards-'))
    const path = join(dir, 'traces.sqlite')
    const first = SqliteRecordStore.open(path)
    const boards = new Boards(first)
    const board = await boards.create({ title: 'Kept' })
    await boards.change(board.id, { action: 'add', blocks: [{ title: 'p95', source: operation }] })
    await first.close()
    const second = SqliteRecordStore.open(path)
    const again = new Boards(second)
    expect(await again.get(board.id)).toMatchObject({ title: 'Kept', version: 2, blocks: [{ title: 'p95', view: 'stat' }] })
    expect((await again.versions(board.id)).map((b) => b.version)).toEqual([2, 1])
    await again.changeHome({ add: board.id, mode: 'board-collapsed' })
    await second.close()
    const third = SqliteRecordStore.open(path)
    expect(await new Boards(third).home()).toMatchObject({ boards: [{ title: 'Kept' }], mode: 'board-collapsed' })
    await third.close()
  })
})

describe('block sources', () => {
  async function seeded() {
    const storage = new MemoryStorage()
    await storage.insertSpans([
      // the last hour: 10 calls, p95 1000, 2 errors
      ...Array.from({ length: 10 }, (_, i) => span({ durationMs: (i + 1) * 100, status: i < 2 ? 'error' : 'unset', startTimeMs: NOW - 30 * MIN, statusMessage: i < 2 ? 'db timeout' : null })),
      // the hour before: 4 calls, all 50 ms
      ...Array.from({ length: 4 }, () => span({ durationMs: 50, startTimeMs: NOW - 90 * MIN })),
      // a neighbour whose name contains the block's operation must not count
      span({ name: 'GET /api/markets/[slug]', durationMs: 9000, startTimeMs: NOW - 10 * MIN }),
      span({ name: 'POST /api/checkout', service: 'payments', durationMs: 20, startTimeMs: NOW - 5 * MIN, status: 'error', statusMessage: 'card declined' }),
      span({ name: 'GET /old', service: 'legacy', startTimeMs: NOW - 10 * MIN }),
    ])
    return storage
  }
  const ctx = (storage: MemoryStorage, extra = {}) => ({ storage, now: () => NOW, ...extra })

  it('gives one operation’s number for the window and the window before it, without operations that only share the name', async () => {
    const storage = await seeded()
    expect(await fetchSource(operation, ctx(storage))).toEqual({ kind: 'operation', metric: 'p95', unit: 'ms', value: 1000, previous: 50, count: 10 })
    expect(await fetchSource({ ...operation, metric: 'errorRate' }, ctx(storage))).toMatchObject({ unit: 'ratio', value: 0.2, previous: 0 })
    expect(await fetchSource({ ...operation, metric: 'count', window: '15m' }, ctx(storage))).toMatchObject({ unit: 'count', value: null, count: 0 })
  })

  it('lists operations by what is asked, errors of the block’s own operation, and traces by traffic', async () => {
    const storage = await seeded()
    const ops = await fetchSource({ kind: 'operations', window: '1h', sort: 'p95', limit: 2 }, ctx(storage))
    expect(ops.kind === 'operations' && ops.rows.map((r) => r.operation)).toEqual(['GET /api/markets/[slug]', 'GET /api/markets'])
    const errors = await fetchSource({ kind: 'errors', operation: 'POST /api/checkout', window: '1h', limit: 10 }, ctx(storage))
    expect(errors).toMatchObject({ kind: 'errors', rows: [{ operation: 'POST /api/checkout', errors: 1, message: 'card declined' }] })
    // Nothing failing under this name: an empty block, not other operations' errors.
    expect(await fetchSource({ kind: 'errors', operation: 'GET /old', window: '1h', limit: 10 }, ctx(storage))).toEqual({ kind: 'errors', rows: [] })
    const checkTrace = (await storage.queryTraces({ service: 'legacy' }))[0].traceId
    const checkOf = (traceId: string) => (traceId === checkTrace ? 'home page' : undefined)
    const synthetic = await fetchSource({ kind: 'traces', window: '1h', traffic: 'checks', limit: 10 }, ctx(storage, { checkOf }))
    expect(synthetic).toMatchObject({ kind: 'traces', rows: [{ traceId: checkTrace, check: 'home page' }] })
    const real = await fetchSource({ kind: 'traces', window: '1h', traffic: 'real', limit: 50 }, ctx(storage, { checkOf }))
    expect(real.kind === 'traces' && real.rows.some((r) => r.traceId === checkTrace)).toBe(false)
  })

  it('reports checks, silent services and notes', async () => {
    const storage = await seeded()
    await storage.insertSpans([span({ service: 'quiet', startTimeMs: NOW - 30_000 })])
    const checks = () => [
      { name: 'home', method: 'GET', url: '/', everySeconds: 60, expect: {}, failures: 0, history: [{ atMs: NOW - 1000, ok: true, durationMs: 5 }], last: { atMs: NOW - 1000, ok: true, durationMs: 5 } },
      { name: 'login', method: 'GET', url: '/login', everySeconds: 60, expect: {}, failures: 2, history: [{ atMs: NOW - 2000, ok: false, durationMs: 5 }, { atMs: NOW - 1000, ok: false, durationMs: 5 }], last: { atMs: NOW - 1000, ok: false, durationMs: 5 }, running: true as const },
      { name: 'never', method: 'GET', url: '/x', everySeconds: 60, expect: {}, failures: 0, history: [] },
    ]
    expect(await fetchSource({ kind: 'checks', names: ['login', 'never'] }, ctx(storage, { checks }))).toEqual({
      kind: 'checks', rows: [
        { name: 'login', ok: false, failures: 2, running: true, lastAtMs: NOW - 1000, history: [false, false] },
        { name: 'never', ok: null, failures: 0, running: false, lastAtMs: null, history: [] },
      ],
    })
    const services = await fetchSource({ kind: 'services' }, ctx(storage))
    expect(services.kind === 'services' && services.rows.map((s) => [s.name, s.silent])).toEqual([['legacy', true], ['payments', true], ['quiet', false], ['shop', true]])
    expect(await fetchSource({ kind: 'note', text: 'Deploys on Fridays' }, ctx(storage))).toEqual({ kind: 'note', text: 'Deploys on Fridays' })
  })
})

describe('pin to board', () => {
  const version = { version: 'v1', count: 1, p50Ms: 1, p95Ms: 1, errorRate: 0 }
  const cards: EvidenceCard[] = [
    { kind: 'regression', service: 'shop', operation: 'GET /a', from: version, to: { ...version, version: 'v2' }, p95Ratio: 3, errorRateDelta: 0 },
    { kind: 'errors', service: 'shop', operation: 'GET /a', errorRate: 0.3, errors: 3, message: 'boom', traceIds: [] },
    { kind: 'n-plus-one', traceId: 'a'.repeat(32), parent: 'GET /a', operation: 'db.query', count: 12, totalMs: 340.4 },
    { kind: 'hotspot', traceId: 'b'.repeat(32), operation: 'render', selfMs: 900, traceMs: 1000, codeFile: 'app/page.tsx' },
    { kind: 'silent', service: 'shop', lastSpanSecondsAgo: 300 },
    { kind: 'wrong-data', service: 'shop', operation: 'GET /a', versions: [] },
    { kind: 'traces', label: 'Slow checkouts', traces: [] },
  ]

  it('turns every kind of card into a valid live block', () => {
    const blocks = cards.map((card, i) => makeBlock(blockFromCard(pinnableCard.parse(card)), [], `b-${i}`))
    expect(blocks.map((b) => `${b.source.kind}/${b.view}`)).toEqual(['versions/table', 'errors/list', 'note/text', 'note/text', 'services/status', 'versions/table', 'traces/table'])
    expect(blocks[1].source).toEqual({ kind: 'errors', service: 'shop', operation: 'GET /a', window: '24h', limit: 10 })
    expect(blocks[2].source).toMatchObject({ kind: 'note', text: expect.stringContaining(`/traces/${'a'.repeat(32)}`) })
  })

  it('cuts a long title to fit, and refuses names longer than a block may hold', () => {
    const long = 'GET /api/' + 'x'.repeat(191)
    const block = makeBlock(blockFromCard(pinnableCard.parse({ kind: 'errors', service: 'shop', operation: long })), [], 'b-1')
    expect(block.title).toHaveLength(200)
    expect(block.title.endsWith('…')).toBe(true)
    expect(pinnableCard.safeParse({ kind: 'errors', service: 'shop', operation: 'x'.repeat(201) }).success).toBe(false)
  })
})

describe('goal blocks', () => {
  async function withGoals() {
    const { SemanticStore } = await import('../src/collector/semantic.js')
    const semantic = new SemanticStore(':memory:')
    const now = Date.now()
    const step = (session: string, i: number, at: number, route: string, action?: string) => semantic.append(JSON.stringify({
      schema: 'next-observer/semantic-checkpoint@1', app: 'site', sessionId: session, id: `${session}-${i}`, previousId: i > 1 ? `${session}-${i - 1}` : null,
      sequence: i, timestamp: at, reason: i === 1 ? 'initial' : action ? 'action' : 'navigation', state: { route, components: [] }, ...(action ? { action: { type: action } } : {}),
    }))
    // This hour: 2 visits, 1 converts. The hour before: 1 visit, converts.
    await step('a', 1, now - 10 * MIN, '/'); await step('a', 2, now - 9 * MIN, '/', 'buy')
    await step('b', 1, now - 5 * MIN, '/')
    await step('c', 1, now - 90 * MIN, '/'); await step('c', 2, now - 89 * MIN, '/', 'buy')
    const g = await semantic.goals.create({ app: 'site', kind: 'event', name: 'Bought', conditions: [{ on: 'event', op: 'equals', value: 'buy' }] })
    return { semantic, goalId: g.id, ctx: { storage: new MemoryStorage(), now: () => now, goals: semantic.goals } }
  }

  it('shows a goal number with its change against the window before, and the Conversions table', async () => {
    const { semantic, goalId, ctx } = await withGoals()
    expect(await fetchSource({ kind: 'goal', goalId, window: '1h', metric: 'conversion' }, ctx)).toEqual({ kind: 'goal', goalId, name: 'Bought', metric: 'conversion', unit: 'ratio', value: 0.5, previous: 1, visits: 2, previousVisits: 1 })
    expect(await fetchSource({ kind: 'goal', goalId, window: '1h', metric: 'reaches' }, ctx)).toMatchObject({ unit: 'count', value: 1, previous: null })
    expect(await fetchSource({ kind: 'goals', app: 'site', window: '1h' }, ctx)).toEqual({ kind: 'goals', rows: [{ goalId, name: 'Bought', conversion: 0.5, previous: 1, previousSessions: 1, convertedSessions: 1, sessions: 2, reaches: 1 }] })
    expect(makeBlock({ title: 'Bought', source: { kind: 'goal', goalId, window: '24h' } }, [], 'b-1')).toMatchObject({ view: 'stat', source: { metric: 'conversion' } })
    semantic.close()
  })

  it('says goals need Semantic when the observer runs without it', async () => {
    await expect(fetchSource({ kind: 'goals', app: 'site', window: '1h' }, { storage: new MemoryStorage(), now: Date.now })).rejects.toThrow('--semantic-db')
  })
})

describe('funnel blocks', () => {
  it('show visits per step, and refuse a goal that is not a funnel', async () => {
    const { SemanticStore } = await import('../src/collector/semantic.js')
    const semantic = new SemanticStore(':memory:')
    const now = Date.now()
    const step = (session: string, i: number, at: number, route: string, action?: string) => semantic.append(JSON.stringify({
      schema: 'next-observer/semantic-checkpoint@1', app: 'site', sessionId: session, id: `${session}-${i}`, previousId: i > 1 ? `${session}-${i - 1}` : null,
      sequence: i, timestamp: at, reason: i === 1 ? 'initial' : action ? 'action' : 'navigation', state: { route, components: [] }, ...(action ? { action: { type: action } } : {}),
    }))
    await step('a', 1, now - 10 * MIN, '/p'); await step('a', 2, now - 9 * MIN, '/p', 'buy')
    await step('b', 1, now - 5 * MIN, '/p')
    const funnel = await semantic.goals.create({ app: 'site', kind: 'steps', name: 'Buy', steps: [{ name: 'Product', conditions: [{ on: 'route', op: 'equals', value: '/p' }] }, { name: 'Bought', conditions: [{ on: 'event', op: 'equals', value: 'buy' }] }] })
    const single = await semantic.goals.create({ app: 'site', kind: 'event', name: 'Bought', conditions: [{ on: 'event', op: 'equals', value: 'buy' }] })
    const ctx = { storage: new MemoryStorage(), now: () => now, goals: semantic.goals }
    expect(await fetchSource({ kind: 'funnel', goalId: funnel.id, window: '1h' }, ctx)).toEqual({
      kind: 'funnel', goalId: funnel.id, name: 'Buy', visits: 2, steps: [
        { name: 'Product', sessions: 2, conversion: 1, dropped: 0, medianMs: 0 },
        { name: 'Bought', sessions: 1, conversion: 0.5, dropped: 1, medianMs: 60_000 },
      ],
    })
    await expect(fetchSource({ kind: 'funnel', goalId: single.id, window: '1h' }, ctx)).rejects.toThrow('is not a funnel')
    expect(makeBlock({ title: 'Buy', source: { kind: 'funnel', goalId: funnel.id, window: '7d' } }, [], 'b-1')).toMatchObject({ view: 'funnel', layout: { w: 6, h: 5 } })
    semantic.close()
  })
})

describe('charts over time', () => {
  it('draws one operation per bucket — a line per version when asked — with gaps where there were no calls', async () => {
    const storage = new MemoryStorage()
    const now = Math.ceil(NOW / 60_000) * 60_000
    await storage.insertSpans([
      span({ startTimeMs: now - 50 * MIN, durationMs: 100, serviceVersion: 'v1' }),
      span({ startTimeMs: now - 50 * MIN + 1000, durationMs: 300, serviceVersion: 'v1', status: 'error' }),
      span({ startTimeMs: now - 10 * MIN, durationMs: 900, serviceVersion: 'v2' }),
      span({ name: 'GET /api/markets/[slug]', startTimeMs: now - 10 * MIN, durationMs: 9999 }),
    ])
    // "Now" mid-minute: the last bucket is the one we are in, and the chart ends where it ends.
    const ctx = { storage, now: () => now - 25_000 }
    const p95 = await fetchSource({ kind: 'series', operation: 'GET /api/markets', window: '1h', metric: 'p95' }, ctx)
    expect(p95).toEqual({ kind: 'series', unit: 'ms', fromMs: now - HOUR_MS, toMs: now, bucketMs: 60_000, lines: [{ name: 'p95', points: [{ t: now - 50 * MIN, v: 300 }, { t: now - 10 * MIN, v: 900 }] }] })
    const byVersion = await fetchSource({ kind: 'series', operation: 'GET /api/markets', window: '1h', metric: 'errorRate', byVersion: true }, ctx)
    expect(byVersion).toMatchObject({ unit: 'ratio', toMs: now })
    expect(byVersion.kind === 'series' && byVersion.lines).toEqual([
      { name: 'v1', points: [{ t: now - 50 * MIN, v: 0.5 }] },
      { name: 'v2', points: [{ t: now - 10 * MIN, v: 0 }] },
    ])
    expect(makeBlock({ title: 'p95', source: { kind: 'series', operation: 'GET /api/markets', window: '24h' } }, [], 'b-1')).toMatchObject({ view: 'line', layout: { w: 6, h: 4 }, source: { metric: 'p95' } })
    expect(() => makeBlock({ title: 'p95', source: { kind: 'series', operation: 'x', window: '24h' }, view: 'stat' }, [], 'b-1')).toThrow('shown as line or bar')
  })

  it('draws a goal over time, without a point for a bucket that had no visits', async () => {
    const { SemanticStore } = await import('../src/collector/semantic.js')
    const semantic = new SemanticStore(':memory:')
    const now = Math.ceil(Date.now() / 60_000) * 60_000
    const step = (session: string, i: number, at: number, action?: string) => semantic.append(JSON.stringify({
      schema: 'next-observer/semantic-checkpoint@1', app: 'site', sessionId: session, id: `${session}-${i}`, previousId: i > 1 ? `${session}-${i - 1}` : null,
      sequence: i, timestamp: at, reason: i === 1 ? 'initial' : 'action', state: { route: '/', components: [] }, ...(action ? { action: { type: action } } : {}),
    }))
    await step('a', 1, now - 50 * MIN); await step('a', 2, now - 50 * MIN + 5000, 'buy')
    await step('b', 1, now - 50 * MIN + 10_000)
    await step('c', 1, now - 5 * MIN)
    const g = await semantic.goals.create({ app: 'site', kind: 'event', name: 'Bought', conditions: [{ on: 'event', op: 'equals', value: 'buy' }] })
    const trend = await fetchSource({ kind: 'trend', goalId: g.id, window: '1h', metric: 'conversion' }, { storage: new MemoryStorage(), now: () => now, goals: semantic.goals })
    expect(trend).toEqual({ kind: 'trend', unit: 'ratio', fromMs: now - HOUR_MS, toMs: now, bucketMs: 60_000, lines: [{ name: 'Bought', points: [{ t: now - 50 * MIN, v: 0.5 }, { t: now - 5 * MIN, v: 0 }] }] })
    semantic.close()
  })
})
