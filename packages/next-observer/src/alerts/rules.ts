import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'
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
type RuleRow = { id: string; body: string; fired_at: number | null; breached: number; enabled_at: number }

export class AlertRules {
  constructor(private readonly db: DatabaseSync) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS alert_rules (
        id TEXT PRIMARY KEY, body TEXT NOT NULL, fired_at INTEGER, breached INTEGER NOT NULL DEFAULT 0, enabled_at INTEGER NOT NULL DEFAULT 0
      );
    `)
    if (!db.prepare('PRAGMA table_info(alert_rules)').all().some(column => column.name === 'enabled_at')) {
      db.exec('ALTER TABLE alert_rules ADD COLUMN enabled_at INTEGER NOT NULL DEFAULT 0')
    }
  }

  private read(row: RuleRow): AlertRule & { firedAt: number | null; breached: boolean; enabledAt: number } {
    return { ...ruleSchema.parse(JSON.parse(row.body)), id: row.id, firedAt: row.fired_at, breached: Boolean(row.breached), enabledAt: row.enabled_at }
  }

  entries() {
    return this.db.prepare('SELECT id, body, fired_at, breached, enabled_at FROM alert_rules ORDER BY rowid').all()
      .map(row => this.read(row as RuleRow))
  }

  list(): AlertRule[] {
    return this.entries().map(({ firedAt: _, breached: _breached, enabledAt: _enabledAt, ...rule }) => rule)
  }

  legacy(kind: 'incident' | 'external', enabled: boolean) {
    if (!enabled) {
      this.db.prepare('DELETE FROM alert_rules WHERE id = ?').run('legacy-' + kind)
      return
    }
    const rule: AlertRuleInput = {
      name: kind === 'incident' ? 'Observer incidents' : 'External events',
      enabled: true, cooldownMinutes: 0, condition: { kind },
    }
    this.db.prepare('INSERT OR IGNORE INTO alert_rules (id, body) VALUES (?, ?)').run('legacy-' + kind, JSON.stringify(rule))
  }

  change(raw: unknown, validate: (rule: AlertRuleInput) => void = () => {}): AlertRule[] {
    const parsed = command.safeParse(raw)
    if (!parsed.success) throw new AlertError(400, 'Enter a valid alert rule and threshold.')
    const change = parsed.data
    if (change.action === 'create') {
      validate(change.rule)
      if (this.entries().length >= 50) throw new AlertError(409, 'This Observer already has 50 alert rules.')
      this.db.prepare('INSERT INTO alert_rules (id, body, enabled_at) VALUES (?, ?, ?)').run(randomUUID(), JSON.stringify(change.rule), Date.now())
      return this.list()
    }
    const row = this.db.prepare('SELECT id, body, fired_at, breached, enabled_at FROM alert_rules WHERE id = ?').get(change.id)
    if (!row) throw new AlertError(404, 'Alert rule not found.')
    if (change.action === 'delete') this.db.prepare('DELETE FROM alert_rules WHERE id = ?').run(change.id)
    else {
      const current = ruleSchema.parse(JSON.parse(String(row.body)))
      const next = change.action === 'update' ? change.rule : { ...current, enabled: change.enabled }
      if (next.enabled) validate(next)
      const changed = JSON.stringify(current.condition) !== JSON.stringify(next.condition)
      this.db.prepare('UPDATE alert_rules SET body = ?, fired_at = ?, breached = ?, enabled_at = ? WHERE id = ?')
        .run(JSON.stringify(next), changed ? null : row.fired_at, changed || current.enabled !== next.enabled ? 0 : row.breached, changed || current.enabled !== next.enabled ? Date.now() : row.enabled_at, change.id)
    }
    return this.list()
  }

  fired(id: string, now: number, breached = false) {
    this.db.prepare('UPDATE alert_rules SET fired_at = ?, breached = ? WHERE id = ?').run(now, Number(breached), id)
  }

  recover(id: string) {
    this.db.prepare('UPDATE alert_rules SET breached = 0 WHERE id = ?').run(id)
  }
}

export function cooled(rule: { firedAt: number | null; cooldownMinutes: number }, now: number): boolean {
  return rule.firedAt === null || now - rule.firedAt >= rule.cooldownMinutes * 60_000
}
