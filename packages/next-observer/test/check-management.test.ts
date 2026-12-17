import { mkdtempSync, rmSync } from 'node:fs'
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
  const management = new CheckManagement(file)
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

  it('rejects invalid schedules and unapproved imports without applying a partial batch', () => {
    const { management, project, runner } = setup()
    const change = (action: unknown) => management.change(action, project, runner)
    expect(() => change({ action: 'schedule', name: 'Existing', cron: '61 1 * * *' })).toThrow('Invalid cron')
    expect(() => change({ action: 'import', checks: [
      { name: 'Good', url: '/health' }, { name: 'Outside application', url: 'https://other.example/health' },
    ] })).toThrow('path on the monitored application')
    expect(() => change({ action: 'import', checks: { name: 'Browser', playwright: 'e2e/example.spec.ts' } })).toThrow('Declare the Playwright spec')
    expect(runner.list().map(({ name }) => name)).toEqual(['Existing'])
  })
})
