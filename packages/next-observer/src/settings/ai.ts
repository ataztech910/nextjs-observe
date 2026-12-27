import { AsyncLocalStorage } from 'node:async_hooks'
import { randomUUID } from 'node:crypto'
import type { LlmResponse } from '@google/adk'
import { z } from 'zod'
import type { AiSettingsView, UsageReport, UsageRow, UsageScope } from './types.js'
import { catalogInput, ModelCatalog } from './model-catalog.js'
import type { Env } from '../agents/model.js'
import type { Collection, CollectionSchema, RecordStore, Where } from '../storage/record-store.js'

const rate = z.number().finite().min(0).max(1_000_000)
const settingsInput = z.object({
  provider: z.enum(['environment', 'mock', 'gemini', 'anthropic', 'openai', 'kitana']),
  model: z.string().trim().max(120),
  key: z.string().trim().min(1).max(4096).optional(),
  rates: z.object({ input: rate, output: rate, cached: rate.optional() }).optional(),
}).strict().refine(value => ['environment', 'mock'].includes(value.provider) || value.model.length > 0)

const safeCount = z.number().int().min(0).max(1_000_000_000)
const usageName = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,159}$/)
const appUsageEvent = z.strictObject({
  id: usageName, app: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/),
  operation: usageName, started: z.number().int().min(0).max(8_640_000_000_000_000),
  calls: z.number().int().min(1).max(10_000),
  input: safeCount, output: safeCount,
  usd: rate.optional(), estimated: z.boolean(),
  traceId: z.string().regex(/^[0-9a-f]{32}$/).optional(),
})

type Input = z.infer<typeof settingsInput>
type Rates = NonNullable<Input['rates']>
export class SettingsError extends Error {
  constructor(public readonly status: number, message: string) { super(message) }
}

// The collections keep the names and fields of the former SQLite tables. A table from before 0.3.72 (without `app`,
// `trace_id`, `estimated`) is not migrated: there are no installations to carry over.
const settingsSchema: CollectionSchema = { key: ['id'], fields: { id: 'integer', value: 'json' } }
const usageSchema: CollectionSchema = {
  key: ['id'],
  fields: {
    id: 'text', reference: 'text', scope: 'text', question: 'text', started: 'integer', input: 'integer', output: 'integer',
    tokens: 'integer', usd: 'real', calls: 'integer', measured: 'integer', priced: 'integer', app: 'text', trace_id: 'text',
    estimated: 'integer',
  },
  indexes: [['started'], ['scope', 'reference', 'started'], ['app', 'started']],
}
type SavedSettings = { id: number; value: unknown }
type Counters = Pick<UsageRow, 'input' | 'output' | 'tokens' | 'usd' | 'calls' | 'measured' | 'priced'>
type UsageRecord = Omit<UsageRow, 'traceId' | 'app' | 'estimated'> & { app: string | null; trace_id: string | null; estimated: number }
type Collections = { settings: Collection<SavedSettings>; turns: Collection<UsageRecord> }
const counterFields = ['input', 'output', 'tokens', 'usd', 'calls', 'measured', 'priced'] as const

/** A Context of the `RecordStore` Strategy: the AI model settings and the usage report. */
export class AiSettings {
  private collections?: Promise<Collections>

  constructor(private store: RecordStore, private readonly env: Env, private readonly catalog = new ModelCatalog()) {}

  setStrategy(store: RecordStore): void {
    this.store = store
    this.collections = undefined
  }

  private open(): Promise<Collections> {
    const store = this.store
    this.collections ??= Promise.all([
      store.collection<SavedSettings>('ai_settings', settingsSchema),
      store.collection<UsageRecord>('ai_usage_turns', usageSchema),
    ]).then(([settings, turns]) => ({ settings, turns }), (error) => {
      if (this.store === store) this.collections = undefined
      throw error
    })
    return this.collections
  }

  private async read(): Promise<Input> {
    const row = await (await this.open()).settings.get({ id: 1 })
    return row ? settingsInput.parse(row.value) : { provider: 'environment', model: '' }
  }

