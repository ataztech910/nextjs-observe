export type AiSettingsView = {
  provider: 'environment' | 'mock' | 'gemini' | 'anthropic' | 'openai' | 'kitana'
  model: string
  hasKey: boolean
  rates?: { input: number; output: number; cached?: number }
}
export type UsageScope = 'investigations' | 'boards' | 'applications'

export interface UsageRow {
  id: string
  reference: string
  scope: UsageScope
  question: string
  started: number
  input: number
  output: number
  tokens: number
  usd: number
  calls: number
  measured: number
  priced: number
  app?: string | null
  traceId?: string | null
  estimated?: 0 | 1
}
export interface UsageReport {
  rows: UsageRow[]
  apps: string[]
  totals: Omit<UsageRow, 'id' | 'reference' | 'scope' | 'question' | 'started' | 'app' | 'traceId' | 'estimated'> & { questions: number }
}

export interface TelemetrySettingsView {
  active: 'sqlite' | 'postgres' | 'clickhouse'
  configured: boolean
  busy: boolean
  canMigrate: boolean
  sqliteAvailable: boolean
  /** Set when the environment chooses the telemetry database: the settings page cannot switch it then. */
  fixedBy?: 'OBSERVE_STORAGE' | 'OBSERVE_TELEMETRY_STORAGE'
}

export type CatalogProvider = Extract<AiSettingsView['provider'], 'gemini' | 'anthropic' | 'openai'>
export interface ModelOption {
  id: string
  name: string
  rates?: NonNullable<AiSettingsView['rates']>
}
export interface ModelCatalogView {
  models: ModelOption[]
  source: 'provider' | 'reference'
  problem?: 'key-rejected' | 'provider-unavailable'
}
