import { context, SpanKind, SpanStatusCode, trace } from '@opentelemetry/api'
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http'
import { resourceFromAttributes } from '@opentelemetry/resources'
import { JsonTraceSerializer, ProtobufTraceSerializer } from '@opentelemetry/otlp-transformer'
import { BasicTracerProvider, InMemorySpanExporter, SimpleSpanProcessor } from '@opentelemetry/sdk-trace-base'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { gzipSync } from 'node:zlib'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { startCollector, type Collector } from '../src/collector/index.js'

let collector: Collector

beforeAll(async () => {
  collector = await startCollector({ port: 0 })
  // The real OTLP/HTTP JSON exporter, as used by apps — not a hand-written payload.
  const provider = new BasicTracerProvider({
    resource: resourceFromAttributes({ 'service.name': 'shop', 'service.version': 'v2' }),
    spanProcessors: [new SimpleSpanProcessor(new OTLPTraceExporter({ url: `${collector.url}/v1/traces` }))],
  })
  const tracer = provider.getTracer('test')
  const root = tracer.startSpan('POST /api/checkout', { kind: SpanKind.SERVER })
  const child = tracer.startSpan('chargePayment', {}, trace.setSpan(context.active(), root))
  child.setStatus({ code: SpanStatusCode.ERROR, message: 'declined' })
  child.end()
  root.end()
  await provider.forceFlush()
})

afterAll(() => collector.close())

const get = async (path: string) => {
  const res = await fetch(`${collector.url}${path}`)
  return { status: res.status, body: await res.json() }
}
const post = (body: string, headers: Record<string, string> = { 'content-type': 'application/json' }, url = collector.url) =>
  fetch(`${url}/v1/traces`, { method: 'POST', headers, body })

