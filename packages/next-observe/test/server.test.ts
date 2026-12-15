import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { OBSERVE_PROXY_REQUEST } from '../src/export-paths.js'

const calls = vi.hoisted(() => ({ registerOTel: [] as any[], exporter: [] as any[] }))

vi.mock('@vercel/otel', () => ({
  registerOTel: (config: unknown) => calls.registerOTel.push(config),
  OTLPHttpJsonTraceExporter: class {
    constructor(config: object) {
      calls.exporter.push({ ...config, protocol: 'http/json' })
    }
  },
  OTLPHttpProtoTraceExporter: class {
    constructor(config: object) {
      calls.exporter.push({ ...config, protocol: 'http/protobuf' })
    }
  },
}))

const { parseOtlpHeaders, register, resolveServerOptions, serverBatchDelayMs } = await import('../src/server.js')

const ENV = [
  'OBSERVE_SERVICE_NAME', 'OBSERVE_SERVICE_VERSION', 'OBSERVE_ENDPOINT', 'OBSERVE_API_KEY', 'VERCEL_GIT_COMMIT_SHA',
  'OTEL_EXPORTER_OTLP_ENDPOINT', 'OTEL_EXPORTER_OTLP_TRACES_ENDPOINT', 'OTEL_EXPORTER_OTLP_HEADERS',
  'OTEL_EXPORTER_OTLP_TRACES_HEADERS', 'OTEL_EXPORTER_OTLP_PROTOCOL', 'OTEL_EXPORTER_OTLP_TRACES_PROTOCOL', 'VERCEL_OTEL_ENDPOINTS', 'NODE_ENV',
]

beforeEach(() => {
  calls.registerOTel.length = 0
  calls.exporter.length = 0
  for (const key of ENV) vi.stubEnv(key, undefined as unknown as string)
})
afterEach(() => vi.unstubAllEnvs())

describe('register', () => {
  it('works with zero config: local collector, default name, no version, no key', () => {
    register()
    expect(calls.registerOTel[0].serviceName).toBe('next-app')
    expect(calls.registerOTel[0].attributes).toEqual({ 'service.instance.id': expect.stringMatching(/^[0-9a-f-]{36}$/) })
    expect(calls.exporter[0]).toEqual({ url: 'http://127.0.0.1:4318/v1/traces', headers: {}, protocol: 'http/json' })
  })

  it('identifies the process with one service.instance.id — the same for every call in this process', () => {
    register()
    register({ serviceName: 'other' })
    const [first, second] = calls.registerOTel.map((c) => c.attributes['service.instance.id'])
    expect(first).toMatch(/^[0-9a-f-]{36}$/)
    expect(second).toBe(first)
  })

  it('does not trace fetches to the collector (the /__observe proxy forwarding browser spans)', () => {
    vi.stubEnv('OBSERVE_ENDPOINT', 'https://observe.example.com/')
    register()
    expect(calls.registerOTel[0].instrumentationConfig).toEqual({ fetch: { ignoreUrls: ['https://observe.example.com/', OBSERVE_PROXY_REQUEST] } })
  })

  it('reads env vars', () => {
    vi.stubEnv('OBSERVE_SERVICE_NAME', 'shop')
    vi.stubEnv('OBSERVE_ENDPOINT', 'https://observe.example.com/')
    vi.stubEnv('OBSERVE_API_KEY', 'obs_live_1')
    vi.stubEnv('VERCEL_GIT_COMMIT_SHA', 'abc123')
    register()
    expect(calls.registerOTel[0].serviceName).toBe('shop')
    expect(calls.registerOTel[0].attributes).toEqual({ 'service.instance.id': expect.any(String), 'service.version': 'abc123' })
    expect(calls.exporter[0]).toEqual({ url: 'https://observe.example.com/v1/traces', headers: { 'x-api-key': 'obs_live_1' }, protocol: 'http/json' })
  })

  it('prefers OBSERVE_SERVICE_VERSION over the Vercel SHA, and options over env', () => {
    vi.stubEnv('OBSERVE_SERVICE_VERSION', 'v2')
    vi.stubEnv('VERCEL_GIT_COMMIT_SHA', 'abc123')
    vi.stubEnv('OBSERVE_SERVICE_NAME', 'from-env')
    register({ serviceName: 'from-options', endpoint: 'http://collector:4318' })
    expect(calls.registerOTel[0].serviceName).toBe('from-options')
    expect(calls.registerOTel[0].attributes).toEqual({ 'service.instance.id': expect.any(String), 'service.version': 'v2' })
    expect(calls.exporter[0].url).toBe('http://collector:4318/v1/traces')
  })
})

