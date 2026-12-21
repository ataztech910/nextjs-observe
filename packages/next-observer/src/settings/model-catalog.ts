import { z } from 'zod'
import type { CatalogProvider, ModelCatalogView, ModelOption } from './types.js'

export const catalogInput = z.strictObject({
  provider: z.enum(['gemini', 'anthropic', 'openai']),
  key: z.string().trim().min(1).max(4096).regex(/^[!-~]+$/).optional(),
})

const URLS: Record<CatalogProvider, string> = {
  gemini: 'https://generativelanguage.googleapis.com/v1beta/models',
  anthropic: 'https://api.anthropic.com/v1/models',
  openai: 'https://api.openai.com/v1/models',
}
const REFERENCE = 'https://raw.githubusercontent.com/BerriAI/litellm/main/model_prices_and_context_window.json'
const LIMIT = 300
const MAX_BYTES = 12 * 1024 * 1024
const id = z.string().min(1).max(120)
const price = z.number().finite().min(0).max(1)
const referenceEntry = z.object({
  litellm_provider: catalogInput.shape.provider,
  mode: z.literal('chat'),
  input_cost_per_token: price,
  output_cost_per_token: price,
  cache_read_input_token_cost: price.optional(),
  supports_function_calling: z.boolean().optional(),
})
const listPage = z.object({
  data: z.array(z.object({ id, display_name: z.string().optional(), shutdown_date: z.string().nullish() })),
  has_more: z.boolean().optional(), last_id: z.string().nullish(),
})
const geminiPage = z.object({
  models: z.array(z.object({ name: z.string(), displayName: z.string().optional(), supportedGenerationMethods: z.array(z.string()) })).optional(),
  nextPageToken: z.string().optional(),
})
const apiHeaders = {
  gemini: (key: string) => ({ 'x-goog-api-key': key }),
  anthropic: (key: string) => ({ 'x-api-key': key, 'anthropic-version': '2023-06-01' }),
  openai: (key: string) => ({ authorization: `Bearer ${key}` }),
}

interface ReferenceIndex { gemini: ModelOption[]; anthropic: ModelOption[]; openai: ModelOption[] }

async function readJson(response: Response, maxBytes: number): Promise<unknown> {
  const size = Number(response.headers.get('content-length'))
  if (size > maxBytes || !response.body) {
    await response.body?.cancel()
    throw new Error('Invalid catalog response size.')
  }
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let length = 0
  try {
    for (;;) {
      const result = await reader.read()
      if (result.done) break
      length += result.value.byteLength
      if (length > maxBytes) throw new Error('Catalog response is too large.')
      chunks.push(result.value)
    }
  } catch (error) {
    await reader.cancel().catch(() => {})
    throw error
  } finally { reader.releaseLock() }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

export class ModelCatalog {
  private reference?: { expires: number; options: Promise<ReferenceIndex> }

  constructor(private readonly request: typeof fetch = fetch) {}

  private async downloadReference(): Promise<ReferenceIndex> {
    const response = await this.request(REFERENCE, { redirect: 'error', signal: AbortSignal.timeout(6000) })
    if (!response.ok) {
      await response.body?.cancel()
      throw new Error('Public price reference is unavailable.')
    }
    const rows = z.record(z.string(), z.unknown()).parse(await readJson(response, MAX_BYTES))
    const result: ReferenceIndex = { gemini: [], anthropic: [], openai: [] }
    for (const [name, raw] of Object.entries(rows)) {
      const entry = referenceEntry.safeParse(raw)
      if (!entry.success || entry.data.supports_function_calling === false) continue
      const { litellm_provider: provider, input_cost_per_token: input, output_cost_per_token: output, cache_read_input_token_cost: cached } = entry.data
      const model = provider === 'gemini' ? name.replace(/^gemini\//, '') : name
      if (!id.safeParse(model).success || model.includes('/')) continue
      const perMillion = (value: number) => Number((value * 1_000_000).toPrecision(12))
      result[provider].push({ id: model, name: model, rates: {
        input: perMillion(input), output: perMillion(output),
        ...(cached !== undefined ? { cached: perMillion(cached) } : {}),
      } })
    }
    return result
  }

  private prices(): Promise<ReferenceIndex> {
    if (this.reference && this.reference.expires > Date.now()) return this.reference.options
    const entry = {
      expires: Date.now() + 6 * 60 * 60_000,
      options: this.downloadReference().catch(() => {
        entry.expires = Date.now() + 60_000
        return { gemini: [], anthropic: [], openai: [] }
      }),
    }
    this.reference = entry
    return entry.options
  }

  private async discover(provider: CatalogProvider, key: string): Promise<{ models: ModelOption[]; problem?: ModelCatalogView['problem'] }> {
    const url = new URL(URLS[provider])
    const models: ModelOption[] = []
    const signal = AbortSignal.timeout(7000)
    if (provider === 'anthropic') url.searchParams.set('limit', '100')
    if (provider === 'gemini') url.searchParams.set('pageSize', '100')
    for (let page = 0; page < 4; page++) {
      const response = await this.request(url.toString(), { headers: apiHeaders[provider](key), redirect: 'error', signal })
      if (!response.ok) {
        await response.body?.cancel()
        return { models: [], problem: response.status === 401 || response.status === 403 ? 'key-rejected' : 'provider-unavailable' }
      }
      const payload = await readJson(response, 4 * 1024 * 1024)
      if (provider === 'gemini') {
        const { models: entries, nextPageToken } = geminiPage.parse(payload)
        for (const model of entries ?? []) {
          const modelId = model.name.replace(/^models\//, '')
          if (modelId.startsWith('gemini-') && id.safeParse(modelId).success && model.supportedGenerationMethods.includes('generateContent')) {
            models.push({ id: modelId, name: model.displayName || modelId })
          }
        }
        if (!nextPageToken || models.length >= LIMIT) break
        url.searchParams.set('pageToken', nextPageToken)
      } else {
        const { data, has_more, last_id } = listPage.parse(payload)
        for (const model of data) {
          if (model.shutdown_date && Date.parse(model.shutdown_date) <= Date.now()) continue
          // The model adapter sends text with function tools through Chat Completions.
          if (provider === 'openai' && !/^(?:gpt-(?!image|audio|realtime|live)|o[1-9](?:-|$)|ft:)/.test(model.id)) continue
          if (provider === 'openai' && /(?:audio|realtime|transcri|tts|search-preview|instruct|(?:^|-)codex(?:-|$))/.test(model.id)) continue
          models.push({ id: model.id, name: model.display_name || model.id })
        }
        if (provider !== 'anthropic' || !has_more || !last_id || models.length >= LIMIT) break
        url.searchParams.set('after_id', last_id)
      }
    }
    return { models }
  }

  async list(provider: CatalogProvider, key?: string): Promise<ModelCatalogView> {
    const [reference, available] = await Promise.all([
      this.prices().then(prices => prices[provider]),
      key ? this.discover(provider, key).catch(() => ({ models: [], problem: 'provider-unavailable' as const })) : undefined,
    ])
    const rates = new Map(reference.map(model => [model.id, model.rates]))
    const source = available && !available.problem ? 'provider' : 'reference'
    const models = source === 'provider' ? available!.models : reference
    const unique = new Map(models.map(model => [model.id, { ...model, rates: rates.get(model.id) }]))
    return {
      models: [...unique.values()].slice(0, LIMIT), source,
      ...(available?.problem ? { problem: available.problem } : {}),
    }
  }
}
