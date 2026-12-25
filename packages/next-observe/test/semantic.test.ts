import { describe, expect, it, vi } from 'vitest'
import { browserTraceContext, checkpointId, createSemanticRecorder, semanticJson, type SemanticCheckpoint } from '../src/semantic.js'

describe('semantic recorder', () => {
  const snapshot = { reason: 'initial' as const, state: { route: '/', components: [{ id: 'one', type: 'table' }, { id: 'two', type: 'table' }] } }
  const parse = async (input: string) => JSON.parse(input) as SemanticCheckpoint

  it('orders writes, keeps instance identifiers and ignores unchanged state on request', async () => {
    const publish = vi.fn(parse)
    const recorder = createSemanticRecorder({ app: 'demo', sessionId: 'session', publish })
    const first = await recorder.checkpoint(snapshot)
    await recorder.checkpoint(snapshot, { onlyIfChanged: true })
    expect(publish).toHaveBeenCalledTimes(1)
    const next = await recorder.checkpoint({ ...snapshot, state: { ...snapshot.state, components: snapshot.state.components.slice(1) } })
    expect(next).toMatchObject({ sequence: 2, previousId: first?.id, state: { components: [{ id: 'two' }] } })
    expect(first?.state.components).toHaveLength(2)
  })

  it('retries the same bytes and rejects simultaneous writes', async () => {
    const publish = vi.fn(parse).mockRejectedValueOnce(new Error('offline'))
    const recorder = createSemanticRecorder({ app: 'demo', sessionId: 'session', publish })
    const first = recorder.checkpoint(snapshot)
    await expect(recorder.checkpoint(snapshot)).rejects.toThrow('pending semantic checkpoint')
    await expect(first).rejects.toThrow('offline')
    await expect(recorder.retry()).resolves.toMatchObject({ sequence: 1 })
    expect(publish.mock.calls[0]).toEqual(publish.mock.calls[1])
  })

  it('sends checkpoints recorded without awaiting one after another, in call order', async () => {
    const running: number[] = []
    let overlap = false
    const publish = vi.fn(async (body: string) => {
      const point = await parse(body)
      if (running.length) overlap = true
      running.push(point.sequence)
      await new Promise((resolve) => setTimeout(resolve, 5))
      running.pop()
      return point
    })
    const recorder = createSemanticRecorder({ app: 'demo', sessionId: 'session', publish })
    const points = await Promise.all([1, 2, 3].map((n) => recorder.checkpoint({ ...snapshot, state: { route: `/${n}`, components: [] } })))
    expect(overlap).toBe(false)
    expect(points.map((p) => [p?.sequence, p?.previousId])).toEqual([[1, null], [2, points[0]?.id], [3, points[1]?.id]])
  })

  it('stops the line at a failed write until it is retried, then records again', async () => {
    const publish = vi.fn(parse).mockRejectedValueOnce(new Error('offline'))
    const recorder = createSemanticRecorder({ app: 'demo', sessionId: 'session', publish })
    const first = recorder.checkpoint(snapshot)
    const queued = recorder.checkpoint({ ...snapshot, state: { route: '/next', components: [] } })
    await expect(first).rejects.toThrow('offline')
    await expect(queued).rejects.toThrow('pending semantic checkpoint')
    await expect(recorder.checkpoint(snapshot)).rejects.toThrow('pending semantic checkpoint')
    expect(publish).toHaveBeenCalledTimes(1)
    const sent = await recorder.retry()
    const after = await recorder.checkpoint({ ...snapshot, state: { route: '/after', components: [] } })
    expect(after).toMatchObject({ sequence: 2, previousId: sent?.id })
  })

  it('encodes dates, redacts nested sensitive keys and rejects unsupported values', () => {
    expect(semanticJson({ date: new Date(0), nested: { ok: false, API_key: 'secret' } })).toEqual({
      date: '1970-01-01T00:00:00.000Z', nested: { ok: false },
    })
    expect(() => semanticJson({ node: new Map() })).toThrow()
    expect(() => semanticJson({ callback() {} })).toThrow()
    expect(() => semanticJson({ get node() { throw new Error('getter should never run') } })).toThrow('own data properties')
    const cyclic: { self?: object } = {}
    cyclic.self = cyclic
    expect(() => semanticJson(cyclic)).toThrow('acyclic')
  })

  it('rejects oversize string data before publishing', async () => {
    const publish = vi.fn(parse)
    const recorder = createSemanticRecorder({ app: 'demo', sessionId: 'session', publish })
    await expect(recorder.checkpoint({ ...snapshot, state: { ...snapshot.state, context: 'a'.repeat(65_536) } })).rejects.toThrow('64 KiB')
    expect(publish).not.toHaveBeenCalled()
  })
})

