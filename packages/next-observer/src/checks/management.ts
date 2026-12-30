import { isDeepStrictEqual } from 'node:util'
import { basename } from 'node:path'
import { z } from 'zod'
import type { CollectionSchema, RecordStore } from '../storage/record-store.js'
import { deployedSpecs, matchDeployedSpec, MAX_SPEC_BYTES, PLAYWRIGHT_FILE } from './deployed-specs.js'
import { parseCheckCron } from './schedule.js'
import { validateCheck, type Check } from './spec.js'
import type { CheckRunner } from './runner.js'

const name = z.string().min(1).max(80)
const checkSpec = z.record(z.string(), z.unknown())
const uploadSource = z.string().min(1).max(MAX_SPEC_BYTES).refine((value) => Buffer.byteLength(value) <= MAX_SPEC_BYTES)
const config = z.strictObject({
  name, spec: checkSpec.optional(), uploadedSource: uploadSource.optional(), paused: z.boolean().optional(), removed: z.boolean().optional(), cron: z.string().optional(),
})
type CheckConfig = z.infer<typeof config>
/** One test's settings; `position` keeps the order the tests were added in. */
type SettingRow = { [K in keyof CheckConfig]-?: CheckConfig[K] | null } & { position: number }
const SETTINGS: CollectionSchema = {
  key: ['name'],
  fields: { name: 'text', spec: 'json', uploadedSource: 'text', paused: 'boolean', removed: 'boolean', cron: 'text', position: 'integer' },
}

async function readSettings(store: RecordStore) {
  const settings = await store.collection<SettingRow>('check_settings', SETTINGS)
  const rows = await settings.find({ orderBy: [['position', 'asc']] })
  const entries = rows.map(({ position: _, ...row }) => {
    const entry = config.parse(Object.fromEntries(Object.entries(row).filter(([, value]) => value !== null)))
    if (entry.cron) parseCheckCron(entry.cron)
    return entry
  })
  return { settings, rows, entries }
}

const command = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('import'), checks: z.union([checkSpec, z.array(checkSpec).min(1).max(25)]) }),
  z.strictObject({ action: z.literal('import_playwright'), files: z.array(z.strictObject({
    name: z.string().min(1).max(170), sha256: z.string().regex(/^[0-9a-f]{64}$/),
  })).min(1).max(25) }),
  z.strictObject({ action: z.literal('upload_playwright'), filename: z.string().regex(PLAYWRIGHT_FILE),
    source: uploadSource, cron: z.string().max(120).optional() }),
  z.strictObject({ action: z.literal('add_playwright'), spec: z.string().min(1).max(1000) }),
  z.strictObject({ action: z.literal('pause'), name, paused: z.boolean() }),
  z.strictObject({ action: z.literal('schedule'), name, cron: z.string().max(120) }),
  z.strictObject({ action: z.literal('remove'), name }),
])

function importedCheck(spec: Record<string, unknown>, projectChecks: Check[], deployed: ReadonlySet<string>): Check {
  const validated = validateCheck(spec)
  if (validated.playwright) {
    const approved = deployed.has(validated.playwright.spec) || projectChecks.some((check) => check.playwright?.spec === validated.playwright?.spec)
    if (!approved) throw new Error('Deploy the Playwright test or declare it in observe.checks before scheduling it here.')
  } else if (!/^\/(?![/\\])/.test(validated.url) || validated.url.includes('\\') || !['GET', 'HEAD'].includes(validated.method)) {
    throw new Error('Imported HTTP tests use GET or HEAD and a path on the monitored application.')
  }
  return validated
}

export class CheckManagement {
  private entries: CheckConfig[] = []
  private readonly store: RecordStore
  private readonly root: string | undefined

  private constructor(store: RecordStore, root: string | undefined, readonly uploadsEnabled: boolean) {
    this.store = store
    this.root = root
  }

  /** The tests' settings kept in `store`, the database the Client chose. */
  static async open(store: RecordStore, root?: string, uploadsEnabled = false): Promise<CheckManagement> {
    const management = new CheckManagement(store, root, uploadsEnabled)
    await management.load()
    return management
  }

  /** Reads the settings again: another observer on the same database may have changed them. */
  async load(): Promise<void> {
    this.entries = (await readSettings(this.store)).entries
  }

  playwrightSpecs(): string[] {
    return deployedSpecs(this.root)
  }