  async view(): Promise<AiSettingsView> {
    const { key, ...view } = await this.read()
    return { ...view, hasKey: Boolean(key || this.environmentKey(view.provider)) }
  }

  async modelCatalog(raw: unknown) {
    const result = catalogInput.safeParse(raw)
    if (!result.success) throw new SettingsError(400, 'Choose an API provider and enter a valid key.')
    const { provider, key } = result.data
    const saved = await this.read()
    return this.catalog.list(provider, key || (saved.provider === provider ? saved.key : undefined) || this.environmentKey(provider))
  }

  /** The model environment of the saved settings. */
  async currentEnv(): Promise<Env> {
    return this.modelEnv(await this.read())
  }

  modelEnv(input: Input): Env {
    const rates = input.rates
    const base = { ...this.env, OBSERVE_UI_RATES: rates ? JSON.stringify(rates) : undefined }
    if (input.provider === 'environment') return base
    if (input.provider === 'mock') return { ...base, OBSERVE_AI: 'mock' }
    const key = input.key || this.environmentKey(input.provider)
    if (input.provider === 'gemini') return { ...base, OBSERVE_AI: 'real', OBSERVE_UI_GEMINI: 'on', GEMINI_API_KEY: key, GEMINI_MODEL: input.model }
    if (input.provider === 'kitana') return { ...base, OBSERVE_AI: 'real', GEMINI_API_KEY: undefined, OBSERVE_KITANA_MODEL: input.model }
    return {
      ...base, OBSERVE_AI: 'real', GEMINI_API_KEY: undefined, OBSERVE_KITANA_PROVIDERS: 'api-key',
      OBSERVE_KITANA_MODEL: input.model, OBSERVE_KITANA_API_MODEL: input.model,
      OBSERVE_UI_ANTHROPIC_KEY: input.provider === 'anthropic' ? key : '',
      OBSERVE_UI_OPENAI_KEY: input.provider === 'openai' ? key : '',
    }
  }

  private environmentKey(provider: Input['provider']): string | undefined {
    if (provider === 'gemini') return this.env.GEMINI_API_KEY
    if (provider === 'anthropic') return this.env.ANTHROPIC_API_KEY
    if (provider === 'openai') return this.env.OPENAI_API_KEY
  }

  private saving = false
  async save(raw: unknown, activate: (env: Env) => Promise<() => void>): Promise<AiSettingsView> {
    if (this.saving) throw new SettingsError(409, 'Another settings update is in progress.')
    const result = settingsInput.safeParse(raw)
    if (!result.success) throw new SettingsError(400, 'Enter a provider, its model and valid rates.')
    const data = result.data
    const previous = await this.read()
    if (!data.key && previous.provider === data.provider) data.key = previous.key
    if (['gemini', 'openai', 'anthropic'].includes(data.provider) && !(data.key || this.environmentKey(data.provider))) {
      throw new SettingsError(400, 'Enter an API key for this provider.')
    }
    if (['mock', 'environment', 'kitana'].includes(data.provider)) delete data.key
    this.saving = true
    try {
      const commit = await activate(this.modelEnv(data)).catch(() => { throw new SettingsError(422, 'Could not initialize the selected AI model.') })
      await (await this.open()).settings.put({ id: 1, value: data })
      commit()
      return this.view()
    } finally { this.saving = false }
  }

  /** Runs one question; the usage of its model calls is written before an async `task` settles. */
  run<T>(scope: UsageScope, reference: string, question: string, task: () => T): T {
    const turn = { turns: () => this.open().then(open => open.turns), scope, reference, question, id: randomUUID(), started: Date.now(), writes: new Set<Promise<void>>() }
    const result = usageContext.run(turn, task)
    if (!(result instanceof Promise)) return result
    return result.finally(async () => { while (turn.writes.size) await Promise.all(turn.writes) }) as T
  }