describe('checkpoint ids on plain http', () => {
  const V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

  it('makes a v4 UUID without crypto.randomUUID, which a page served over http does not have', () => {
    const real = globalThis.crypto
    const insecure: Pick<Crypto, "getRandomValues"> = { getRandomValues: real.getRandomValues.bind(real) }
    const ids = new Set(Array.from({ length: 200 }, () => checkpointId(insecure)))
    expect(ids.size).toBe(200)
    for (const id of ids) expect(id).toMatch(V4)
    // With randomUUID there, it is used as is.
    expect(checkpointId({ ...insecure, randomUUID: () => 'from-randomUUID' })).toBe('from-randomUUID')
  })

  it('records a checkpoint in a page without crypto.randomUUID', async () => {
    const real = globalThis.crypto
    vi.stubGlobal('crypto', { getRandomValues: real.getRandomValues.bind(real), subtle: real.subtle })
    try {
      const published: string[] = []
      const recorder = createSemanticRecorder({ app: 'shop', sessionId: 'visit', publish: async (body) => { published.push(body); return JSON.parse(body) as SemanticCheckpoint } })
      const checkpoint = await recorder.checkpoint({ reason: 'initial', state: { route: '/', components: [] } })
      expect(checkpoint?.id).toMatch(V4)
      expect(published).toHaveLength(1)
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

describe('browser trace context', () => {
  const page = () => {
    const sent: { url: string; traceparent: string | null; other: string | null }[] = []
    const target = {
      location: { href: 'https://shop.test/checkout', origin: 'https://shop.test' },
      fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
        const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined))
        sent.push({ url: input instanceof Request ? input.url : String(input), traceparent: headers.get('traceparent'), other: headers.get('x-other') })
        return new Response('{}')
      }) as typeof fetch,
    }
    return { target, sent }
  }
  const traceOf = (traceparent: string | null) => traceparent?.split('-')[1]

  it('gives every checkpoint a trace that the page\'s own requests carry until the next one', async () => {
    const { target, sent } = page()
    const context = browserTraceContext({ target })
    const recorder = createSemanticRecorder({ app: 'shop', sessionId: 's', publish: async (body) => JSON.parse(body), traceContext: context })
    await target.fetch('/api/products')
    const first = await recorder.checkpoint({ reason: 'initial', state: { route: '/checkout', components: [] } })
    await target.fetch('/api/pay', { method: 'POST', headers: { 'x-other': 'kept' } })
    const second = await recorder.checkpoint({ reason: 'action', action: { type: 'paid' }, state: { route: '/checkout', components: [] } })
    await target.fetch(new Request('https://shop.test/orders', { headers: { 'x-other': 'from the request' } }))
    expect(first?.traceId).toMatch(/^[0-9a-f]{32}$/)
    // Before the first checkpoint and after it: one trace — the first checkpoint takes the trace already in use.
    expect(traceOf(sent[0].traceparent)).toBe(first?.traceId)
    expect(traceOf(sent[1].traceparent)).toBe(first?.traceId)
    expect(sent[1].other).toBe('kept')
    // A new checkpoint, a new trace for what follows.
    expect(second?.traceId).not.toBe(first?.traceId)
    expect(traceOf(sent[2].traceparent)).toBe(second?.traceId)
    expect(sent[2].other).toBe('from the request')
    expect(sent.map((s) => s.traceparent)).toEqual(sent.map((s) => expect.stringMatching(/^00-[0-9a-f]{32}-[0-9a-f]{16}-01$/)))
    // Each request is its own span of that trace.
    expect(new Set(sent.map((s) => s.traceparent!.split('-')[2])).size).toBe(3)
    // By default only the page's own origin: a third party never sees the trace.
    await target.fetch('https://fonts.test/inter.woff2')
    expect(sent.at(-1)).toMatchObject({ url: 'https://fonts.test/inter.woff2', traceparent: null })
    context.stop()
  })

  it('gives a checkpoint its trace at the call, so the request right after it joins that step while an earlier one is still sent', async () => {
    const { target, sent } = page()
    const context = browserTraceContext({ target })
    let release!: () => void
    const gate = new Promise<void>((resolve) => (release = resolve))
    const publish = vi.fn(async (body: string) => {
      const point = JSON.parse(body) as SemanticCheckpoint
      if (point.sequence === 1) await gate // the page's first checkpoint is slow to arrive
      return point
    })
    const recorder = createSemanticRecorder({ app: 'shop', sessionId: 's', publish, traceContext: context })
    const first = recorder.checkpoint({ reason: 'initial', state: { route: '/product/1', components: [] } })
    const second = recorder.checkpoint({ reason: 'action', action: { type: 'add-to-cart' }, state: { route: '/product/1', components: [] } })
    await target.fetch('/api/pay', { method: 'POST' })
    release()
    const [one, two] = await Promise.all([first, second])
    expect(publish.mock.calls.map(([body]) => (JSON.parse(body) as SemanticCheckpoint).sequence)).toEqual([1, 2])
    expect(two).toMatchObject({ sequence: 2, previousId: one?.id })
    expect(two?.traceId).not.toBe(one?.traceId)
    expect(traceOf(sent[0].traceparent)).toBe(two?.traceId)
    context.stop()
  })

  it('leaves other origins, excluded paths and a traceparent already set alone, and puts fetch back on stop', async () => {
    const { target, sent } = page()
    const original = target.fetch
    const context = browserTraceContext({ target, include: (url) => url.origin === 'https://shop.test' && !url.pathname.startsWith('/api/observer/') })
    await target.fetch('https://supabase.test/rest')
    await target.fetch('/api/observer/sessions', { method: 'POST' })
    await target.fetch('/api/x', { headers: { traceparent: '00-' + 'a'.repeat(32) + '-' + 'b'.repeat(16) + '-01' } })
    expect(sent.map((s) => s.traceparent)).toEqual([null, null, '00-' + 'a'.repeat(32) + '-' + 'b'.repeat(16) + '-01'])
    context.stop()
    expect(target.fetch).toBe(original)
    // A recorder without a context still records, without a trace id.
    const recorder = createSemanticRecorder({ app: 'shop', sessionId: 's', publish: async (body) => JSON.parse(body) })
    expect((await recorder.checkpoint({ reason: 'initial', state: { route: '/', components: [] } }))?.traceId).toBeUndefined()
  })
})

describe('browser trace context with OpenTelemetry in the page', () => {
  it('runs the request inside the checkpoint\'s trace, so a fetch instrumentation\'s span joins it', async () => {
    const { context, trace } = await import('@opentelemetry/api')
    const { AsyncLocalStorageContextManager } = await import('@opentelemetry/context-async-hooks')
    const manager = new AsyncLocalStorageContextManager().enable()
    context.setGlobalContextManager(manager)
    try {
      const seen: (string | undefined)[] = []
      const target = {
        location: { href: 'https://shop.test/', origin: 'https://shop.test' },
        // What FetchInstrumentation does: start its span from the active context.
        fetch: (async () => { seen.push(trace.getSpanContext(context.active())?.traceId); return new Response('{}') }) as typeof fetch,
      }
      const ctx = browserTraceContext({ target })
      const traceId = ctx.next()
      await target.fetch('/api/markets')
      // Its own export, and a third party: no trace of the visit.
      await target.fetch('/__observe/v1/traces', { method: 'POST' })
      await target.fetch('https://cdn.test/a.js')
      expect(seen).toEqual([traceId, undefined, undefined])
      ctx.stop()
    } finally {
      context.disable()
      manager.disable()
    }
  })

  it('never sends a request twice when fetch throws, and excludes its own export even with a custom include', async () => {
    let calls = 0
    const target = {
      location: { href: 'https://shop.test/', origin: 'https://shop.test' },
      fetch: (() => { calls++; throw new TypeError('offline') }) as unknown as typeof fetch,
    }
    const ctx = browserTraceContext({ target, include: () => true })
    expect(() => target.fetch('/api/pay')).toThrow('offline')
    expect(calls).toBe(1)
    const sent: (string | null)[] = []
    ctx.stop()
    const second = { location: target.location, fetch: (async (_: unknown, init?: RequestInit) => { sent.push(new Headers(init?.headers).get('traceparent')); return new Response('') }) as typeof fetch }
    const own = browserTraceContext({ target: second, include: () => true })
    await second.fetch('/__observe/v1/traces')
    await second.fetch('/api/x')
    expect(sent[0]).toBeNull()
    expect(sent[1]).toMatch(/^00-/)
    own.stop()
  })
})
