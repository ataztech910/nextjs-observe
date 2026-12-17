import { randomUUID } from 'node:crypto'
import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { z } from 'zod'
import { parseCheckCron } from './schedule.js'
import { validateCheck, type Check } from './spec.js'
import type { CheckRunner } from './runner.js'

const name = z.string().min(1).max(80)
const checkSpec = z.record(z.string(), z.unknown())
const config = z.strictObject({
  name, spec: checkSpec.optional(), paused: z.boolean().optional(), removed: z.boolean().optional(), cron: z.string().optional(),
})
type CheckConfig = z.infer<typeof config>

const command = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('import'), checks: z.union([checkSpec, z.array(checkSpec).min(1).max(25)]) }),
  z.strictObject({ action: z.literal('pause'), name, paused: z.boolean() }),
  z.strictObject({ action: z.literal('schedule'), name, cron: z.string().max(120) }),
  z.strictObject({ action: z.literal('remove'), name }),
])

function importedCheck(spec: Record<string, unknown>, projectChecks: Check[]): Check {
  const validated = validateCheck(spec)
  if (validated.playwright) {
    const approved = projectChecks.some((check) => check.playwright?.spec === validated.playwright?.spec)
    if (!approved) throw new Error('Declare the Playwright spec in observe.checks before scheduling it here.')
  } else if (!/^\/(?![/\\])/.test(validated.url) || validated.url.includes('\\') || !['GET', 'HEAD'].includes(validated.method)) {
    throw new Error('Imported HTTP tests use GET or HEAD and a path on the monitored application.')
  }
  return validated
}

export class CheckManagement {
  private entries: CheckConfig[] = []
  private readonly file: string

  constructor(file: string) {
    this.file = file
    try {
      this.entries = z.array(config).parse(JSON.parse(readFileSync(file, 'utf8')))
      for (const entry of this.entries) if (entry.cron) parseCheckCron(entry.cron)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }
  }

  checks(projectChecks: Check[], entries = this.entries): Check[] {
    const overrides = new Map(entries.map((entry) => [entry.name, entry]))
    const combined = new Map(projectChecks.map((check) => [check.name, check]))
    for (const entry of entries) {
      if (!entry.spec || combined.has(entry.name)) continue
      const check = validateCheck(entry.spec)
      const unavailable = check.playwright && !projectChecks.some((base) => base.playwright?.spec === check.playwright?.spec)
      combined.set(entry.name, unavailable ? { ...check, paused: true } : check)
    }
    return [...combined.values()].flatMap((check) => {
      const entry = overrides.get(check.name)
      if (entry?.removed) return []
      return [{
        ...check,
        ...(entry?.paused ? { paused: true } : {}),
        ...(entry?.cron ? { cron: entry.cron } : {}),
      }]
    })
  }

  change(raw: unknown, projectChecks: Check[], runner: CheckRunner): void {
    const parsed = command.safeParse(raw)
    if (!parsed.success) throw new Error('Invalid test management request.')
    const change = parsed.data
    const entries = new Map(this.entries.map((entry) => [entry.name, entry]))
    const known = new Set(this.checks(projectChecks).map((test) => test.name))
    if (change.action === 'import') {
      if (!runner.baseUrl) throw new Error('Set OBSERVE_APP_URL to enable imported synthetic tests.')
      for (const rawSpec of Array.isArray(change.checks) ? change.checks : [change.checks]) {
        const { cron, ...spec } = rawSpec
        const check = importedCheck(spec, projectChecks)
        if (known.has(check.name) || projectChecks.some(({ name }) => name === check.name)) throw new Error(`A test named “${check.name}” already exists.`)
        const pattern = cron === undefined ? undefined : parseCheckCron(z.string().parse(cron))
        known.add(check.name)
        entries.set(check.name, { name: check.name, spec, ...(pattern ? { cron: pattern } : {}) })
      }
    } else {
      if (!known.has(change.name)) throw new Error(`No test named “${change.name}”.`)
      const entry = { ...entries.get(change.name), name: change.name }
      if (change.action === 'pause') entry.paused = change.paused
      if (change.action === 'schedule') entry.cron = change.cron.trim() ? parseCheckCron(change.cron) : undefined
      if (change.action === 'remove') {
        if (projectChecks.some(({ name }) => name === change.name)) entries.set(change.name, { name: change.name, removed: true })
        else entries.delete(change.name)
      } else {
        entries.set(change.name, entry)
      }
    }
    const next = [...entries.values()]
    const configured = this.checks(projectChecks, next)
    if (configured.length > 100 && change.action === 'import') throw new Error('An observer can import up to 100 scheduled tests.')
    const temp = `${this.file}.${randomUUID()}.tmp`
    try {
      writeFileSync(temp, JSON.stringify(next, null, 2), { flag: 'wx', mode: 0o600 })
      renameSync(temp, this.file)
    } finally {
      rmSync(temp, { force: true })
    }
    this.entries = next
    runner.replaceChecks(configured)
  }
}
