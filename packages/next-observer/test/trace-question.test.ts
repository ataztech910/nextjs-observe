import { describe, expect, it } from 'vitest'
import type { NormalizedSpan } from '../src/collector/index.js'
import { traceQuestion } from '../ui/src/lib/trace-question.js'
import { shopStorage } from './fixtures/shop.js'

async function shopTrace(filter: { operation: string; minDurationMs?: number; hasError?: boolean }) {
  const storage = await shopStorage()
  const [trace] = await storage.queryTraces({ ...filter, limit: 1 })
  return { traceId: trace.traceId, spans: await storage.getTrace(trace.traceId) }
}

describe('traceQuestion: the trace page hands its trace to the agents', () => {
  it('asks why a failed trace failed, naming the failed operation', async () => {
    const { traceId, spans } = await shopTrace({ operation: 'GET /api/inventory', hasError: true })
    const question = traceQuestion(traceId, spans)
    expect(question).toMatch(new RegExp(`^Look into trace ${traceId} \\(GET /api/inventory`))
    expect(question).toContain('failed: ')
    expect(question).toContain('Why did it fail?')
    expect(question).not.toContain('Where did the time go')
  })

  it('asks where the time went in a slow trace that did not fail, naming the operation with the most own time', async () => {
    const { traceId, spans } = await shopTrace({ operation: 'GET /api/products', minDurationMs: 0, hasError: false })
    const question = traceQuestion(traceId, spans)
    expect(question).toContain(`Look into trace ${traceId} (GET /api/products`)
    expect(question).toContain('most own time: ')
    expect(question).toContain('Where did the time go?')
    expect(question).not.toContain('failed:')
  })

  it('names at most three failures and counts the rest', () => {
    const base = { traceId: 't'.repeat(32), parentSpanId: 'root', kind: 'internal' as const, service: 'app', serviceVersion: null, scope: null, startTimeMs: 0, durationMs: 5, statusMessage: null, attributes: {}, resource: {}, events: [] }
    const spans: NormalizedSpan[] = [
      { ...base, spanId: 'root', parentSpanId: null, kind: 'server', name: 'GET /hub', durationMs: 100, status: 'unset' },
      ...['a', 'b', 'c', 'd', 'e'].map((n) => ({ ...base, spanId: n, name: `load ${n}`, status: 'error' as const })),
    ]
    const question = traceQuestion('t'.repeat(32), spans)
    expect(question).toContain('failed: load a, load b, load c and 2 more')
    expect(question).toContain('6 spans')
  })
})
