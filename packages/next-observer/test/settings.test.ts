import { DatabaseSync } from 'node:sqlite'
import { BaseLlm, type LlmRequest, type LlmResponse } from '@google/adk'
import { describe, expect, it, vi } from 'vitest'
import { ApiModel } from '../src/agents/api-model.js'
import { ResilientLlm } from '../src/agents/resilient-llm.js'
import { AiSettings } from '../src/settings/ai.js'

const request: LlmRequest = { contents: [{ role: 'user', parts: [{ text: 'Show failed registrations' }] }], liveConnectConfig: {}, toolsDict: {} }

class StreamingModel extends BaseLlm {
  constructor() { super({ model: 'test' }) }
  async *generateContentAsync(): AsyncGenerator<LlmResponse> {
    yield { partial: true, usageMetadata: { promptTokenCount: 1_000 } }
    yield { usageMetadata: { promptTokenCount: 1_000, candidatesTokenCount: 500, cachedContentTokenCount: 100 } }
  }
  async connect(): Promise<never> { throw new Error('test model') }
}

describe('Observer AI settings', () => {
  it('keeps secrets private, retains a saved key and commits after model initialization', async () => {
    const db = new DatabaseSync(':memory:')
    const settings = new AiSettings(db, {})
    const apply = vi.fn(async () => () => {})
    const initial = await settings.save({ provider: 'gemini', model: 'first', key: 'secret' }, apply)
    expect(initial).toEqual({ provider: 'gemini', model: 'first', hasKey: true })
    await settings.save({ provider: 'gemini', model: 'second' }, apply)
    expect(settings.modelEnv()).toMatchObject({ GEMINI_MODEL: 'second', GEMINI_API_KEY: 'secret' })
    await expect(settings.save({ provider: 'gemini', model: 'third' }, async () => { throw new Error('failed') })).rejects.toThrow('Could not initialize')
    expect(settings.view().model).toBe('second')
    db.close()
  })

  it('counts cumulative streamed usage once per call and prices it at the captured rates', async () => {
    const db = new DatabaseSync(':memory:')
    const settings = new AiSettings(db, {})
    const model = new ResilientLlm(new StreamingModel(), { rates: { input: 2, output: 4, cached: 1 } })
    const turn = async () => { for await (const _ of model.generateContentAsync(request)) { /* drain the stream */ } }
    await Promise.all([
      settings.run('boards', 'board', 'Question A', async () => { await turn(); await turn() }),
      settings.run('investigations', 'turn', 'Question B', turn),
    ])
    const board = settings.report(7, 'boards', 'board')
    expect(board.rows).toHaveLength(1)
    expect(board.totals).toMatchObject({ calls: 2, measured: 2, priced: 2, tokens: 3000, input: 2000, output: 1000 })
    expect(board.totals.usd).toBeCloseTo(0.0078)
    expect(settings.report(7, 'investigations').totals).toMatchObject({ calls: 1, tokens: 1500 })
    db.close()
  })

  it('keeps application usage idempotent and filters the same event ID by application', () => {
    const db = new DatabaseSync(':memory:')
    try {
      const settings = new AiSettings(db, {})
      const event = { id: 'report-1:turn-2', app: 'predictboard', operation: 'studio.report', started: Date.now(),
        calls: 5, input: 55_671, output: 1_903, usd: 0.06225, estimated: true, traceId: 'aa'.repeat(16) }
      expect(settings.ingest(event)).toEqual({ stored: true })
      expect(settings.ingest(event)).toEqual({ stored: false })
      expect(settings.ingest({ ...event, app: 'another-project', usd: undefined })).toEqual({ stored: true })
      const report = settings.report(7, 'applications', undefined, 'predictboard')
      expect(report.apps).toEqual(['another-project', 'predictboard'])
      expect(report.rows).toHaveLength(1)
      expect(report.rows[0]).toMatchObject({ app: 'predictboard', scope: 'applications', traceId: event.traceId, estimated: 1 })
      expect(report.totals).toMatchObject({ questions: 1, tokens: 57_574, usd: 0.06225, calls: 5 })
      expect(settings.report(7, 'investigations').totals.questions).toBe(0)
      expect(() => settings.ingest({ ...event, question: 'do not include prompts' })).toThrow('Invalid application AI usage event')
    } finally { db.close() }
  })

  it('preserves provider tool call IDs and reports API usage', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({
      choices: [{ message: { content: null, tool_calls: [{ id: 'call_1', function: { name: 'lookup', arguments: '{"id":"test"}' } }] } }],
      usage: { prompt_tokens: 100, completion_tokens: 20, total_tokens: 120, prompt_tokens_details: { cached_tokens: 40 } },
    })).mockResolvedValueOnce(Response.json({
      choices: [{ message: { content: 'Three failures' } }], usage: { prompt_tokens: 110, completion_tokens: 5, total_tokens: 115 },
    }))
    const model = new ApiModel('test-model', 'openai', 'test-key', fetcher)
    const first = (await model.generateContentAsync(request).next()).value!
    expect(first).toMatchObject({
      content: { parts: [{ functionCall: { id: 'call_1', name: 'lookup', args: { id: 'test' } } }] },
      usageMetadata: { totalTokenCount: 120, cachedContentTokenCount: 40 },
    })
    await model.generateContentAsync({ ...request, contents: [
      ...request.contents, first.content!, { role: 'user', parts: [{ functionResponse: { id: 'call_1', name: 'lookup', response: { failures: 3 } } }] },
    ] }).next()
    const body = JSON.parse(String(fetcher.mock.calls[1][1]?.body))
    expect(body.messages.at(-1)).toEqual({ role: 'tool', tool_call_id: 'call_1', content: '{"failures":3}' })
  })
})
