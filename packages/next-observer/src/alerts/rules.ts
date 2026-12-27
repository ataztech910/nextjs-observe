import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { Collection, CollectionSchema, RecordStore, Where } from '../storage/record-store.js'
import { INCIDENT_TYPES, type AlertRule, type AlertRuleInput } from './types.js'

export class AlertError extends Error {
  constructor(readonly status: number, message: string) { super(message) }
}

export const appName = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/)
const ruleSchema = z.strictObject({
  name: z.string().trim().min(1).max(100),
  enabled: z.boolean(),
  cooldownMinutes: z.number().int().min(0).max(1440),
  condition: z.discriminatedUnion('kind', [
    z.strictObject({
      kind: z.literal('incident'), event: z.enum(INCIDENT_TYPES).optional(),
      severity: z.enum(['warning', 'critical']).optional(),
      service: z.string().trim().min(1).max(120).optional(),
    }),
    z.strictObject({ kind: z.literal('external'), app: appName.optional() }),
    z.strictObject({ kind: z.literal('flow'), sourceId: z.uuid(), workflowId: z.string().min(1).max(128).optional() }),
    z.strictObject({ kind: z.literal('heartbeat'), connectionId: z.uuid(), filter: z.string().min(1).max(512).optional() }),
    z.strictObject({
      kind: z.literal('goal'), goalId: z.string().regex(/^[a-f0-9]{16}$/),
      window: z.enum(['1h', '24h', '7d']), metric: z.enum(['converted', 'conversion']),
      below: z.number().finite().min(0).max(1_000_000), minVisits: z.number().int().min(0).max(1_000_000),
    }).refine(c => c.metric === 'converted' ? Number.isInteger(c.below) : c.below <= 100),
  ]),
})
const command = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('create'), rule: ruleSchema }),
  z.strictObject({ action: z.literal('update'), id: z.string().max(80), rule: ruleSchema }),
  z.strictObject({ action: z.literal('setEnabled'), id: z.string().max(80), enabled: z.boolean() }),
  z.strictObject({ action: z.literal('delete'), id: z.string().max(80) }),
])
type Stored = { id: string; rule: AlertRuleInput; firedAt: number | null; breached: boolean; enabledAt: number; createdAt: number }
export type RuleEntry = AlertRule & { firedAt: number | null; breached: boolean; enabledAt: number }

const ruleTable: CollectionSchema = {
  key: ['id'], indexes: [['createdAt']],
  fields: { id: 'text', rule: 'json', firedAt: 'integer', breached: 'boolean', enabledAt: 'integer', createdAt: 'integer' },
}
const collection = (store: RecordStore) => store.collection<Stored>('alert_rules', ruleTable)

/** A Context of the `RecordStore` Strategy for the alert rules, shared by every observer on one database. */
export class AlertRules {
  private opened?: Promise<Collection<Stored>>

  constructor(private store: RecordStore) {}

  setStrategy(store: RecordStore): void {
    this.store = store
    this.opened = undefined
  }

  private open(): Promise<Collection<Stored>> {
    const store = this.store
    this.opened ??= collection(store).catch((error) => {
      if (this.store === store) this.opened = undefined
      throw error
    })
    return this.opened
  }

  private read({ id, rule, firedAt, breached, enabledAt }: Stored): RuleEntry {
    return { ...ruleSchema.parse(rule), id, firedAt, breached, enabledAt }
  }

  async entries(): Promise<RuleEntry[]> {
    return (await (await this.open()).find({ orderBy: [['createdAt', 'asc'], ['id', 'asc']] })).map(row => this.read(row))
  }

  async list(): Promise<AlertRule[]> {
    return (await this.entries()).map(({ firedAt: _, breached: _breached, enabledAt: _enabledAt, ...rule }) => rule)
  }

  async legacy(kind: 'incident' | 'external', enabled: boolean) {
    const rules = await this.open()
    if (!enabled) {
      await rules.delete({ id: 'legacy-' + kind })
      return
    }
    const rule: AlertRuleInput = {
      name: kind === 'incident' ? 'Observer incidents' : 'External events',
      enabled: true, cooldownMinutes: 0, condition: { kind },
    }
    await rules.insert({ id: 'legacy-' + kind, rule, firedAt: null, breached: false, enabledAt: 0, createdAt: Date.now() })
  }

  async change(raw: unknown, validate: (rule: AlertRuleInput) => void = () => {}): Promise<AlertRule[]> {
    const parsed = command.safeParse(raw)
    if (!parsed.success) throw new AlertError(400, 'Enter a valid alert rule and threshold.')
    const change = parsed.data
    await this.store.transaction(async (store) => {
      const rules = await collection(store)
      const now = Date.now()
      if (change.action === 'create') {
        validate(change.rule)
        if ((await rules.find({ limit: 50 })).length >= 50) throw new AlertError(409, 'This Observer already has 50 alert rules.')
        await rules.insert({ id: randomUUID(), rule: change.rule, firedAt: null, breached: false, enabledAt: now, createdAt: now })
        return
      }
      const row = await rules.get({ id: change.id })
      if (!row) throw new AlertError(404, 'Alert rule not found.')
      if (change.action === 'delete') {
        await rules.delete({ id: change.id })
        return
      }
      const current = ruleSchema.parse(row.rule)
      const next = change.action === 'update' ? change.rule : { ...current, enabled: change.enabled }
      if (next.enabled) validate(next)
      const changed = JSON.stringify(current.condition) !== JSON.stringify(next.condition)
      const restarted = changed || current.enabled !== next.enabled
      await rules.update({ id: change.id }, {
        rule: next, firedAt: changed ? null : row.firedAt, breached: restarted ? false : row.breached, enabledAt: restarted ? now : row.enabledAt,
      })
    })
    return this.list()
  }

  /**
   * Marks the rule fired, only while it is still due: never fired, or fired at least its cooldown ago, and with
   * `breached` not breached yet. False: another observer fired it first.
   */
  async fire(rule: { id: string; cooldownMinutes: number }, now: number, breached = false): Promise<boolean> {
    const rules = await this.open()
    const unbreached: Where = breached ? { breached: false } : {}
    const patch = { firedAt: now, breached }
    return await rules.update({ id: rule.id, firedAt: { isNull: true }, ...unbreached }, patch) > 0
      || await rules.update({ id: rule.id, firedAt: { lte: now - rule.cooldownMinutes * 60_000 }, ...unbreached }, patch) > 0
  }

  async recover(id: string) {
    await (await this.open()).update({ id }, { breached: false })
  }
}

export function cooled(rule: { firedAt: number | null; cooldownMinutes: number }, now: number): boolean {
  return rule.firedAt === null || now - rule.firedAt >= rule.cooldownMinutes * 60_000
}
