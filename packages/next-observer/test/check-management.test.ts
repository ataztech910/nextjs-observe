import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CheckManagement } from '../src/checks/management.js'
import { CheckRunner } from '../src/checks/runner.js'
import { validateCheck } from '../src/checks/spec.js'
import { SqliteRecordStore } from '../src/storage/sqlite-record-store.js'

let directory: string | undefined
let runner: CheckRunner | undefined
let store: SqliteRecordStore | undefined
afterEach(async () => {
  runner?.stop()
  runner = undefined
  await store?.close()
  store = undefined
  if (directory) rmSync(directory, { recursive: true, force: true })
  directory = undefined
  vi.useRealTimers()
})

async function setup() {
  directory = mkdtempSync(join(tmpdir(), 'observe-tests-'))
  const file = SqliteRecordStore.open(join(directory, 'traces.sqlite'))
  store = file
  const management = await CheckManagement.open(file, directory)
  const project = [validateCheck({ name: 'Existing', url: '/health', everySeconds: 30 })]
  const fetch = vi.fn<typeof globalThis.fetch>().mockImplementation(async () => new Response('ok'))
  runner = new CheckRunner({ checks: management.checks(project), baseUrl: 'http://example.test', fetch, firstDelayMs: 100 })
  return { file, management, project, runner, fetch }
}

