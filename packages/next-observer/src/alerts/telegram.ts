import { createHash, randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { N8nFailure } from '../settings/n8n-flow-types.js'
import { matches, type MqttMiss } from '../settings/mqtt-subscriber.js'
import type { HeartbeatSeconds } from '../settings/mqtt-types.js'
import type { Anomaly } from '../debug/detector.js'
import type { Collection, CollectionSchema, RecordStore } from '../storage/record-store.js'
import type { AlertCondition, AlertDelivery, AlertRule, AlertRuleInput, AlertSettingsView, AlertSource } from './types.js'
import { AlertError, AlertRules, appName, cooled } from './rules.js'
export { AlertError } from './rules.js'

const botToken = z.string().trim().regex(/^\d{1,20}:[A-Za-z0-9_-]{20,128}$/)
const chatId = z.string().trim().regex(/^(?:-?\d{1,20}|@[A-Za-z][A-Za-z0-9_]{4,31})$/)
const settings = z.strictObject({
  enabled: z.boolean(),
  incidents: z.boolean().optional(),
  external: z.boolean().optional(),
  chatId: z.union([chatId, z.literal('')]),
  botToken: botToken.nullable().optional(),
})
const storedSettings = settings.extend({ rulesMigrated: z.boolean().optional() })
const externalSchema = z.strictObject({
  app: appName.optional(),
  id: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$/),
  title: z.string().trim().min(1).max(160),
  body: z.string().trim().min(1).max(2500),
  traceId: z.string().regex(/^[a-f0-9]{32}$/).optional(),
})
type Settings = z.infer<typeof storedSettings>
type Alert = z.infer<typeof externalSchema> & { source: AlertSource; rule?: string; link?: string }
type GoalCondition = Extract<AlertCondition, { kind: 'goal' }>
type GoalSample = { name: string; sessions: number; converted: number }
const WINDOW_MS = { '1h': 3600_000, '24h': 86_400_000, '7d': 604_800_000 }
type HeartbeatMiss = MqttMiss & { connectionId: string; project: string }
const INTERVALS: Record<HeartbeatSeconds, string> = { 60: '1 min', 300: '5 min', 900: '15 min', 3600: '1 hour', 86400: '24 hours' }
type Outcome = Pick<AlertDelivery, 'status' | 'detail' | 'messageId'>

const MAX_IN_FLIGHT = 4
const HISTORY_LIMIT = 1000
type StoredDelivery = AlertDelivery & { order: number }
const settingsTable: CollectionSchema = { key: ['id'], fields: { id: 'text', settings: 'json' } }
const deliveryTable: CollectionSchema = {
  key: ['id'], indexes: [['order']],
  fields: {
    id: 'text', source: 'text', title: 'text', status: 'text', startedAt: 'integer', completedAt: 'integer', detail: 'text',
    messageId: 'integer', rule: 'text', order: 'real',
  },
}
const TITLES: Partial<Record<Anomaly['type'], string>> = {
  high_error_rate: 'Error rate increased',
  high_latency: 'Slow requests increased',
  no_traffic: 'Traffic stopped',
  data_integrity: 'Data integrity check failed',
  check_failed: 'Synthetic check failed',
}

/** A Context of the `RecordStore` Strategy for the Telegram settings, the delivery history and (through `rules`) the rules. */
export class TelegramAlerts {
  readonly rules: AlertRules
  private closing = false
  private readonly inFlight = new Set<Promise<unknown>>()
  private opened?: Promise<[Collection<{ id: string; settings: Settings }>, Collection<StoredDelivery>]>
  private lastOrder = 0

  constructor(private store: RecordStore, private readonly transport: typeof fetch = fetch) {
    this.rules = new AlertRules(store)
  }

  setStrategy(store: RecordStore): void {
    this.store = store
    this.opened = undefined
    this.rules.setStrategy(store)
  }

  private open() {
    const store = this.store
    this.opened ??= Promise.all([
      store.collection<{ id: string; settings: Settings }>('alert_settings', settingsTable),
      store.collection<StoredDelivery>('alert_deliveries', deliveryTable),
    ]).catch((error) => {
      if (this.store === store) this.opened = undefined
      throw error
    })
    return this.opened
  }

  private async persist(config: Settings) {
    await (await this.open())[0].put({ id: 'telegram', settings: config })
  }

  private async read(): Promise<Settings> {
    const row = await (await this.open())[0].get({ id: 'telegram' })
    return row ? storedSettings.parse(row.settings) : { enabled: false, chatId: '' }
  }

