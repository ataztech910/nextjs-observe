export type AlertSource = 'incident' | 'external' | 'test'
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
}

export interface AlertSettingsView {
  enabled: boolean
  incidents: boolean
  external: boolean
  externalAvailable: boolean
  chatId: string
  hasBotToken: boolean
}
