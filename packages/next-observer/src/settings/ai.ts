import { DatabaseSync } from 'node:sqlite'
import { AsyncLocalStorage } from 'node:async_hooks'
import { randomUUID } from 'node:crypto'
import type { LlmResponse } from '@google/adk'
import { z } from 'zod'
import type { AiSettingsView, UsageReport, UsageRow, UsageScope } from './types.js'
import { catalogInput, ModelCatalog } from './model-catalog.js'
import type { Env } from '../agents/model.js'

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

export class AiSettings {
  constructor(private readonly db: DatabaseSync, private readonly env: Env, private readonly catalog = new ModelCatalog()) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS ai_settings (id INTEGER PRIMARY KEY CHECK(id = 1), value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS ai_usage_turns (
        id TEXT PRIMARY KEY, reference TEXT NOT NULL, scope TEXT NOT NULL, question TEXT NOT NULL,
        started INTEGER NOT NULL, input INTEGER NOT NULL DEFAULT 0, output INTEGER NOT NULL DEFAULT 0,
        tokens INTEGER NOT NULL DEFAULT 0, usd REAL NOT NULL DEFAULT 0,
        calls INTEGER NOT NULL DEFAULT 0, measured INTEGER NOT NULL DEFAULT 0, priced INTEGER NOT NULL DEFAULT 0,
        app TEXT, trace_id TEXT, estimated INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX IF NOT EXISTS ai_usage_start ON ai_usage_turns(started DESC);
      CREATE INDEX IF NOT EXISTS ai_usage_scope ON ai_usage_turns(scope, reference, started DESC);
    `)
    const columns = new Set(db.prepare('PRAGMA table_info(ai_usage_turns)').all().map(row => row.name))
    if (!columns.has('app')) db.exec('ALTER TABLE ai_usage_turns ADD COLUMN app TEXT')
    if (!columns.has('trace_id')) db.exec('ALTER TABLE ai_usage_turns ADD COLUMN trace_id TEXT')
    if (!columns.has('estimated')) db.exec('ALTER TABLE ai_usage_turns ADD COLUMN estimated INTEGER NOT NULL DEFAULT 0')
    db.exec('CREATE INDEX IF NOT EXISTS ai_usage_app ON ai_usage_turns(app, started DESC)')

  }

  private read(): Input {
    const row = this.db.prepare('SELECT value FROM ai_settings WHERE id = 1').get()
    return row ? settingsInput.parse(JSON.parse(String(row.value))) : { provider: 'environment', model: '' }
  }

  view(): AiSettingsView {
    const { key, ...view } = this.read()
    return { ...view, hasKey: Boolean(key || this.environmentKey(view.provider)) }
  }

  modelCatalog(raw: unknown) {
    const result = catalogInput.safeParse(raw)
    if (!result.success) throw new SettingsError(400, 'Choose an API provider and enter a valid key.')
    const { provider, key } = result.data
    const saved = this.read()
    return this.catalog.list(provider, key || (saved.provider === provider ? saved.key : undefined) || this.environmentKey(provider))
  }

  modelEnv(input = this.read()): Env {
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
    const previous = this.read()
    if (!data.key && previous.provider === data.provider) data.key = previous.key
    if (['gemini', 'openai', 'anthropic'].includes(data.provider) && !(data.key || this.environmentKey(data.provider))) {
      throw new SettingsError(400, 'Enter an API key for this provider.')
    }
    if (['mock', 'environment', 'kitana'].includes(data.provider)) delete data.key
    this.saving = true
    try {
      const commit = await activate(this.modelEnv(data)).catch(() => { throw new SettingsError(422, 'Could not initialize the selected AI model.') })
      this.db.prepare('INSERT OR REPLACE INTO ai_settings (id, value) VALUES (1, ?)').run(JSON.stringify(data))
      commit()
      return this.view()
    } finally { this.saving = false }
  }

  run<T>(scope: UsageScope, reference: string, question: string, task: () => T): T {
    return usageContext.run({ db: this.db, scope, reference, question, id: randomUUID(), started: Date.now() }, task)
  }

  ingest(raw: unknown): { stored: boolean } {
    const input = appUsageEvent.safeParse(raw)
    if (!input.success || input.data.started > Date.now() + 300_000) throw new SettingsError(400, 'Invalid application AI usage event.')
    const { id, app, operation, started, input: inputTokens, output, usd, estimated, calls, traceId } = input.data
    const saved = this.db.prepare(`
      INSERT INTO ai_usage_turns (id, reference, scope, question, started, input, output, tokens, usd, calls, measured, priced, app, trace_id, estimated)
      VALUES (?, ?, 'applications', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO NOTHING
    `).run(`app:${app}:${id}`, id, operation, started, inputTokens, output, inputTokens + output,
      usd ?? 0, calls, calls, usd === undefined ? 0 : calls, app, traceId ?? null, Number(estimated))
    return { stored: Boolean(saved.changes) }
  }

  report(days: number, scope?: UsageScope, reference?: string, app?: string): UsageReport {
    const since = Date.now() - days * 86_400_000
    const where = 'started >= ? AND (? IS NULL OR scope = ?) AND (? IS NULL OR reference = ?) AND (? IS NULL OR app = ?)'
    const values = [since, scope ?? null, scope ?? null, reference ?? null, reference ?? null, app ?? null, app ?? null]
    const rows = this.db.prepare(`SELECT id, reference, scope, question, started, input, output, tokens, usd,
      calls, measured, priced, app, trace_id AS traceId, estimated FROM ai_usage_turns
      WHERE ${where} ORDER BY started DESC LIMIT 100`).all(...values)
    const totals = this.db.prepare(`SELECT count(*) AS questions, ${['input', 'output', 'tokens', 'usd', 'calls', 'measured', 'priced'].map(column => `coalesce(sum(${column}), 0) AS ${column}`).join(', ')} FROM ai_usage_turns WHERE ${where}`).get(...values)
    const apps = this.db.prepare('SELECT DISTINCT app FROM ai_usage_turns WHERE app IS NOT NULL AND started >= ? ORDER BY app LIMIT 200')
      .all(since).map(row => String(row.app))
    return { rows, totals, apps } as unknown as UsageReport
  }
}

const usageContext = new AsyncLocalStorage<Pick<UsageRow, 'id' | 'reference' | 'scope' | 'question' | 'started'> & { db: DatabaseSync }>()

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
  try {
    turn.db.prepare(`
      INSERT INTO ai_usage_turns (id, reference, scope, question, started, input, output, tokens, usd, calls, measured, priced)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
      ON CONFLICT(id) DO UPDATE SET input = input + excluded.input, output = output + excluded.output,
        tokens = tokens + excluded.tokens, usd = usd + excluded.usd, calls = calls + 1,
        measured = measured + excluded.measured, priced = priced + excluded.priced
    `).run(turn.id, turn.reference, turn.scope, turn.question, turn.started, input ?? 0, billableOutput, tokens, usd, measured, priced)
  } catch (error) {
    console.warn('[next-observer] could not save AI usage', (error as Error).message)
  }
}

export function usageRates(env: Env): Rates | undefined {
  if (!env.OBSERVE_UI_RATES) return undefined
  try { return settingsInput.shape.rates.parse(JSON.parse(env.OBSERVE_UI_RATES)) }
  catch { return undefined }
}