  async view(externalAvailable: boolean): Promise<AlertSettingsView> {
    const { botToken, enabled, chatId } = await this.read()
    const active = (await this.rules.list()).filter(rule => rule.enabled)
    return { enabled, chatId, incidents: active.some(rule => rule.condition.kind === 'incident'),
      external: active.some(rule => rule.condition.kind === 'external'), hasBotToken: Boolean(botToken), externalAvailable }
  }

  async save(raw: unknown, externalAvailable: boolean): Promise<AlertSettingsView> {
    const update = settings.safeParse(raw)
    if (!update.success) throw new AlertError(400, 'Enter a valid Telegram bot token and chat ID.')
    const next = update.data
    if (next.botToken === undefined) next.botToken = (await this.read()).botToken
    if (next.enabled && (!next.botToken || !next.chatId)) throw new AlertError(400, 'Save a bot token and chat ID before enabling delivery.')
    if (next.external && !externalAvailable) throw new AlertError(400, 'Configure an Observer ingest key to enable external alerts.')
    if (next.incidents !== undefined) await this.rules.legacy('incident', next.incidents)
    if (next.external !== undefined) await this.rules.legacy('external', next.external)
    await this.persist({ ...next, incidents: undefined, external: undefined, rulesMigrated: true })
    return await this.view(externalAvailable)
  }

  async history(): Promise<AlertDelivery[]> {
    const rows = await (await this.open())[1].find({ orderBy: [['order', 'desc']], limit: 100 })
    return rows.map(row => this.present(row))
  }

  private present({ order: _order, ...delivery }: StoredDelivery): AlertDelivery {
    return delivery.status === 'sending' && delivery.startedAt < Date.now() - 15_000
      ? { ...delivery, status: 'unconfirmed', detail: 'Observer did not record a Telegram response.' } : delivery
  }

  private async delivery(id: string): Promise<AlertDelivery> {
    return this.present((await (await this.open())[1].get({ id }))!)
  }

  /** Resolves once the delivery is recorded; Telegram may still be answering. */
  private async sendInBackground(alert: Alert, origin: string, config: Settings, skip?: string, claim?: () => Promise<boolean>) {
    try {
      const { done } = await this.start(alert, origin, config, skip, claim)
      void done.catch(() => console.warn('[next-observer] could not record an alert'))
    } catch {
      console.warn('[next-observer] could not record an alert')
    }
  }

  async incident(anomaly: Anomaly, origin: string): Promise<void> {
    const config = await this.read()
    if (!config.enabled || this.closing) return
    const scope = anomaly.subject ?? anomaly.operations[0]
    const now = Date.now()
    const rule = (await this.rules.entries()).find(entry => {
      const match = entry.condition
      return entry.enabled && match.kind === 'incident' && (!match.event || match.event === anomaly.type)
        && (!match.severity || match.severity === 'warning' || anomaly.severity === 'critical')
        && (!match.service || (anomaly.subject ? anomaly.subject.service === match.service : anomaly.operations.some(op => op.service === match.service)))
        && cooled(entry, now)
    })
    if (!rule || await this.exists('incident', anomaly.id) || !await this.rules.fire(rule, now)) return
    const body = [
      anomaly.severity.toUpperCase(),
      anomaly.check?.name ?? [scope?.service, scope?.operation].filter(Boolean).join(' · '),
      anomaly.check?.reason,
    ].filter(Boolean).join('\n').slice(0, 2500)
    await this.sendInBackground({
      id: anomaly.id, source: 'incident', title: TITLES[anomaly.type] ?? 'Observer incident', body,
      traceId: anomaly.check?.traceId ?? anomaly.integrityFailures?.[0]?.traceId, rule: rule.name,
    }, origin, config)
  }

  async external(raw: unknown, origin: string): Promise<AlertDelivery> {
    const data = externalSchema.safeParse(raw)
    if (!data.success) throw new AlertError(400, 'Invalid external alert event.')
    const config = await this.read()
    const { app, id } = data.data
    // Keep old, unscoped event IDs compatible while isolating ID spaces of named apps.
    const eventId = app ? `${app}/${id}` : id
    if (await this.exists('external', eventId)) return this.delivery('external:' + eventId)
    const rules = (await this.rules.entries()).filter(rule => rule.condition.kind === 'external')
    if (!rules.length) throw new AlertError(403, 'Create an external alert rule in Observer.')
    const now = Date.now()
    const matched = rules.filter(rule => rule.condition.kind === 'external' && rule.enabled && (!rule.condition.app || rule.condition.app === app))
    const rule = matched.find(entry => cooled(entry, now))
    const event = { ...data.data, id: eventId, source: 'external' as const, rule: rule?.name ?? matched[0]?.name }
    if (!rule) return this.send(event, origin, config, matched.length ? 'Alert rule is in cooldown.' : 'No active alert rule matched this event.')
    return this.send(event, origin, config, undefined, () => this.rules.fire(rule, now))
  }

