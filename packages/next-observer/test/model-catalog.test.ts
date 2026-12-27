import { SqliteRecordStore } from '../src/storage/sqlite-record-store.js'
import { expect, it, vi } from 'vitest'
import { AiSettings } from '../src/settings/ai.js'
import { ModelCatalog } from '../src/settings/model-catalog.js'

const reference = {
  'gpt-test': { litellm_provider: 'openai', mode: 'chat', input_cost_per_token: 0.000002, output_cost_per_token: 0.000010, cache_read_input_token_cost: 0.0000002 },
  'gemini/gemini-test': { litellm_provider: 'gemini', mode: 'chat', input_cost_per_token: 0.000001, output_cost_per_token: 0.000002 },
  'claude-test': { litellm_provider: 'anthropic', mode: 'chat', input_cost_per_token: 0.000003, output_cost_per_token: 0.000015 },
}

it('attaches reference prices per million to available chat models without sharing keys', async () => {
  const request = vi.fn<typeof fetch>().mockImplementation(async (url, options) => {
    if (String(url).startsWith('https://raw.githubusercontent.com/')) {
      expect(options?.headers).toBeUndefined()
      return Response.json(reference)
    }
    expect(String(url)).toBe('https://api.openai.com/v1/models')
    expect(options?.headers).toEqual({ authorization: 'Bearer fake-test-key' })
    expect(options?.redirect).toBe('error')
    return Response.json({ data: [{ id: 'gpt-test' }, { id: 'gpt-private' }, { id: 'text-embedding-test' }] })
  })
  const catalog = new ModelCatalog(request)
  expect(await catalog.list('openai', 'fake-test-key')).toEqual({
    source: 'provider',
    models: [
      { id: 'gpt-test', name: 'gpt-test', rates: { input: 2, output: 10, cached: 0.2 } },
      { id: 'gpt-private', name: 'gpt-private', rates: undefined },
    ],
  })
  expect((await catalog.list('gemini')).models).toMatchObject([{ id: 'gemini-test', rates: { input: 1, output: 2 } }])
  expect(request).toHaveBeenCalledTimes(2)
})

it('queries successive Anthropic pages on the same origin and uses only the provider’s credential', async () => {
  const db = SqliteRecordStore.open(':memory:')
  const environmentFixture = 'from-environment'
  const request = vi.fn<typeof fetch>().mockImplementation(async (raw, options) => {
    const url = new URL(String(raw))
    if (url.hostname === 'raw.githubusercontent.com') return Response.json(reference)
    expect(url.hostname).toBe('api.anthropic.com')
    expect(options?.headers).toMatchObject({ 'x-api-key': environmentFixture })
    if (!url.searchParams.has('after_id')) return Response.json({
      data: [{ id: 'claude-test', display_name: 'Claude Test' }], last_id: 'marker', has_more: true,
    })
    expect(url.searchParams.get('after_id')).toBe('marker')
    return Response.json({ data: [{ id: 'another-model' }], has_more: false })
  })
  try {
    const settings = new AiSettings(db, { ANTHROPIC_API_KEY: environmentFixture }, new ModelCatalog(request))
    await settings.save({ provider: 'openai', model: 'gpt-test', key: 'other-provider-secret' }, async () => () => {})
    const result = await settings.modelCatalog({ provider: 'anthropic' })
    expect(result.models).toEqual([
      { id: 'claude-test', name: 'Claude Test', rates: { input: 3, output: 15 } },
      { id: 'another-model', name: 'another-model', rates: undefined },
    ])
    expect(JSON.stringify(result)).not.toContain('from-environment')
  } finally { await db.close() }
})

it('falls back to public suggestions when a key is rejected', async () => {
  const request = vi.fn<typeof fetch>().mockImplementation(async url => String(url).includes('githubusercontent')
    ? Response.json(reference)
    : Response.json({ error: 'private error data' }, { status: 401 }))
  const result = await new ModelCatalog(request).list('gemini', 'fake-key')
  expect(result).toMatchObject({ source: 'reference', problem: 'key-rejected', models: [{ id: 'gemini-test' }] })
  expect(JSON.stringify(result)).not.toContain('private error data')
})