describe('collector: ingest from the real OTLP exporter + query API', () => {
  it('reports health with the span count', async () => {
    expect(await get('/health')).toEqual({ status: 200, body: { status: 'ok', spans: 2 } })
  })

  it('has no checks unless a runner is given', async () => {
    const rule = { failuresInRow: 2, shareWindow: 10, shareFailures: 3 }
    const before = Date.now()
    const { status, body } = await get('/api/checks')
    expect({ status, body }).toEqual({ status: 200, body: { checks: [], nowMs: expect.any(Number), rule, investigates: false } })
    expect(body.nowMs).toBeGreaterThanOrEqual(before)
    expect(body.nowMs).toBeLessThanOrEqual(Date.now())

    const check = { name: 'home', method: 'GET', url: 'http://app/', everySeconds: 60, expect: {}, failures: 0, history: [] }
    const own = { failuresInRow: 3, shareWindow: 5, shareFailures: 2 }
    const chat = { mode: 'mock' as const, handle: async () => {} }
    // Investigations need both someone to raise the anomaly and someone to answer it.
    for (const [options, expected] of [
      [{ checks: { list: () => [check] } }, { rule, investigates: false }],
      [{ checks: { list: () => [check], anomalies: () => [], rule: own } }, { rule: own, investigates: false }],
      [{ chat, checks: { list: () => [check] } }, { rule, investigates: false }],
      [{ chat, checks: { list: () => [check], anomalies: () => [], rule: own } }, { rule: own, investigates: true }],
    ] as const) {
      const withChecks = await startCollector({ port: 0, uiDir: false, ...options })
      try {
        expect(await (await fetch(`${withChecks.url}/api/checks`)).json()).toEqual({ checks: [check], nowMs: expect.any(Number), ...expected })
      } finally {
        await withChecks.close()
      }
    }
  })

  it('keeps the spans of its own check requests away from the detector, but stores them', async () => {
    const observed: string[][] = []
    const mine = 'c'.repeat(32)
    const real = 'd'.repeat(32)
    const own = await startCollector({
      port: 0,
      uiDir: false,
      detector: { observe: (spans) => void observed.push(spans.map((s) => s.traceId)), check: () => [] },
      checks: { list: () => [], isCheckTrace: (traceId) => traceId === mine },
    })
    try {
      const span = (traceId: string) => ({ traceId, spanId: 'e'.repeat(16), name: 'GET /', kind: 2, startTimeUnixNano: '1000000000', endTimeUnixNano: '1020000000' })
      const res = await post(JSON.stringify({ resourceSpans: [{ resource: { attributes: [{ key: 'service.name', value: { stringValue: 'shop' } }] }, scopeSpans: [{ spans: [span(mine), span(real)] }] }] }), undefined, own.url)
      expect(res.status).toBe(200)
      expect(observed).toEqual([[real]])
      expect(((await (await fetch(`${own.url}/api/traces/${mine}`)).json()) as { spans: unknown[] }).spans).toHaveLength(1)
    } finally {
      await own.close()
    }
  })

  it('tells the traces of its checks from real traffic: names the check, filters by traffic before the limit', async () => {
    const mine = 'c'.repeat(32)
    const real = 'd'.repeat(32)
    const own = await startCollector({
      port: 0,
      uiDir: false,
      checks: { list: () => [], isCheckTrace: (traceId) => traceId === mine, checkOf: (traceId) => (traceId === mine ? 'site tour' : undefined) },
    })
    try {
      // The check's trace is the newer one: with limit=1 an unfiltered list would hold only it.
      const span = (traceId: string, startMs: number) => ({ traceId, spanId: 'e'.repeat(16), name: 'GET /', kind: 2, startTimeUnixNano: `${startMs}000000`, endTimeUnixNano: `${startMs + 20}000000` })
      await post(JSON.stringify({ resourceSpans: [{ resource: { attributes: [{ key: 'service.name', value: { stringValue: 'shop' } }] }, scopeSpans: [{ spans: [span(real, 1000), span(mine, 2000)] }] }] }), undefined, own.url)
      const list = async (query: string) => {
        const res = await fetch(`${own.url}/api/traces${query}`)
        return { status: res.status, body: (await res.json()) as { traceId: string; check?: string }[] }
      }
      expect((await list('')).body.map((t) => [t.traceId, t.check])).toEqual([[mine, 'site tour'], [real, undefined]])
      expect((await list('?traffic=real&limit=1')).body.map((t) => t.traceId)).toEqual([real])
      expect((await list('?traffic=checks')).body.map((t) => t.traceId)).toEqual([mine])
      expect((await list('?traffic=bots')).status).toBe(400)
      expect(((await (await fetch(`${own.url}/api/traces/${mine}`)).json()) as { check?: string }).check).toBe('site tour')
      expect(((await (await fetch(`${own.url}/api/traces/${real}`)).json()) as { check?: string }).check).toBeUndefined()
    } finally {
      await own.close()
    }
  })

  it('lists services with versions', async () => {
    const { body } = await get('/api/services')
    expect(body).toEqual([{ name: 'shop', versions: ['v2'], spanCount: 2, lastSeenMs: expect.any(Number), versionLastSeenMs: { v2: expect.any(Number) } }])
  })

  it('searches traces and returns one with all its spans', async () => {
    const { body: traces } = await get('/api/traces?hasError=true&operation=charge')
    expect(traces).toHaveLength(1)
    expect(traces[0]).toMatchObject({ rootName: 'POST /api/checkout', spanCount: 2, errorCount: 1 })

    const { status, body } = await get(`/api/traces/${traces[0].traceId}`)
    expect(status).toBe(200)
    expect(body.spans.map((s: { name: string }) => s.name)).toEqual(['POST /api/checkout', 'chargePayment'])
    expect(body.spans[1]).toMatchObject({ status: 'error', statusMessage: 'declined', parentSpanId: body.spans[0].spanId })
  })

  it('returns operation stats', async () => {
    const { body } = await get('/api/operations?operation=chargePayment')
    expect(body).toEqual([expect.objectContaining({ service: 'shop', operation: 'chargePayment', count: 1, errorCount: 1, errorRate: 1 })])
  })
})

describe('collector: errors', () => {
  it('415 for an unsupported content type or encoding, with a hint', async () => {
    const xml = await post('x', { 'content-type': 'text/xml' })
    expect(xml.status).toBe(415)
    expect((await xml.json()).error).toContain('application/x-protobuf')
    expect((await post('{}', { 'content-type': 'application/json', 'content-encoding': 'br' })).status).toBe(415)
  })

  it('400 for invalid JSON and bad query params, 404 for unknown trace and route', async () => {
    expect((await post('{nope')).status).toBe(400)
    expect((await get('/api/traces?minDurationMs=abc')).status).toBe(400)
    expect((await get('/api/traces?hasError=yes')).status).toBe(400)
    expect((await get(`/api/traces/${'0'.repeat(32)}`)).status).toBe(404)
    expect((await get('/nope')).status).toBe(404)
  })

  it('413 above maxBodyBytes and the response still arrives', async () => {
    const small = await startCollector({ port: 0, maxBodyBytes: 100 })
    try {
      const res = await post(JSON.stringify({ resourceSpans: [], pad: 'x'.repeat(1000) }), undefined, small.url)
      expect(res.status).toBe(413)
    } finally {
      await small.close()
    }
  })

  it('401 without the right x-api-key when apiKey is set', async () => {
    const secured = await startCollector({ port: 0, apiKey: 'obs_live_1' })
    try {
      const body = JSON.stringify({ resourceSpans: [] })
      expect((await post(body, undefined, secured.url)).status).toBe(401)
      expect((await post(body, { 'content-type': 'application/json', 'x-api-key': 'wrong' }, secured.url)).status).toBe(401)
      expect((await post(body, { 'content-type': 'application/json', 'x-api-key': 'obs_live_1' }, secured.url)).status).toBe(200)
    } finally {
      await secured.close()
    }
  })

  it('answers CORS preflight', async () => {
    const res = await fetch(`${collector.url}/v1/traces`, { method: 'OPTIONS' })
    expect(res.status).toBe(204)
    expect(res.headers.get('access-control-allow-origin')).toBe('*')
  })
})