describe('standard OTel exporter env vars', () => {
  it('OTEL_EXPORTER_OTLP_ENDPOINT is a base: /v1/traces is appended', () => {
    vi.stubEnv('OTEL_EXPORTER_OTLP_ENDPOINT', 'https://otlp.example.com/')
    register()
    expect(calls.exporter[0].url).toBe('https://otlp.example.com/v1/traces')
  })

  it('OTEL_EXPORTER_OTLP_TRACES_ENDPOINT is the full URL, used as is, and wins over the base', () => {
    vi.stubEnv('OTEL_EXPORTER_OTLP_ENDPOINT', 'https://otlp.example.com')
    vi.stubEnv('OTEL_EXPORTER_OTLP_TRACES_ENDPOINT', 'https://api.vendor.io/otlp/traces')
    register()
    expect(calls.exporter[0].url).toBe('https://api.vendor.io/otlp/traces')
    // The exporter's own fetches to a foreign backend are not traced either.
    expect(calls.registerOTel[0].instrumentationConfig.fetch.ignoreUrls).toEqual(['http://127.0.0.1:4318/', 'https://api.vendor.io/otlp/traces', OBSERVE_PROXY_REQUEST])
  })

  it('options.tracesUrl is the observer destination, used as is', () => {
    register({ tracesUrl: 'https://custom.example.com/ingest' })
    expect(calls.exporter.map((e) => e.url)).toEqual(['https://custom.example.com/ingest'])
  })

  it('headers: OTEL_EXPORTER_OTLP_HEADERS, then the traces-specific ones, then x-api-key, then options', () => {
    vi.stubEnv('OTEL_EXPORTER_OTLP_HEADERS', 'Authorization=Bearer%20abc, x-team = one ')
    vi.stubEnv('OTEL_EXPORTER_OTLP_TRACES_HEADERS', 'x-team=two')
    vi.stubEnv('OBSERVE_API_KEY', 'k1')
    register({ headers: { 'x-extra': 'e' } })
    expect(calls.exporter[0].headers).toEqual({ Authorization: 'Bearer abc', 'x-team': 'two', 'x-api-key': 'k1', 'x-extra': 'e' })
  })

  it('protocol: http/protobuf picks the protobuf exporter; unsupported values warn and fall back to JSON', () => {
    vi.stubEnv('OTEL_EXPORTER_OTLP_PROTOCOL', 'http/protobuf')
    register()
    expect(calls.exporter[0].protocol).toBe('http/protobuf')

    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.stubEnv('OTEL_EXPORTER_OTLP_TRACES_PROTOCOL', 'grpc')
    register()
    expect(calls.exporter[1].protocol).toBe('http/json')
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('"grpc" is not supported'))
    warn.mockRestore()

    register({ protocol: 'http/protobuf' })
    expect(calls.exporter[2].protocol).toBe('http/protobuf')
  })
})

describe('parseOtlpHeaders', () => {
  it('skips malformed entries instead of failing startup', () => {
    expect(parseOtlpHeaders('a=1,,=x,noequals, b = %E2%9C%93 ,c=%E0%A4%A')).toEqual({ a: '1', b: '✓', c: '%E0%A4%A' })
    expect(parseOtlpHeaders(undefined)).toEqual({})
  })
})

describe('production build details', () => {
  it('one span processor per destination, no @vercel/otel env exporter — except Vercel\'s own collector', () => {
    vi.stubEnv('OTEL_EXPORTER_OTLP_TRACES_ENDPOINT', 'https://api.vendor.io/otlp/traces')
    register()
    const processors = calls.registerOTel[0].spanProcessors
    expect(processors).toHaveLength(1)
    expect(processors[0].constructor.name).toBe('DropSpans')
    expect(processors[0].inner.constructor.name).toBe('BatchSpanProcessor')
    expect(calls.registerOTel[0].traceExporter).toBeUndefined()
    vi.stubEnv('VERCEL_OTEL_ENDPOINTS', '{"port":4319}')
    register()
    expect(calls.registerOTel[1].spanProcessors[0]).toBe('auto')
    expect(calls.registerOTel[1].spanProcessors).toHaveLength(2)
  })

  it('reads the service name from the literal process.env (inlined by Next at build), even with another env object', () => {
    vi.stubEnv('OBSERVE_SERVICE_NAME', 'from-build')
    expect(resolveServerOptions({}, {}).serviceName).toBe('from-build')
  })
})

