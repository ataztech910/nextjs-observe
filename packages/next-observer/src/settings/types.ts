export type AiSettingsView = {
  provider: 'environment' | 'mock' | 'gemini' | 'anthropic' | 'openai' | 'kitana'
  model: string
  hasKey: boolean
  rates?: { input: number; output: number; cached?: number }
}
export type UsageScope = 'investigations' | 'boards'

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
}
export interface UsageReport {
  rows: UsageRow[]
  totals: Omit<UsageRow, 'id' | 'reference' | 'scope' | 'question' | 'started'> & { questions: number }
}

export interface TelemetrySettingsView {
  active: 'sqlite' | 'postgres' | 'clickhouse'
  configured: boolean
  busy: boolean
  canMigrate: boolean
  sqliteAvailable: boolean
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