describe('OTLP protobuf and gzip ingest', () => {
  const ingest = (body: Uint8Array, headers: Record<string, string>) =>
    fetch(`${collector.url}/v1/traces`, { method: 'POST', headers, body: Buffer.from(body) })

  function payload(name: string) {
    const exporter = new InMemorySpanExporter()
    const provider = new BasicTracerProvider({ resource: resourceFromAttributes({ 'service.name': 'proto-shop' }), spanProcessors: [new SimpleSpanProcessor(exporter)] })
    provider.getTracer('t').startSpan(name, { kind: SpanKind.SERVER }).end()
    const spans = exporter.getFinishedSpans()
    return { spans, protobuf: ProtobufTraceSerializer.serializeRequest(spans)!, json: JsonTraceSerializer.serializeRequest(spans)! }
  }
  const stored = async (traceId: string) => ((await (await fetch(`${collector.url}/api/traces/${traceId}`)).json()) as { spans: { name: string; service: string }[] }).spans

  it('stores protobuf spans and answers in protobuf (empty ExportTraceServiceResponse)', async () => {
    const { spans, protobuf } = payload('GET /proto')
    const res = await ingest(protobuf, { 'content-type': 'application/x-protobuf' })
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('application/x-protobuf')
    expect((await res.arrayBuffer()).byteLength).toBe(0)
    expect(await stored(spans[0].spanContext().traceId)).toEqual([expect.objectContaining({ name: 'GET /proto', service: 'proto-shop' })])
  })

  it('accepts gzip for protobuf and JSON', async () => {
    const a = payload('GET /gzip-proto')
    expect((await ingest(gzipSync(a.protobuf), { 'content-type': 'application/x-protobuf', 'content-encoding': 'gzip' })).status).toBe(200)
    const b = payload('GET /gzip-json')
    expect((await ingest(gzipSync(b.json), { 'content-type': 'application/json', 'content-encoding': 'gzip' })).status).toBe(200)
    expect((await stored(a.spans[0].spanContext().traceId))[0].name).toBe('GET /gzip-proto')
    expect((await stored(b.spans[0].spanContext().traceId))[0].name).toBe('GET /gzip-json')
  })

  it('400 for broken protobuf or gzip; 413 when gzip expands past the limit', async () => {
    const { protobuf } = payload('GET /broken')
    expect((await ingest(protobuf.subarray(0, protobuf.length - 5), { 'content-type': 'application/x-protobuf' })).status).toBe(400)
    expect((await ingest(new Uint8Array([1, 2, 3]), { 'content-type': 'application/json', 'content-encoding': 'gzip' })).status).toBe(400)

    const small = await startCollector({ port: 0, maxBodyBytes: 1024, uiDir: false })
    try {
      const bomb = gzipSync(Buffer.alloc(64 * 1024, 32)) // 64 KB of spaces, a few hundred bytes compressed
      const res = await fetch(`${small.url}/v1/traces`, { method: 'POST', headers: { 'content-type': 'application/json', 'content-encoding': 'gzip' }, body: bomb })
      expect(bomb.length).toBeLessThan(1024)
      expect(res.status).toBe(413)
    } finally {
      await small.close()
    }
  })
})

