import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'
import type { Anomaly } from '../debug/detector.js'
import type { AlertDelivery, AlertSettingsView, AlertSource } from './types.js'

const botToken = z.string().trim().regex(/^\d{1,20}:[A-Za-z0-9_-]{20,128}$/)
const chatId = z.string().trim().regex(/^(?:-?\d{1,20}|@[A-Za-z][A-Za-z0-9_]{4,31})$/)
const settings = z.strictObject({
  enabled: z.boolean(),
  incidents: z.boolean(),
  external: z.boolean(),
  chatId: z.union([chatId, z.literal('')]),
  botToken: botToken.nullable().optional(),
})
const externalSchema = z.strictObject({
  id: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$/),
  title: z.string().trim().min(1).max(160),
  body: z.string().trim().min(1).max(2500),
  traceId: z.string().regex(/^[a-f0-9]{32}$/).optional(),
})
type Settings = z.infer<typeof settings>
type Alert = z.infer<typeof externalSchema> & { source: AlertSource }
type Outcome = Pick<AlertDelivery, 'status' | 'detail' | 'messageId'>

const MAX_IN_FLIGHT = 4
const SELECT_DELIVERY = 'id, source, title, status, started_at AS startedAt, completed_at AS completedAt, detail, message_id AS messageId'
const TITLES: Partial<Record<Anomaly['type'], string>> = {
  high_error_rate: 'Error rate increased',
  high_latency: 'Slow requests increased',
  no_traffic: 'Traffic stopped',
  data_integrity: 'Data integrity check failed',
  check_failed: 'Synthetic check failed',
}

export class AlertError extends Error {
  constructor(readonly status: number, message: string) { super(message) }
}

export class TelegramAlerts {
  private closing = false
  private readonly inFlight = new Set<Promise<AlertDelivery>>()

