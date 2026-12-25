import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MAX_BODY_BYTES, POST } from '../src/proxy.js'

const ENV = ['OBSERVE_ENDPOINT', 'OBSERVE_API_KEY', 'OTEL_EXPORTER_OTLP_PROTOCOL', 'OTEL_EXPORTER_OTLP_ENDPOINT', 'OTEL_EXPORTER_OTLP_TRACES_ENDPOINT', 'OTEL_EXPORTER_OTLP_HEADERS', 'OTEL_EXPORTER_OTLP_TRACES_HEADERS']
const sent: { url: string; init: RequestInit }[] = []

beforeEach(() => {
  sent.length = 0
  for (const key of ENV) vi.stubEnv(key, undefined as unknown as string)
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    sent.push({ url, init })
    return new Response('{"partialSuccess":{}}', { status: 200, headers: { 'content-type': 'application/json' } })
  }))
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

const call = (path: string[], body = '{"resourceSpans":[]}', headers: Record<string, string> = { 'content-type': 'application/json' }) =>
  POST(new Request('http://app.local/api/next-observe/' + path.join('/'), { method: 'POST', headers, body }), { params: Promise.resolve({ path }) })

describe('next-observe/proxy', () => {
  it('forwards browser spans to the configured backend with the server-side headers', async () => {
    vi.stubEnv('OTEL_EXPORTER_OTLP_TRACES_ENDPOINT', 'https://api.vendor.io/otlp/traces')
    vi.stubEnv('OTEL_EXPORTER_OTLP_HEADERS', 'Authorization=Bearer%20secret')
    const res = await call(['v1', 'traces'])
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ partialSuccess: {} })
    expect(sent[0].url).toBe('https://api.vendor.io/otlp/traces')
    expect(sent[0].init.headers).toEqual({ Authorization: 'Bearer secret', 'content-type': 'application/json' })
    expect(new TextDecoder().decode(sent[0].init.body as ArrayBuffer)).toBe('{"resourceSpans":[]}')
  })

  it('reads the destination at request time, not at build time', async () => {
    vi.stubEnv('OBSERVE_ENDPOINT', 'http://one:4318')
    await call(['v1', 'traces'])
    vi.stubEnv('OBSERVE_ENDPOINT', 'http://two:4318')
    await call(['v1', 'traces'])
    expect(sent.map((s) => s.url)).toEqual(['http://one:4318/v1/traces', 'http://two:4318/v1/traces'])
  })

  it('passes the upstream status through (e.g. a 401 from the backend)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"error":"bad key"}', { status: 401 })))
    expect((await call(['v1', 'traces'])).status).toBe(401)
  })

  it('forwards only traces', async () => {
    expect((await call(['v1', 'metrics'])).status).toBe(404)
    expect((await call([])).status).toBe(404)
    expect(sent).toHaveLength(0)
  })

  it('rejects oversized bodies, by header and by actual size', async () => {
    expect((await call(['v1', 'traces'], '{}', { 'content-type': 'application/json', 'content-length': String(MAX_BODY_BYTES + 1) })).status).toBe(413)
    expect((await call(['v1', 'traces'], 'x'.repeat(MAX_BODY_BYTES + 1))).status).toBe(413)
    expect(sent).toHaveLength(0)
  })

  it('answers 502 when the backend is unreachable', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('fetch failed') }))
    const res = await call(['v1', 'traces'])
    expect(res.status).toBe(502)
    expect(await res.json()).toEqual({ error: 'trace backend unreachable' })
  })
})