  async ingest(raw: unknown): Promise<{ stored: boolean }> {
    const input = appUsageEvent.safeParse(raw)
    if (!input.success || input.data.started > Date.now() + 300_000) throw new SettingsError(400, 'Invalid application AI usage event.')
    const { id, app, operation, started, input: inputTokens, output, usd, estimated, calls, traceId } = input.data
    const stored = await (await this.open()).turns.insert({
      id: `app:${app}:${id}`, reference: id, scope: 'applications', question: operation, started, input: inputTokens, output,
      tokens: inputTokens + output, usd: usd ?? 0, calls, measured: calls, priced: usd === undefined ? 0 : calls, app,
      trace_id: traceId ?? null, estimated: Number(estimated),
    })
    return { stored }
  }

  async report(days: number, scope?: UsageScope, reference?: string, app?: string): Promise<UsageReport> {
    const since = Date.now() - days * 86_400_000
    const where: Where = { started: { gte: since }, ...(scope ? { scope } : {}), ...(reference ? { reference } : {}), ...(app ? { app } : {}) }
    const { turns } = await this.open()
    const rows = (await turns.find({ where, orderBy: [['started', 'desc']], limit: 100 }))
      .map(({ trace_id, ...row }) => ({ ...row, traceId: trace_id }))
    const [sums] = await turns.aggregate({
      where, aggregate: { questions: { count: true }, ...Object.fromEntries(counterFields.map(field => [field, { sum: field }])) },
    })
    const totals = Object.fromEntries(Object.entries(sums).map(([field, value]) => [field, Number(value ?? 0)]))
    const apps = (await turns.aggregate({
      where: { app: { isNull: false }, started: { gte: since } }, groupBy: ['app'], orderBy: [['app', 'asc']], limit: 200,
      aggregate: { records: { count: true } },
    })).map(row => String(row.app))
    return { rows, totals, apps } as unknown as UsageReport
  }
}

type Turn = Pick<UsageRow, 'id' | 'reference' | 'scope' | 'question' | 'started'> & { turns: () => Promise<Collection<UsageRecord>>; writes: Set<Promise<void>> }
const usageContext = new AsyncLocalStorage<Turn>()

export function recordCall(metadata: LlmResponse['usageMetadata'], rates?: Rates) {
  const turn = usageContext.getStore()
  if (!turn) return
  const input = metadata?.promptTokenCount
  const output = metadata?.candidatesTokenCount
  const billableOutput = (output ?? 0) + (metadata?.thoughtsTokenCount ?? 0)
  const cached = Math.min(metadata?.cachedContentTokenCount ?? 0, input ?? 0)
  const tokens = metadata?.totalTokenCount ?? (input ?? 0) + billableOutput
  const measured = Number(input !== undefined || output !== undefined || metadata?.totalTokenCount !== undefined)
  const priced = Number(Boolean(rates && input !== undefined && output !== undefined && (cached === 0 || rates.cached !== undefined)))
  const usd = rates && priced ? ((input! - cached) * rates.input + cached * (rates.cached ?? 0) + billableOutput * rates.output) / 1_000_000 : 0
  const counters: Counters = { input: input ?? 0, output: billableOutput, tokens, usd, calls: 1, measured, priced }
  // The first call of a turn inserts it, the next ones add to its counters: both are atomic in every Concrete Strategy.
  const write = (async () => {
    const turns = await turn.turns()
    const { id, reference, scope, question, started } = turn
    if (await turns.insert({ id, reference, scope, question, started, ...counters, app: null, trace_id: null, estimated: 0 })) return
    await turns.increment({ id }, counters)
  })().catch(error => console.warn('[next-observer] could not save AI usage', (error as Error).message))
  turn.writes.add(write)
  void write.finally(() => turn.writes.delete(write))
}

export function usageRates(env: Env): Rates | undefined {
  if (!env.OBSERVE_UI_RATES) return undefined
  try { return settingsInput.shape.rates.parse(JSON.parse(env.OBSERVE_UI_RATES)) }
  catch { return undefined }
}