it('filters telemetry uploads and their children, then pages distinct traces with tied times', async () => {
  const { MemoryStorage } = await import('../src/collector/memory-storage.js')
  const { SqliteStorage } = await import('../src/collector/sqlite-storage.js')
  for (const storage of [new MemoryStorage(), new SqliteStorage(':memory:')]) {
    const server = await startCollector({ port: 0, uiDir: false, storage })
    try {
      const traceIds = ['a', 'b', 'c'].map(value => value.repeat(32))
      const span = (traceId: string, spanId: string, name: string, parentSpanId?: string) => ({
        traceId, spanId, name, ...(parentSpanId ? { parentSpanId } : {}), kind: parentSpanId ? 1 : 2,
        startTimeUnixNano: '1000000000', endTimeUnixNano: '1020000000',
      })
      const transport = 'd'.repeat(16)
      const spans = [span(traceIds[0], 'e'.repeat(16), 'load route module', transport),
        span(traceIds[0], transport, 'POST /api/next-observe/[...path]'),
        ...traceIds.map(id => span(id, 'f'.repeat(16), 'GET /markets'))]
      expect((await post(JSON.stringify({ resourceSpans: [{ scopeSpans: [{ spans }] }] }), undefined, server.url)).ok).toBe(true)
      expect(await storage.count()).toBe(3)
      const page = async (path: string) => (await fetch(server.url + path)).json()
      const first = await page('/api/traces/page?limit=2')
      expect(first.traces.map((item: { traceId: string }) => item.traceId)).toEqual([traceIds[2], traceIds[1]])
      const second = await page('/api/traces/page?limit=2&cursor=' + encodeURIComponent(first.nextCursor))
      expect(second.traces.map((item: { traceId: string }) => item.traceId)).toEqual([traceIds[0]])
      expect(second.nextCursor).toBeNull()
      expect(await page('/api/traces?limit=2')).toEqual(first.traces)
    } finally {
      await server.close()
      if (storage instanceof SqliteStorage) storage.close()
    }
  }
})

describe('collector: without listening (serverless)', () => {
  it('answers ingest, queries and errors through handle, and starts no timer', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'setTimeout'] })
    let serverless: Collector
    try {
      serverless = await startCollector({ listen: false, uiDir: false, detector: { observe: () => {}, check: () => [] } })
      expect(vi.getTimerCount()).toBe(0)
    } finally {
      vi.useRealTimers()
    }
    expect({ url: serverless.url, port: serverless.port }).toEqual({ url: '', port: 0 })
    // The platform's server, not the collector's: the function gets each request from it.
    const platform = createServer(serverless.handle)
    await new Promise<void>((resolve) => platform.listen(0, '127.0.0.1', resolve))
    const url = `http://127.0.0.1:${(platform.address() as AddressInfo).port}`
    try {
      const now = Date.now()
      const span = { traceId: 'a'.repeat(32), spanId: 'b'.repeat(16), name: 'GET /serverless', kind: 2,
        startTimeUnixNano: `${now}000000`, endTimeUnixNano: `${now + 5}000000` }
      const body = { resourceSpans: [{ resource: { attributes: [{ key: 'service.name', value: { stringValue: 'edge' } }] }, scopeSpans: [{ spans: [span] }] }] }
      expect((await post(JSON.stringify(body), undefined, url)).status).toBe(200)
      expect(await (await fetch(`${url}/api/traces?operation=serverless`)).json()).toMatchObject([{ rootName: 'GET /serverless', spanCount: 1 }])
      const [bad, listening] = await Promise.all([post('x', { 'content-type': 'text/xml' }, url), post('x', { 'content-type': 'text/xml' })])
      expect({ status: bad.status, body: await bad.json() }).toEqual({ status: listening.status, body: await listening.json() })
    } finally {
      platform.close()
      await serverless.close()
    }
  })

  it('runs the timers\' round on background(): the anomaly the detector raises reaches the event stream', async () => {
    const raised = [{ id: 'raised-in-background', type: 'error_rate' }]
    const serverless = await startCollector({ listen: false, uiDir: false, detector: { observe: () => {}, check: () => raised.splice(0) as never } })
    const platform = createServer(serverless.handle)
    await new Promise<void>((resolve) => platform.listen(0, '127.0.0.1', resolve))
    try {
      const stream = (await fetch(`http://127.0.0.1:${(platform.address() as AddressInfo).port}/api/chat/events`)).body!.getReader()
      await serverless.background()
      let text = ''
      const deadline = Date.now() + 2000
      while (!text.includes('raised-in-background') && Date.now() < deadline) {
        const chunk = await Promise.race([stream.read(), new Promise<null>((resolve) => setTimeout(() => resolve(null), 200))])
        if (chunk?.value) text += new TextDecoder().decode(chunk.value)
      }
      await stream.cancel()
      expect(text).toContain('"type":"anomaly"')
      expect(text).toContain('raised-in-background')
    } finally {
      platform.close()
      await serverless.close()
    }
  })
})