  constructor(private readonly db: DatabaseSync, private readonly transport: typeof fetch = fetch) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS alert_settings (id INTEGER PRIMARY KEY CHECK(id = 1), value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS alert_deliveries (
        id TEXT PRIMARY KEY, source TEXT NOT NULL, title TEXT NOT NULL, status TEXT NOT NULL,
        started_at INTEGER NOT NULL, completed_at INTEGER, detail TEXT, message_id INTEGER
      );
      CREATE INDEX IF NOT EXISTS alert_deliveries_recent ON alert_deliveries(started_at DESC, id);
    `)
  }

  private read(): Settings {
    const row = this.db.prepare('SELECT value FROM alert_settings WHERE id = 1').get()
    return row ? settings.parse(JSON.parse(String(row.value))) : { enabled: false, incidents: false, external: false, chatId: '' }
  }

  view(externalAvailable: boolean): AlertSettingsView {
    const { botToken, ...view } = this.read()
    return { ...view, hasBotToken: Boolean(botToken), externalAvailable }
  }

  save(raw: unknown, externalAvailable: boolean): AlertSettingsView {
    const update = settings.safeParse(raw)
    if (!update.success) throw new AlertError(400, 'Enter a valid Telegram bot token and chat ID.')
    const next = update.data
    if (next.botToken === undefined) next.botToken = this.read().botToken
    if (next.enabled && (!next.botToken || !next.chatId)) throw new AlertError(400, 'Save a bot token and chat ID before enabling delivery.')
    if (next.external && !externalAvailable) throw new AlertError(400, 'Configure an Observer ingest key to enable external alerts.')
    this.db.prepare('INSERT OR REPLACE INTO alert_settings (id, value) VALUES (1, ?)').run(JSON.stringify(next))
    return this.view(externalAvailable)
  }

  history(): AlertDelivery[] {
    const rows = this.db.prepare(`SELECT ${SELECT_DELIVERY} FROM alert_deliveries ORDER BY started_at DESC, rowid DESC LIMIT 100`).all()
    const cutoff = Date.now() - 15_000
    return rows.map(row => {
      const delivery = row as unknown as AlertDelivery
      return delivery.status === 'sending' && delivery.startedAt < cutoff
        ? { ...delivery, status: 'unconfirmed', detail: 'Observer did not record a Telegram response.' } : delivery
    })
  }

  private delivery(id: string): AlertDelivery {
    return this.db.prepare(`SELECT ${SELECT_DELIVERY} FROM alert_deliveries WHERE id = ?`).get(id) as unknown as AlertDelivery
  }

  incident(anomaly: Anomaly, origin: string): void {
    const config = this.read()
    if (!config.enabled || !config.incidents || this.closing) return
    const [operation] = anomaly.operations
    const scope = anomaly.subject ?? operation
    const title = TITLES[anomaly.type] ?? 'Observer incident'
    const body = [
      anomaly.severity.toUpperCase(),
      anomaly.check?.name ?? [scope?.service, scope?.operation].filter(Boolean).join(' · '),
      anomaly.check?.reason,
    ].filter(Boolean).join('\n').slice(0, 2500)
    const traceId = anomaly.check?.traceId ?? anomaly.integrityFailures?.[0]?.traceId
    void this.send({ id: anomaly.id, source: 'incident', title, body, traceId }, origin, config).catch(() => {
      console.warn('[next-observer] could not record an incident alert')
    })
  }

  external(raw: unknown, origin: string): Promise<AlertDelivery> {
    const data = externalSchema.safeParse(raw)
    if (!data.success) throw new AlertError(400, 'Invalid external alert event.')
    const config = this.read()
    if (!config.external) throw new AlertError(403, 'External alerts are disabled.')
    return this.send({ ...data.data, source: 'external' }, origin, config)
  }

  test(origin: string): Promise<AlertDelivery> {
    return this.send({ id: randomUUID(), source: 'test', title: 'Observer test alert', body: 'This message verifies your Telegram destination.' }, origin, this.read())
  }

  private async send(alert: Alert, origin: string, config: Settings): Promise<AlertDelivery> {
    if (this.closing) throw new AlertError(503, 'Observer is shutting down.')
    const id = `${alert.source}:${alert.id}`
    const configured = Boolean(config.botToken && config.chatId)
    const enabled = alert.source === 'test' || config.enabled
    const status = !enabled || !configured ? 'skipped' : this.inFlight.size >= MAX_IN_FLIGHT ? 'failed' : 'sending'
    const now = Date.now()
    const detail = !configured ? 'Save a bot token and chat ID.' : !enabled ? 'Telegram delivery is disabled.'
      : status === 'failed' ? 'Other deliveries are in progress. Try again shortly.' : null
    const inserted = this.db.prepare(`
      INSERT INTO alert_deliveries(id, source, title, status, started_at, completed_at, detail)
      VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING
    `).run(id, alert.source, alert.title, status, now, status === 'sending' ? null : now, detail)
    if (!inserted.changes) return this.delivery(id)
    this.db.prepare(`DELETE FROM alert_deliveries WHERE (status <> 'sending' OR started_at < ?)
      AND id IN (SELECT id FROM alert_deliveries ORDER BY started_at DESC, rowid DESC LIMIT -1 OFFSET 1000)`).run(now - 15_000)
    if (status !== 'sending') return this.delivery(id)
    const text = [
      alert.title, alert.body, new URL('/chat', origin).href,
      alert.traceId && /^[a-f0-9]{32}$/.test(alert.traceId) ? new URL('/traces/' + alert.traceId, origin).href : undefined,
    ].filter(Boolean).join('\n')
    const task = this.deliver(config.botToken!, config.chatId, text).then(result => {
      this.db.prepare('UPDATE alert_deliveries SET status = ?, completed_at = ?, detail = ?, message_id = ? WHERE id = ?')
        .run(result.status, Date.now(), result.detail, result.messageId, id)
      return this.delivery(id)
    }).finally(() => this.inFlight.delete(task))
    this.inFlight.add(task)
    return task
  }

  private async deliver(token: string, chat: string, text: string): Promise<Outcome> {
    try {
      const response = await this.transport(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(8000),
        body: JSON.stringify({ chat_id: chat, text, link_preview_options: { is_disabled: true } }),
      })
      const json = await response.json().catch(() => null) as { ok?: boolean; result?: { message_id?: number }; error_code?: number } | null
      if (response.ok && json?.ok && Number.isSafeInteger(json.result?.message_id)) {
        return { status: 'sent', detail: null, messageId: json.result!.message_id! }
      }
      switch (json?.error_code ?? response.status) {
        case 401: return { status: 'failed', detail: 'Telegram rejected the bot token.', messageId: null }
        case 400:
        case 403: return { status: 'failed', detail: 'Telegram rejected the chat or the bot cannot post there.', messageId: null }
        case 429: return { status: 'failed', detail: 'Telegram rate limited this delivery.', messageId: null }
        default: return { status: 'unconfirmed', detail: 'Telegram did not confirm delivery.', messageId: null }
      }
    } catch {
      return { status: 'unconfirmed', detail: 'Observer could not confirm delivery with Telegram.', messageId: null }
    }
  }

  async close() {
    this.closing = true
    await Promise.allSettled(this.inFlight)
  }
}
