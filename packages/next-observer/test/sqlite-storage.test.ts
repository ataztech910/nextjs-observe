import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it } from 'vitest'
import { SqliteStorage } from '../src/collector/sqlite-storage.js'
import type { NormalizedSpan } from '../src/collector/types.js'

const DAY = 86_400_000
const NOW = 1_800_000_000_000
let seq = 0
function span(overrides: Partial<NormalizedSpan> & { traceId: string }): NormalizedSpan {
  seq++
  return {
    spanId: seq.toString(16).padStart(16, '0'), parentSpanId: null, name: 'op', kind: 'internal', service: 'shop',
    serviceVersion: 'v1', scope: null, startTimeMs: NOW, durationMs: 10, status: 'unset', statusMessage: null,
    attributes: {}, resource: {}, events: [], ...overrides,
  }
}
const T = (n: number) => n.toString(16).padStart(32, '0')
const server = (traceId: string, startTimeMs: number) =>
  span({ traceId, name: 'GET /a', kind: 'server', startTimeMs, resource: { 'service.instance.id': 'p1' } })

let dir: string | undefined
let open: SqliteStorage[] = []
function file(): string {
  dir ??= mkdtempSync(join(tmpdir(), 'observer-traces-'))
  return join(dir, 'traces.sqlite')
}
function store(path = ':memory:', options: ConstructorParameters<typeof SqliteStorage>[1] = {}) {
  const storage = new SqliteStorage(path, options)
  open.push(storage)
  return storage
}
afterEach(() => {
  for (const storage of open) try { storage.close() } catch { /* closed by the test */ }
  open = []
  if (dir) rmSync(dir, { recursive: true, force: true })
  dir = undefined
})

describe('SqliteStorage', () => {
  it('keeps traces, services and cold-start marks across a restart', async () => {
    const path = file()
    const first = store(path)
    const root = server(T(1), NOW)
    await first.insertSpans([root, span({ traceId: T(1), parentSpanId: root.spanId, name: 'db.query', startTimeMs: NOW + 1 })])
    const before = { traces: await first.queryTraces(), stats: await first.getOperationStats(), services: await first.getServices() }
    first.close()

    const again = store(path)
    expect(await again.count()).toBe(2)
    expect({ traces: await again.queryTraces(), stats: await again.getOperationStats(), services: await again.getServices() }).toEqual(before)
    expect(again.isColdStart(root)).toBe(true)
    // The app did not restart with the observer: its next request to the route is warm.
    const next = server(T(2), NOW + 1000)
    await again.insertSpans([next])
    expect(again.isColdStart(next)).toBe(false)
  })

  it('gives back the span exactly as it was stored: events, links, OTLP source and nested attributes', async () => {
    const storage = store()
    const full = span({
      traceId: T(1), attributes: { 'http.route': '/a', nested: { list: [1, 'two', true, null] } }, resource: { 'service.name': 'shop' },
      events: [{ name: 'exception', timeMs: NOW + 1, attributes: { 'exception.message': 'boom' } }], statusMessage: 'boom', status: 'error',
      startTimeUnixNano: '1800000000000000000', endTimeUnixNano: '1800000000010000000',
      links: [{ traceId: T(9), spanId: 'f'.repeat(16), traceState: '', flags: 1, attributes: {}, droppedAttributesCount: 0 }],
      otlp: { schemaVersion: 1, resource: {}, resourceSchemaUrl: '', scope: { name: 'next.js' }, scopeSchemaUrl: '', span: { traceId: T(1), spanId: 'a'.repeat(16), name: 'op', startTimeUnixNano: '1', endTimeUnixNano: '2' } },
    })
    await storage.insertSpans([full])
    expect(await storage.getTrace(T(1))).toEqual([full])
    expect(await storage.querySpans({ status: 'error' })).toEqual([full])
  })

  it('deletes traces that ended before the retention window, and says history is incomplete from then on', async () => {
    const path = file()
    let now = NOW
    const storage = store(path, { retentionDays: 14, now: () => now })
    const old = server(T(1), NOW - 15 * DAY)
    // Started before the window, ended inside it: the trace stays whole.
    const straddling = span({ traceId: T(2), startTimeMs: NOW - 14 * DAY - 5, durationMs: 10 })
    const straddlingChild = span({ traceId: T(2), startTimeMs: NOW - 14 * DAY + 1, durationMs: 1 })
    await storage.insertSpans([old, straddling, straddlingChild, span({ traceId: T(3) })])
    expect(storage.prune()).toBe(1)
    expect(await storage.getTrace(T(1))).toEqual([])
    expect(await storage.getTrace(T(2))).toHaveLength(2)
    expect((await storage.queryTraces()).map((t) => t.traceId)).toEqual([T(3), T(2)])
    expect(storage.isHistoryComplete()).toBe(false)
    // A route's first request aged out; the next one is still not a cold start.
    const later = server(T(4), NOW)
    await storage.insertSpans([later])
    expect(storage.isColdStart(later)).toBe(false)

    // Retention also runs on its own as spans arrive, at most once a minute.
    now += 15 * DAY
    await storage.insertSpans([span({ traceId: T(5), startTimeMs: now })])
    expect((await storage.queryTraces()).map((t) => t.traceId)).toEqual([T(5)])
    storage.close()
    expect(store(path, { now: () => now }).isHistoryComplete()).toBe(false)
  })

  it('accepts each span once — the first value wins — and reports only the new ones', async () => {
    const storage = store()
    const a = span({ traceId: T(1) })
    const b = span({ traceId: T(2) })
    const results = await Promise.all([storage.insertSpansOnce([a, { ...a, durationMs: 900 }]), storage.insertSpansOnce([{ ...a }, b])])
    expect(results.flat()).toEqual([a, b])
    expect(await storage.count()).toBe(2)
    expect((await storage.getTrace(T(1)))[0].durationMs).toBe(10)
    expect(storage.isHistoryComplete()).toBe(true)
  })

  it('applies keep before the limit, matches an exact operation, and ignores case beyond ASCII', async () => {
    const storage = store()
    await storage.insertSpans([
      span({ traceId: T(1), name: 'GET /api/products', startTimeMs: NOW + 1 }),
      span({ traceId: T(2), name: 'GET /api/products/[id]', startTimeMs: NOW + 2 }),
      span({ traceId: T(3), name: 'ÜBERSICHT laden', startTimeMs: NOW + 3 }),
    ])
    const ids = async (filter: Parameters<SqliteStorage['queryTraces']>[0]) => (await storage.queryTraces(filter)).map((t) => t.traceId)
    expect(await ids({ keep: (id) => id !== T(3), limit: 1 })).toEqual([T(2)])
    expect(await ids({ operation: 'GET /api/products', exactOperation: true })).toEqual([T(1)])
    expect(await ids({ operation: 'GET /api/products' })).toEqual([T(2), T(1)])
    expect(await ids({ operation: 'übersicht' })).toEqual([T(3)])
    expect(await ids({ limit: 0 })).toEqual([])
  })

  it('refuses a retention that is not a positive number of days, and a database of another schema', () => {
    expect(() => new SqliteStorage(':memory:', { retentionDays: 0 })).toThrow('positive number of days')
    const path = file()
    const db = new DatabaseSync(path)
    db.exec(`CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL); INSERT INTO meta VALUES ('schema', '2')`)
    db.close()
    expect(() => new SqliteStorage(path)).toThrow('schema 2')
  })
})