describe('several destinations', () => {
  it('OBSERVE_ENDPOINT and OTEL_* together: both get every span, each with its own headers and protocol', () => {
    vi.stubEnv('OBSERVE_ENDPOINT', 'http://127.0.0.1:4318')
    vi.stubEnv('OBSERVE_API_KEY', 'observer-key')
    vi.stubEnv('OTEL_EXPORTER_OTLP_ENDPOINT', 'https://otlp.vendor.io')
    vi.stubEnv('OTEL_EXPORTER_OTLP_HEADERS', 'Authorization=Bearer%20vendor')
    vi.stubEnv('OTEL_EXPORTER_OTLP_PROTOCOL', 'http/protobuf')
    register()
    expect(calls.exporter).toEqual([
      { url: 'http://127.0.0.1:4318/v1/traces', headers: { 'x-api-key': 'observer-key' }, protocol: 'http/json' },
      { url: 'https://otlp.vendor.io/v1/traces', headers: { Authorization: 'Bearer vendor' }, protocol: 'http/protobuf' },
    ])
    expect(calls.registerOTel[0].spanProcessors).toHaveLength(2)
    expect(calls.registerOTel[0].instrumentationConfig.fetch.ignoreUrls).toEqual(['http://127.0.0.1:4318/', 'https://otlp.vendor.io/v1/traces', OBSERVE_PROXY_REQUEST])
  })

  it('the same URL from both sides is one destination with merged headers', () => {
    vi.stubEnv('OBSERVE_ENDPOINT', 'http://127.0.0.1:4318')
    vi.stubEnv('OTEL_EXPORTER_OTLP_ENDPOINT', 'http://127.0.0.1:4318/')
    vi.stubEnv('OTEL_EXPORTER_OTLP_HEADERS', 'x-team=porto')
    register()
    expect(calls.exporter).toEqual([{ url: 'http://127.0.0.1:4318/v1/traces', headers: { 'x-team': 'porto' }, protocol: 'http/json' }])
  })

  it('options.destinations replaces the env-based ones', () => {
    vi.stubEnv('OBSERVE_ENDPOINT', 'http://127.0.0.1:4318')
    vi.stubEnv('OTEL_EXPORTER_OTLP_ENDPOINT', 'https://otlp.vendor.io')
    register({ destinations: [{ url: 'https://a.example/v1/traces' }, { url: 'https://b.example/t', headers: { k: 'v' }, protocol: 'http/protobuf' }] })
    expect(calls.exporter).toEqual([
      { url: 'https://a.example/v1/traces', headers: {}, protocol: 'http/json' },
      { url: 'https://b.example/t', headers: { k: 'v' }, protocol: 'http/protobuf' },
    ])
  })
})

describe('dev noise', () => {
  it('drops the npm update check span of next dev (http.url or url.full) — in development only', async () => {
    const { isDevNoise } = await import('../src/server.js')
    const npm = { attributes: { 'http.url': 'https://registry.npmjs.org/-/package/next/dist-tags' } }
    expect(isDevNoise(npm, 'development')).toBe(true)
    expect(isDevNoise({ attributes: { 'url.full': 'https://registry.npmjs.org/x' } }, 'development')).toBe(true)
    expect(isDevNoise(npm, 'production')).toBe(false)
    expect(isDevNoise({ attributes: { 'http.url': 'https://api.example.com/x' } }, 'development')).toBe(false)
  })

  it('DropSpans passes everything else through, and flush/shutdown', async () => {
    const { DropSpans } = await import('../src/server.js')
    const seen: string[] = []
    const inner = { onStart: () => seen.push('start'), onEnd: (s: { name: string }) => seen.push(s.name), forceFlush: async () => void seen.push('flush'), shutdown: async () => void seen.push('shutdown') }
    const p = new DropSpans(inner as never, (s) => s.name === 'noise')
    p.onStart({} as never, {} as never)
    p.onEnd({ name: 'noise' } as never)
    p.onEnd({ name: 'GET /' } as never)
    await p.forceFlush()
    await p.shutdown()
    expect(seen).toEqual(['start', 'GET /', 'flush', 'shutdown'])
  })

  it('register() wraps every destination processor', () => {
    vi.stubEnv('OBSERVE_ENDPOINT', 'http://127.0.0.1:4318')
    vi.stubEnv('OTEL_EXPORTER_OTLP_ENDPOINT', 'https://otlp.vendor.io')
    register()
    const processors = calls.registerOTel[0].spanProcessors as { constructor: { name: string }; drop: (s: object) => boolean }[]
    expect(processors.map((p) => p.constructor.name)).toEqual(['DropSpans', 'DropSpans'])
    vi.stubEnv('NODE_ENV', 'development')
    expect(processors.every((p) => p.drop({ attributes: { 'http.url': 'https://registry.npmjs.org/-/package/next/dist-tags' } }))).toBe(true)
    expect(processors.some((p) => p.drop({ attributes: { 'http.url': 'https://api.example.com/x' } }))).toBe(false)
  })
})

describe('server batch delay', () => {
  it('1 s in development so traces show up right after a click; the OTel default 5 s otherwise', () => {
    expect(serverBatchDelayMs('development')).toBe(1000)
    expect(serverBatchDelayMs('production')).toBe(5000)
    expect(serverBatchDelayMs(undefined)).toBe(5000)
  })

  it('register() uses it for every destination', () => {
    vi.stubEnv('NODE_ENV', 'development')
    vi.stubEnv('OBSERVE_ENDPOINT', 'http://127.0.0.1:4318')
    vi.stubEnv('OTEL_EXPORTER_OTLP_ENDPOINT', 'https://otlp.vendor.io')
    register()
    // BatchSpanProcessor keeps the option privately; reading it is the only way to see what register() passed.
    const delays = calls.registerOTel[0].spanProcessors.map((p: { inner: { _scheduledDelayMillis: number } }) => p.inner._scheduledDelayMillis)
    expect(delays).toEqual([1000, 1000])
  })
})
