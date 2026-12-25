export type AlertSource = 'incident' | 'external' | 'goal' | 'flow' | 'heartbeat' | 'test'
export type DeliveryStatus = 'sending' | 'sent' | 'failed' | 'unconfirmed' | 'skipped'

export interface AlertDelivery {
  id: string
  source: AlertSource
  title: string
  status: DeliveryStatus
  startedAt: number
  completedAt: number | null
  detail: string | null
  messageId: number | null
  rule: string | null
}

export interface AlertSettingsView {
  enabled: boolean
  incidents: boolean
  external: boolean
  externalAvailable: boolean
  chatId: string
  hasBotToken: boolean
}

export const INCIDENT_TYPES = ['high_error_rate', 'high_latency', 'no_traffic', 'data_integrity', 'check_failed'] as const
export type AlertWindow = '1h' | '24h' | '7d'
export type AlertCondition =
  | { kind: 'incident'; event?: typeof INCIDENT_TYPES[number]; severity?: 'warning' | 'critical'; service?: string }
  | { kind: 'external'; app?: string }
  | { kind: 'flow'; sourceId: string; workflowId?: string }
  /** A topic under one watched filter of an MQTT connection (any watched filter when omitted) missed its heartbeat. */
  | { kind: 'heartbeat'; connectionId: string; filter?: string }
  | { kind: 'goal'; goalId: string; window: AlertWindow; metric: 'converted' | 'conversion'; below: number; minVisits: number }
export interface AlertRuleInput {
  name: string
  enabled: boolean
  cooldownMinutes: number
  condition: AlertCondition
}
export interface AlertRule extends AlertRuleInput {
  id: string
}