describe('synthetic test management', () => {
  it('imports definitions, persists cron and pause, and removes file checks across reloads', async () => {
    const { management, project, runner, file } = await setup()
    const change = (action: unknown) => management.change(action, project, runner)
    await change({ action: 'import', checks: { name: 'Imported', url: '/catalog', cron: '*/15 * * * *' } })
    await change({ action: 'schedule', name: 'Existing', cron: '0 8 * * MON-FRI' })
    await change({ action: 'pause', name: 'Imported', paused: true })
    expect(runner.runNow('Imported')).toMatchObject({ started: false, reason: 'this check is paused' })
    expect((await CheckManagement.open(file)).checks(project)).toMatchObject([
      { name: 'Existing', cron: '0 8 * * MON-FRI' }, { name: 'Imported', cron: '*/15 * * * *', paused: true },
    ])
    await change({ action: 'schedule', name: 'Existing', cron: '' })
    expect(runner.list()[0].cron).toBeUndefined()
    await change({ action: 'remove', name: 'Existing' })
    expect((await CheckManagement.open(file)).checks(project).map(({ name }) => name)).toEqual(['Imported'])
  })

  it('keeps the changes two observers make on one database', async () => {
    const { management, project, runner, file } = await setup()
    const other = await CheckManagement.open(file, directory)
    await management.change({ action: 'import', checks: { name: 'From A', url: '/a' } }, project, runner)
    await other.change({ action: 'import', checks: { name: 'From B', url: '/b' } }, project, runner)
    await management.change({ action: 'pause', name: 'From B', paused: true }, project, runner)
    expect((await CheckManagement.open(file)).checks(project)).toMatchObject([
      { name: 'Existing' }, { name: 'From A' }, { name: 'From B', paused: true },
    ])
  })

  it('reschedules at UTC boundaries and pauses only the selected check', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-18T07:59:50Z'))
    const { management, project, runner, fetch } = await setup()
    runner.start()
    await management.change({ action: 'schedule', name: 'Existing', cron: '0 8 * * *' }, project, runner)
    expect(runner.list()[0].nextRunMs).toBe(Date.parse('2026-12-18T08:00:00Z'))
    await vi.advanceTimersByTimeAsync(9_000)
    expect(fetch).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1_000)
    expect(fetch).toHaveBeenCalledTimes(1)
    await management.change({ action: 'pause', name: 'Existing', paused: true }, project, runner)
    expect(runner.list()[0]).toMatchObject({ paused: true, history: [{ ok: true }] })
    await vi.advanceTimersByTimeAsync(25 * 60 * 60 * 1000)
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('matches uploaded TypeScript by content and adds only a deployed test', async () => {
    const { management, project, runner, file } = await setup()
    const root = directory!
    mkdirSync(join(root, 'e2e'))
    const text = '// deployed Playwright smoke test'
    writeFileSync(join(root, 'e2e', 'flow.spec.ts'), text)
    writeFileSync(join(root, 'e2e', '._flow.spec.ts'), 'AppleDouble metadata')
    symlinkSync(join(root, 'e2e', 'flow.spec.ts'), join(root, 'e2e', 'alias.spec.ts'))
    expect(management.playwrightSpecs()).toEqual(['e2e/flow.spec.ts'])
    const change = (action: unknown) => management.change(action, project, runner)
    await expect(change({ action: 'import_playwright', files: [{ name: 'flow.spec.ts', sha256: '0'.repeat(64) }] })).rejects.toThrow('does not match')
    await expect(change({ action: 'add_playwright', spec: '../flow.spec.ts' })).rejects.toThrow('Choose a deployed')
    expect(runner.list()).toHaveLength(1)
    await change({ action: 'import_playwright', files: [{ name: 'flow.spec.ts', sha256: createHash('sha256').update(text).digest('hex') }] })
    expect(runner.list().at(-1)).toMatchObject({ name: 'flow', playwright: { spec: 'e2e/flow.spec.ts', exact: true } })
    await expect(change({ action: 'add_playwright', spec: 'e2e/flow.spec.ts' })).rejects.toThrow('already scheduled')
    expect((await CheckManagement.open(file, root)).checks(project)).toHaveLength(2)
  })

  it('schedules standalone uploads, gives collisions a new name, and keeps source private', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-04-04T10:59:58Z'))
    const { management: disabled, project, runner, file } = await setup()
    const root = directory!
    mkdirSync(join(root, 'e2e'))
    writeFileSync(join(root, 'e2e', 'flow.spec.ts'), '// in the project')
    const management = await CheckManagement.open(file, root, true)
    const source = '// uploaded source'
    const upload = { action: 'upload_playwright', filename: 'flow.spec.ts', source, cron: '0 * * * *' }
    await expect(disabled.change(upload, project, runner)).rejects.toThrow('isolated Playwright runner')
    await expect(management.change({ ...upload, filename: '../flow.spec.ts' }, project, runner)).rejects.toThrow('Invalid test')
    await expect(management.change({ ...upload, cron: '60 * * * *' }, project, runner)).rejects.toThrow('Invalid cron')

    const calls: string[] = []
    const scheduled = new CheckRunner({
      checks: project, root, baseUrl: 'http://example.test', env: { OBSERVE_PLAYWRIGHT_UPLOADS: 'on' },
      fetch: async () => new Response('ok'),
      spawnPlaywright: async (run) => {
        expect(run.command).toBe('docker')
        expect(run.args).toContain('--read-only')
        expect(run.args.some((arg) => arg.includes('flow-2.spec.ts'))).toBe(true)
        calls.push(run.input!)
        return { code: 0, stdout: JSON.stringify({ suites: [{ title: 'suite', specs: [{
          title: 'check', tests: [{ results: [{ status: 'passed' }] }],
        }] }] }), stderr: '', timedOut: false }
      },
    })
    scheduled.start()
    try {
      await management.change(upload, project, scheduled)
      expect(scheduled.list().at(-1)).toMatchObject({ name: 'flow-2', cron: '0 * * * *', playwright: { spec: 'flow-2.spec.ts' } })
      expect(JSON.stringify(scheduled.list())).not.toContain(source)
      expect((await CheckManagement.open(file, root, true)).checks(project).at(-1)?.uploadedSource).toBe(source)
      expect((await CheckManagement.open(file, root)).checks(project).at(-1)?.paused).toBe(true)
      await vi.advanceTimersByTimeAsync(2200)
      expect(calls).toEqual([source])
      expect(scheduled.list().at(-1)?.last?.ok).toBe(true)
      await management.change({ ...upload, source: '// second upload' }, project, scheduled)
      expect(scheduled.list().at(-1)?.name).toBe('flow-3')
      await management.change({ action: 'remove', name: 'flow-2' }, project, scheduled)
      expect((await CheckManagement.open(file, root, true)).checks(project).map(({ name }) => name)).toEqual(['Existing', 'flow-3'])
    } finally {
      scheduled.stop()
    }
  })

  it('rejects invalid schedules and unapproved imports without applying a partial batch', async () => {
    const { management, project, runner, file } = await setup()
    const change = (action: unknown) => management.change(action, project, runner)
    await expect(change({ action: 'schedule', name: 'Existing', cron: '61 1 * * *' })).rejects.toThrow('Invalid cron')
    await expect(change({ action: 'import', checks: [
      { name: 'Good', url: '/health' }, { name: 'Outside application', url: 'https://other.example/health' },
    ] })).rejects.toThrow('path on the monitored application')
    await expect(change({ action: 'import', checks: { name: 'Browser', playwright: 'e2e/example.spec.ts' } })).rejects.toThrow('before scheduling it here')
    expect(runner.list().map(({ name }) => name)).toEqual(['Existing'])
    expect((await CheckManagement.open(file)).checks(project).map(({ name }) => name)).toEqual(['Existing'])
  })
})
