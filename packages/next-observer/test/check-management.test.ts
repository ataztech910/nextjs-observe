import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CheckManagement } from '../src/checks/management.js'
import { CheckRunner } from '../src/checks/runner.js'
import { validateCheck } from '../src/checks/spec.js'

let directory: string | undefined
let runner: CheckRunner | undefined
afterEach(() => {
  runner?.stop()
  runner = undefined
  if (directory) rmSync(directory, { recursive: true, force: true })
  directory = undefined
  vi.useRealTimers()
})

function setup() {
  directory = mkdtempSync(join(tmpdir(), 'observe-tests-'))
  const file = join(directory, 'management.json')
  const management = new CheckManagement(file, directory)
  const project = [validateCheck({ name: 'Existing', url: '/health', everySeconds: 30 })]
  const fetch = vi.fn<typeof globalThis.fetch>().mockImplementation(async () => new Response('ok'))
  runner = new CheckRunner({ checks: management.checks(project), baseUrl: 'http://example.test', fetch, firstDelayMs: 100 })
  return { file, management, project, runner, fetch }
}

describe('synthetic test management', () => {
  it('imports definitions, persists cron and pause, and removes file checks across reloads', () => {
    const { management, project, runner, file } = setup()
    const change = (action: unknown) => management.change(action, project, runner)
    change({ action: 'import', checks: { name: 'Imported', url: '/catalog', cron: '*/15 * * * *' } })
    change({ action: 'schedule', name: 'Existing', cron: '0 8 * * MON-FRI' })
    change({ action: 'pause', name: 'Imported', paused: true })
    expect(runner.runNow('Imported')).toMatchObject({ started: false, reason: 'this check is paused' })
    expect(new CheckManagement(file).checks(project)).toMatchObject([
      { name: 'Existing', cron: '0 8 * * MON-FRI' }, { name: 'Imported', cron: '*/15 * * * *', paused: true },
    ])
    change({ action: 'schedule', name: 'Existing', cron: '' })
    expect(runner.list()[0].cron).toBeUndefined()
    change({ action: 'remove', name: 'Existing' })
    expect(new CheckManagement(file).checks(project).map(({ name }) => name)).toEqual(['Imported'])
  })

  it('reschedules at UTC boundaries and pauses only the selected check', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-18T07:59:50Z'))
    const { management, project, runner, fetch } = setup()
    runner.start()
    management.change({ action: 'schedule', name: 'Existing', cron: '0 8 * * *' }, project, runner)
    expect(runner.list()[0].nextRunMs).toBe(Date.parse('2026-12-18T08:00:00Z'))
    await vi.advanceTimersByTimeAsync(9_000)
    expect(fetch).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1_000)
    expect(fetch).toHaveBeenCalledTimes(1)
    management.change({ action: 'pause', name: 'Existing', paused: true }, project, runner)
    expect(runner.list()[0]).toMatchObject({ paused: true, history: [{ ok: true }] })
    await vi.advanceTimersByTimeAsync(25 * 60 * 60 * 1000)
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('matches uploaded TypeScript by content and adds only a deployed test', () => {
    const { management, project, runner, file } = setup()
    const root = directory!
    mkdirSync(join(root, 'e2e'))
    const text = '// deployed Playwright smoke test'
    writeFileSync(join(root, 'e2e', 'flow.spec.ts'), text)
    writeFileSync(join(root, 'e2e', '._flow.spec.ts'), 'AppleDouble metadata')
    symlinkSync(join(root, 'e2e', 'flow.spec.ts'), join(root, 'e2e', 'alias.spec.ts'))
    expect(management.playwrightSpecs()).toEqual(['e2e/flow.spec.ts'])
    const change = (action: unknown) => management.change(action, project, runner)
    expect(() => change({ action: 'import_playwright', files: [{ name: 'flow.spec.ts', sha256: '0'.repeat(64) }] })).toThrow('does not match')
    expect(() => change({ action: 'add_playwright', spec: '../flow.spec.ts' })).toThrow('Choose a deployed')
    expect(runner.list()).toHaveLength(1)
    change({ action: 'import_playwright', files: [{ name: 'flow.spec.ts', sha256: createHash('sha256').update(text).digest('hex') }] })
    expect(runner.list().at(-1)).toMatchObject({ name: 'flow', playwright: { spec: 'e2e/flow.spec.ts', exact: true } })
    expect(() => change({ action: 'add_playwright', spec: 'e2e/flow.spec.ts' })).toThrow('already scheduled')
    expect(new CheckManagement(file, root).checks(project)).toHaveLength(2)
  })

  it('schedules standalone uploads, gives collisions a new name, and keeps source private', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-04-04T10:59:58Z'))
    const { management: disabled, project, runner, file } = setup()
    const root = directory!
    mkdirSync(join(root, 'e2e'))
    writeFileSync(join(root, 'e2e', 'flow.spec.ts'), '// in the project')
    const management = new CheckManagement(file, root, true)
    const source = '// uploaded source'
    const upload = { action: 'upload_playwright', filename: 'flow.spec.ts', source, cron: '0 * * * *' }
    expect(() => disabled.change(upload, project, runner)).toThrow('isolated Playwright runner')
    expect(() => management.change({ ...upload, filename: '../flow.spec.ts' }, project, runner)).toThrow('Invalid test')
    expect(() => management.change({ ...upload, cron: '60 * * * *' }, project, runner)).toThrow('Invalid cron')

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
      management.change(upload, project, scheduled)
      expect(scheduled.list().at(-1)).toMatchObject({ name: 'flow-2', cron: '0 * * * *', playwright: { spec: 'flow-2.spec.ts' } })
      expect(JSON.stringify(scheduled.list())).not.toContain(source)
      expect(new CheckManagement(file, root, true).checks(project).at(-1)?.uploadedSource).toBe(source)
      expect(new CheckManagement(file, root).checks(project).at(-1)?.paused).toBe(true)
      await vi.advanceTimersByTimeAsync(2200)
      expect(calls).toEqual([source])
      expect(scheduled.list().at(-1)?.last?.ok).toBe(true)
      management.change({ ...upload, source: '// second upload' }, project, scheduled)
      expect(scheduled.list().at(-1)?.name).toBe('flow-3')
      management.change({ action: 'remove', name: 'flow-2' }, project, scheduled)
      expect(new CheckManagement(file, root, true).checks(project).map(({ name }) => name)).toEqual(['Existing', 'flow-3'])
    } finally {
      scheduled.stop()
    }
  })

  it('rejects invalid schedules and unapproved imports without applying a partial batch', () => {
    const { management, project, runner } = setup()
    const change = (action: unknown) => management.change(action, project, runner)
    expect(() => change({ action: 'schedule', name: 'Existing', cron: '61 1 * * *' })).toThrow('Invalid cron')
    expect(() => change({ action: 'import', checks: [
      { name: 'Good', url: '/health' }, { name: 'Outside application', url: 'https://other.example/health' },
    ] })).toThrow('path on the monitored application')
    expect(() => change({ action: 'import', checks: { name: 'Browser', playwright: 'e2e/example.spec.ts' } })).toThrow('before scheduling it here')
    expect(runner.list().map(({ name }) => name)).toEqual(['Existing'])
  })
})