  async flowFailure(failure: N8nFailure, origin: string): Promise<void> {
    const config = await this.read()
    const matches = (await this.rules.entries()).filter(rule => {
      const match = rule.condition
      return rule.enabled && match.kind === 'flow' && match.sourceId === failure.sourceId &&
        (!match.workflowId || match.workflowId === failure.workflowId) && failure.failedAt >= rule.enabledAt
    })
    if (!matches.length) return
    const id = createHash('sha256').update(JSON.stringify([failure.sourceId, failure.url, failure.runId])).digest('hex')
    if (await this.exists('flow', id)) return
    const now = Date.now()
    const rule = matches.find(candidate => cooled(candidate, now))
    const link = `/flows/${encodeURIComponent(failure.sourceId)}/runs/${encodeURIComponent(failure.runId)}`
    await this.send({
      id, source: 'flow', link, title: `Workflow failed · ${failure.name}`.slice(0, 160),
      body: `${failure.project} · run #${failure.runId}`.slice(0, 2500), rule: (rule ?? matches[0]).name,
    }, origin, config, rule ? undefined : 'Alert rule is in cooldown.', rule && (() => this.rules.fire(rule, now)))
  }

  /** One message per silence: a topic and its last live message. Waits for the next check when deliveries pile up. */
  async heartbeatMisses(misses: HeartbeatMiss[], origin: string): Promise<void> {
    const config = await this.read()
    if (!config.enabled || !misses.length) return
    // Read once: `fire` re-checks the cooldown in the store, so a stale copy only costs a skipped delivery.
    const entries = await this.rules.entries()
    for (const miss of misses) {
      if (this.closing || this.inFlight.size >= MAX_IN_FLIGHT) return
      const matched = entries.filter(rule => {
        const match = rule.condition
        return rule.enabled && match.kind === 'heartbeat' && match.connectionId === miss.connectionId && (!match.filter || matches(match.filter, miss.topic))
      })
      if (!matched.length) continue
      const id = createHash('sha256').update(JSON.stringify([miss.connectionId, miss.topic, miss.liveAt ?? 'never'])).digest('hex')
      if (await this.exists('heartbeat', id)) continue
      const now = Date.now()
      const rule = matched.find(candidate => cooled(candidate, now))
      const last = miss.liveAt === null ? 'no live message since Observer subscribed'
        : `last live message ${new Date(miss.liveAt).toISOString().slice(0, 16).replace('T', ' ')} UTC`
      await this.sendInBackground({
        id, source: 'heartbeat', link: '/settings?section=integrations', title: `Heartbeat missed · ${miss.topic}`.slice(0, 160),
        body: `${miss.project} · expected every ${INTERVALS[miss.expectedSeconds]} · ${last}`.slice(0, 2500), rule: (rule ?? matched[0]).name,
      }, origin, config, rule ? undefined : 'Alert rule is in cooldown.', rule && (() => this.rules.fire(rule, now)))
    }
  }

  async evaluateGoals(origin: string, sample: (condition: GoalCondition, from: number, to: number) => GoalSample | undefined | Promise<GoalSample | undefined>, now = Date.now()): Promise<void> {
    const config = await this.read()
    if (!config.enabled || this.closing) return
    for (const rule of await this.rules.entries()) {
      if (this.inFlight.size >= MAX_IN_FLIGHT) break
      const condition = rule.condition
      if (!rule.enabled || condition.kind !== 'goal') continue
      try {
        const measurement = await sample(condition, now - WINDOW_MS[condition.window], now)
        if (!measurement || measurement.sessions < condition.minVisits) continue
        if (condition.metric === 'conversion' && measurement.sessions === 0) continue
        const value = condition.metric === 'converted' ? measurement.converted : 100 * measurement.converted / measurement.sessions
        if (value >= condition.below) {
          if (rule.breached) await this.rules.recover(rule.id)
          continue
        }
        if (rule.breached || !cooled(rule, now) || !await this.rules.fire(rule, now, true)) continue
        const unit = condition.metric === 'conversion' ? '%' : ' conversions'
        await this.sendInBackground({
          id: randomUUID(), source: 'goal', title: rule.name,
          body: `${measurement.name}: ${Number(value.toFixed(2))}${unit} over the last ${condition.window}. Threshold: ${condition.below}${unit}. ${measurement.sessions} visits.`,
          rule: rule.name, link: '/goals/' + condition.goalId,
        }, origin, config)
      } catch {
        console.warn('[next-observer] could not evaluate a goal alert')
      }
    }
  }