  checks(projectChecks: Check[], entries = this.entries, deployed?: ReadonlySet<string>): Check[] {
    const overrides = new Map(entries.map((entry) => [entry.name, entry]))
    const combined = new Map(projectChecks.map((check) => [check.name, check]))
    for (const entry of entries) {
      if (!entry.spec || combined.has(entry.name)) continue
      const check = validateCheck(entry.spec)
      if (check.playwright && entry.uploadedSource) {
        check.uploadedSource = entry.uploadedSource
        if (!this.uploadsEnabled) check.paused = true
      } else if (check.playwright) {
        deployed ??= new Set(this.playwrightSpecs())
        if (deployed.has(check.playwright.spec)) check.playwright.exact = true
        else if (!projectChecks.some((base) => base.playwright?.spec === check.playwright?.spec)) check.paused = true
      }
      combined.set(entry.name, check)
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

  /** Reads, checks and writes in one transaction: two observers on one database keep each other's changes. */
  async change(raw: unknown, projectChecks: Check[], runner: CheckRunner): Promise<void> {
    const parsed = command.safeParse(raw)
    if (!parsed.success) throw new Error('Invalid test management request.')
    const { next, configured } = await this.store.transaction(async (store) => {
      const { settings, rows, entries } = await readSettings(store)
      const result = this.next(parsed.data, entries, projectChecks, runner)
      const kept = new Map(rows.map((row) => [row.name, row]))
      let position = rows.reduce((last, row) => Math.max(last, row.position), 0)
      for (const entry of result.next) {
        const row = kept.get(entry.name)
        kept.delete(entry.name)
        const { position: at, ...stored } = row ?? { position: ++position }
        const record = { name: entry.name, spec: entry.spec ?? null, uploadedSource: entry.uploadedSource ?? null, paused: entry.paused ?? null, removed: entry.removed ?? null, cron: entry.cron ?? null }
        if (!row || !isDeepStrictEqual(stored, record)) await settings.put({ ...record, position: at })
      }
      for (const name of kept.keys()) await settings.delete({ name })
      return result
    })
    this.entries = next
    runner.replaceChecks(configured)
  }

  private next(change: z.infer<typeof command>, stored: CheckConfig[], projectChecks: Check[], runner: CheckRunner) {
    const entries = new Map(stored.map((entry) => [entry.name, entry]))
    const current = this.checks(projectChecks, stored)
    const known = new Set(current.map((test) => test.name))
    const imports = change.action === 'upload_playwright' || change.action === 'import' || change.action === 'import_playwright' || change.action === 'add_playwright'
    const deployed = imports ? new Set(this.playwrightSpecs()) : undefined
    if (change.action === 'upload_playwright') {
      if (!this.uploadsEnabled) throw new Error('Enable the isolated Playwright runner before uploading files.')
      if (!runner.baseUrl) throw new Error('Set OBSERVE_APP_URL to enable imported synthetic tests.')
      const suffix = change.filename.match(/\.(spec|test)\.tsx?$/)![0]
      const stem = change.filename.slice(0, -suffix.length)
      const reserved = new Set([...known, ...entries.keys(), ...projectChecks.map(({ name }) => name)])
      for (const path of deployed ?? []) reserved.add(basename(path).replace(/\.(spec|test)\.tsx?$/, ''))
      let index = 1
      let name = stem.slice(0, 80)
      while (reserved.has(name)) {
        const ending = `-${++index}`
        name = stem.slice(0, 80 - ending.length) + ending
      }
      const cron = change.cron?.trim() ? parseCheckCron(change.cron) : undefined
      entries.set(name, { name, spec: { name, playwright: `${name}${suffix}` }, uploadedSource: change.source, ...(cron ? { cron } : {}) })
    } else if (imports && deployed) {
      if (!runner.baseUrl) throw new Error('Set OBSERVE_APP_URL to enable imported synthetic tests.')
      const specs = change.action === 'import' ? (Array.isArray(change.checks) ? change.checks : [change.checks]) : (() => {
        const paths = change.action === 'add_playwright'
          ? [change.spec]
          : change.files.map((file) => matchDeployedSpec(this.root, [...deployed], file))
        const scheduled = new Set(current.flatMap((check) => check.playwright ? [check.playwright.spec] : []))
        return paths.map((playwright) => {
          if (!deployed.has(playwright)) throw new Error('Choose a deployed Playwright test.')
          if (scheduled.has(playwright)) throw new Error(`“${playwright}” is already scheduled.`)
          scheduled.add(playwright)
          return { name: basename(playwright).replace(/\.(spec|test)\.tsx?$/, '').slice(0, 80), playwright }
        })
      })()
      for (const rawSpec of specs as Record<string, unknown>[]) {
        const { cron, ...spec } = rawSpec
        const check = importedCheck(spec, projectChecks, deployed)
        if (known.has(check.name) || projectChecks.some(({ name }) => name === check.name)) throw new Error(`A test named “${check.name}” already exists.`)
        const pattern = cron === undefined ? undefined : parseCheckCron(z.string().parse(cron))
        known.add(check.name)
        entries.set(check.name, { name: check.name, spec, ...(pattern ? { cron: pattern } : {}) })
      }
    } else if (change.action === 'pause' || change.action === 'schedule' || change.action === 'remove') {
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
    const configured = this.checks(projectChecks, next, deployed)
    if (change.action === 'upload_playwright' && next.reduce((bytes, entry) => bytes + Buffer.byteLength(entry.uploadedSource ?? ''), 0) > 8 * MAX_SPEC_BYTES) {
      throw new Error('Uploaded Playwright files can use up to 8 MB total.')
    }
    if (configured.length > 100 && imports) throw new Error('An observer can import up to 100 scheduled tests.')
    return { next, configured }
  }
}
