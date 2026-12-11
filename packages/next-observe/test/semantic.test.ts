import { describe, expect, it, vi } from 'vitest'
import { createSemanticRecorder, semanticJson, type SemanticCheckpoint } from '../src/semantic.js'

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
