import { describe, expect, it, vi } from 'vitest'
import { checkpointId, createSemanticRecorder, semanticJson, type SemanticCheckpoint } from '../src/semantic.js'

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