  changeRules(raw: unknown, validate: (rule: AlertRuleInput) => void): Promise<AlertRule[]> {
    return this.rules.change(raw, validate)
  }

  private async exists(source: AlertSource, id: string): Promise<boolean> {
    return Boolean(await (await this.open())[1].get({ id: `${source}:${id}` }))
  }

  async test(origin: string): Promise<AlertDelivery> {
    return this.send({ id: randomUUID(), source: 'test', title: 'Observer test alert', body: 'This message verifies your Telegram destination.' }, origin, await this.read())
  }

  private async send(alert: Alert, origin: string, config: Settings, skip?: string, claim?: () => Promise<boolean>): Promise<AlertDelivery> {
    return (await this.start(alert, origin, config, skip, claim)).done
  }

  /**
   * Records the delivery and starts it; `done` settles with its outcome. Of the observers on one database, only the one
   * whose insert wins sends; with `claim` (the rule's `fire`) it asks for the rule only then, and skips if it is taken.
   */
  private async start(alert: Alert, origin: string, config: Settings, skip?: string, claim?: () => Promise<boolean>): Promise<{ done: Promise<AlertDelivery> }> {
    if (this.closing) throw new AlertError(503, 'Observer is shutting down.')
    const id = `${alert.source}:${alert.id}`
    const configured = Boolean(config.botToken && config.chatId)
    const enabled = alert.source === 'test' || config.enabled
    const status = skip || !enabled || !configured ? 'skipped' : this.inFlight.size >= MAX_IN_FLIGHT ? 'failed' : 'sending'
    // The slot is taken before the first await, so a burst cannot pass the limit while its inserts are pending.
    let release = () => {}
    const slot = status === 'sending' ? new Promise<void>(resolve => { release = resolve }) : undefined
    if (slot) this.inFlight.add(slot)
    const free = () => { if (slot) this.inFlight.delete(slot); release() }
    try {
      const now = Date.now()
      const detail = skip ?? (!configured ? 'Save a bot token and chat ID.' : !enabled ? 'Telegram delivery is disabled.'
        : status === 'failed' ? 'Other deliveries are in progress. Try again shortly.' : null)
      const [, deliveries] = await this.open()
      this.lastOrder = Math.max(now, this.lastOrder + 0.001)
      const record: StoredDelivery = {
        id, source: alert.source, title: alert.title, status, startedAt: now, completedAt: status === 'sending' ? null : now,
        detail, messageId: null, rule: alert.rule ?? null, order: this.lastOrder,
      }
      if (!await deliveries.insert(record)) {
        free()
        return { done: this.delivery(id) }
      }
      // Housekeeping: the next delivery trims again, so a failure here does not stop this one.
      await this.trim(deliveries, now).catch(() => console.warn('[next-observer] could not trim the alert history'))
      // A claim that fails takes its record with it, so the next check retries the alert.
      const claimed = status !== 'sending' || !claim || await claim().catch(async (error: unknown) => {
        await deliveries.delete({ id })
        throw error
      })
      if (!claimed) {
        await deliveries.update({ id }, { status: 'skipped', completedAt: Date.now(), detail: 'Alert rule is in cooldown.' })
        free()
        return { done: this.delivery(id) }
      }
      if (status !== 'sending') return { done: this.delivery(id) }
      const text = [
        alert.title, alert.body, new URL(alert.link ?? '/chat', origin).href,
        alert.traceId && /^[a-f0-9]{32}$/.test(alert.traceId) ? new URL('/traces/' + alert.traceId, origin).href : undefined,
      ].filter(Boolean).join('\n')
      const done = this.deliver(config.botToken!, config.chatId, text).then(async (result) => {
        await deliveries.update({ id }, { status: result.status, completedAt: Date.now(), detail: result.detail, messageId: result.messageId })
        return this.delivery(id)
      }).finally(free)
      return { done }
    } catch (error) {
      free()
      throw error
    }
  }

  /** Keeps the newest deliveries; one past the limit that is still `sending` and young stays for its sender to update. */
  private async trim(deliveries: Collection<StoredDelivery>, now: number) {
    for (const old of await deliveries.find({ orderBy: [['order', 'desc']], offset: HISTORY_LIMIT })) {
      if (old.status !== 'sending' || old.startedAt < now - 15_000) await deliveries.delete({ id: old.id })
    }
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