describe('next-observe/proxy: several destinations', () => {
  beforeEach(() => {
    vi.stubEnv('OBSERVE_ENDPOINT', 'http://observer:4318')
    vi.stubEnv('OBSERVE_API_KEY', 'observer-key')
    vi.stubEnv('OTEL_EXPORTER_OTLP_TRACES_ENDPOINT', 'https://api.vendor.io/otlp/traces')
    vi.stubEnv('OTEL_EXPORTER_OTLP_HEADERS', 'Authorization=Bearer%20vendor')
  })

  it('sends the spans to each destination with its own headers', async () => {
    expect((await call(['v1', 'traces'])).status).toBe(200)
    expect(sent.map((s) => [s.url, s.init.headers])).toEqual([
      ['https://api.vendor.io/otlp/traces', { Authorization: 'Bearer vendor', 'content-type': 'application/json' }],
      ['http://observer:4318/v1/traces', { 'x-api-key': 'observer-key', 'content-type': 'application/json' }],
    ])
  })

  it('answers with the first destination; a slow or failing other one neither delays nor fails the browser', async () => {
    vi.stubGlobal('fetch', vi.fn((url: string) =>
      url.startsWith('http://observer') ? Promise.resolve(new Response('{}', { status: 200 })) : new Promise(() => {}),
    ))
    expect((await call(['v1', 'traces'])).status).toBe(200)

    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.startsWith('http://observer')) return new Response('{}', { status: 200 })
      throw new TypeError('fetch failed')
    }))
    expect((await call(['v1', 'traces'])).status).toBe(200)
  })
})

describe('next-observe/proxy: semantic checkpoints', () => {
  const point = JSON.stringify({ schema: 'next-observer/semantic-checkpoint@1', app: 'shop', sessionId: 'visit-1', state: { route: '/', components: [] } })
  const semantic = (body = point, headers?: Record<string, string>) => call(['api', 'semantic', 'sessions'], body, headers)

  it("forwards a checkpoint to the observer only, with its key and the visitor's session", async () => {
    vi.stubEnv('OBSERVE_ENDPOINT', 'http://observer:4318')
    vi.stubEnv('OBSERVE_API_KEY', 'observer-key')
    vi.stubEnv('OTEL_EXPORTER_OTLP_TRACES_ENDPOINT', 'https://api.vendor.io/otlp/traces')
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
      sent.push({ url, init })
      return new Response('{"id":"c1"}', { status: 201, headers: { 'content-type': 'application/json' } })
    }))
    const res = await semantic()
    expect(res.status).toBe(201)
    expect(await res.json()).toEqual({ id: 'c1' })
    expect(sent.map((s) => [s.url, s.init.headers, s.init.body])).toEqual([
      ['http://observer:4318/api/semantic/sessions', { 'content-type': 'application/json', 'x-observe-session': 'visit-1', 'x-api-key': 'observer-key' }, point],
    ])
  })

  it('sends no key to a local observer without one', async () => {
    await semantic()
    expect(sent.map((s) => [s.url, s.init.headers])).toEqual([
      ['http://127.0.0.1:4318/api/semantic/sessions', { 'content-type': 'application/json', 'x-observe-session': 'visit-1' }],
    ])
  })

  it("turns the app's visitor id into the observer's browser id: only its SHA-256 leaves the app's server", async () => {
    await semantic(point, { 'content-type': 'application/json', 'x-observe-visitor': 'visitor-42' })
    await semantic()
    const headers = sent.map((s) => s.init.headers as Record<string, string>)
    expect(headers[0]['x-observe-browser-id']).toBe('a14a714c81943f9cce7fc2bb4ba7aa9032513aa9add3b851da601986e9e75bd0')
    expect(JSON.stringify(sent[0].init.headers)).not.toContain('visitor-42')
    expect(headers[1]).not.toHaveProperty('x-observe-browser-id')
    expect((await semantic(point, { 'content-type': 'application/json', 'x-observe-visitor': 'v'.repeat(201) })).status).toBe(400)
    expect(sent).toHaveLength(2)
  })

  it('refuses a body without a valid session, an oversized one, and answers 502 without the observer', async () => {
    expect((await semantic('not json')).status).toBe(400)
    expect((await semantic(JSON.stringify({ sessionId: '../other' }))).status).toBe(400)
    expect((await semantic('x'.repeat(64 * 1024 + 1))).status).toBe(413)
    expect((await semantic(point, { 'content-type': 'application/json', 'content-length': String(64 * 1024 + 1) })).status).toBe(413)
    expect(sent).toHaveLength(0)
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('fetch failed') }))
    expect((await semantic()).status).toBe(502)
    expect((await call(['api', 'semantic', 'feedback'], point)).status).toBe(404)
  })
})
