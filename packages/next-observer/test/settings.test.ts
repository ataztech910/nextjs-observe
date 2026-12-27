import { BaseLlm, type LlmRequest, type LlmResponse } from '@google/adk'
import { describe, expect, it, vi } from 'vitest'
import { ApiModel } from '../src/agents/api-model.js'
import { ResilientLlm } from '../src/agents/resilient-llm.js'
import { AiSettings } from '../src/settings/ai.js'
import { SqliteRecordStore } from '../src/storage/sqlite-record-store.js'
import { MemoryRecordStore } from './contract/memory-record-store.js'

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
    const db = SqliteRecordStore.open(':memory:')
    const settings = new AiSettings(db, {})
    const apply = vi.fn(async () => () => {})
    const initial = await settings.save({ provider: 'gemini', model: 'first', key: 'secret' }, apply)
    expect(initial).toEqual({ provider: 'gemini', model: 'first', hasKey: true })
    await settings.save({ provider: 'gemini', model: 'second' }, apply)
    expect(await settings.currentEnv()).toMatchObject({ GEMINI_MODEL: 'second', GEMINI_API_KEY: 'secret' })
    await expect(settings.save({ provider: 'gemini', model: 'third' }, async () => { throw new Error('failed') })).rejects.toThrow('Could not initialize')
    expect((await settings.view()).model).toBe('second')
    await db.close()
  })

  it('works with its records only through the RecordStore it is given, and setStrategy replaces it', async () => {
    const first = MemoryRecordStore.open()
    const second = MemoryRecordStore.open()
    const settings = new AiSettings(first, {})
    await settings.save({ provider: 'mock', model: '' }, async () => () => {})
    expect(await settings.ingest({ id: 'event-1', app: 'shop', operation: 'chat', started: Date.now(), calls: 1, input: 10, output: 5, estimated: false })).toEqual({ stored: true })
    settings.setStrategy(second)
    expect((await settings.view()).provider).toBe('environment')
    expect((await settings.report(7)).totals.questions).toBe(0)
    settings.setStrategy(first)
    expect((await settings.view()).provider).toBe('mock')
    expect((await settings.report(7, 'applications', undefined, 'shop')).totals).toMatchObject({ questions: 1, tokens: 15 })
  })

  it('adds up concurrent model calls of one turn', async () => {
    const db = SqliteRecordStore.open(':memory:')
    const settings = new AiSettings(db, {})
    const model = new ResilientLlm(new StreamingModel(), { rates: { input: 2, output: 4, cached: 1 } })
    const turn = async () => { for await (const _ of model.generateContentAsync(request)) { /* drain the stream */ } }
    await settings.run('boards', 'board', 'Parallel', () => Promise.all(Array.from({ length: 10 }, turn)))
    expect((await settings.report(7, 'boards', 'board')).totals).toMatchObject({ questions: 1, calls: 10, tokens: 15_000, input: 10_000 })
    await db.close()
  })

  it('counts cumulative streamed usage once per call and prices it at the captured rates', async () => {
    const db = SqliteRecordStore.open(':memory:')
    const settings = new AiSettings(db, {})
    const model = new ResilientLlm(new StreamingModel(), { rates: { input: 2, output: 4, cached: 1 } })
    const turn = async () => { for await (const _ of model.generateContentAsync(request)) { /* drain the stream */ } }
    await Promise.all([
      settings.run('boards', 'board', 'Question A', async () => { await turn(); await turn() }),
      settings.run('investigations', 'turn', 'Question B', turn),
    ])
    const board = await settings.report(7, 'boards', 'board')
    expect(board.rows).toHaveLength(1)
    expect(board.totals).toMatchObject({ calls: 2, measured: 2, priced: 2, tokens: 3000, input: 2000, output: 1000 })
    expect(board.totals.usd).toBeCloseTo(0.0078)
    expect((await settings.report(7, 'investigations')).totals).toMatchObject({ calls: 1, tokens: 1500 })
    await db.close()
  })

  it('keeps application usage idempotent and filters the same event ID by application', async () => {
    const db = SqliteRecordStore.open(':memory:')
    try {
      const settings = new AiSettings(db, {})
      const event = { id: 'report-1:turn-2', app: 'predictboard', operation: 'studio.report', started: Date.now(),
        calls: 5, input: 55_671, output: 1_903, usd: 0.06225, estimated: true, traceId: 'aa'.repeat(16) }
      expect(await settings.ingest(event)).toEqual({ stored: true })
      expect(await settings.ingest(event)).toEqual({ stored: false })
      expect(await settings.ingest({ ...event, app: 'another-project', usd: undefined })).toEqual({ stored: true })
      const report = await settings.report(7, 'applications', undefined, 'predictboard')
      expect(report.apps).toEqual(['another-project', 'predictboard'])
      expect(report.rows).toHaveLength(1)
      expect(report.rows[0]).toMatchObject({ app: 'predictboard', scope: 'applications', traceId: event.traceId, estimated: 1 })
      expect(report.totals).toMatchObject({ questions: 1, tokens: 57_574, usd: 0.06225, calls: 5 })
      expect((await settings.report(7, 'investigations')).totals.questions).toBe(0)
      await expect(settings.ingest({ ...event, question: 'do not include prompts' })).rejects.toThrow('Invalid application AI usage event')
    } finally { await db.close() }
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
