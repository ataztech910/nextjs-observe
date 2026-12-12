import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { parseReport, playwrightCommand, spawnPlaywright, type PlaywrightInvocation, type PlaywrightRun } from '../src/checks/playwright.js'
import { CHECK_HEADER, CheckRunner, type CheckResult } from '../src/checks/runner.js'
import { validateCheck } from '../src/checks/spec.js'
import { checkFailureQuestion, whereToLook } from '../src/checks/words.js'
import { startCollector } from '../src/collector/server.js'

/** An app root with a Playwright binary in place (never run: the tests pass a fake spawn). */
function appRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'observe-pw-'))
  mkdirSync(join(root, 'node_modules', '.bin'), { recursive: true })
  const bin = join(root, 'node_modules', '.bin', 'playwright')
  writeFileSync(bin, '#!/bin/sh\nexit 0\n')
  chmodSync(bin, 0o755)
  return root
}

const roots: string[] = []
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

function report(tests: { title: string; status: 'passed' | 'failed' | 'timedOut' | 'skipped'; error?: string; flaky?: boolean; attachment?: string }[]) {
  return JSON.stringify({
    suites: [{
      title: 'home.spec.ts', file: 'home.spec.ts', specs: [],
      suites: [{
        title: 'home page',
        specs: tests.map((t) => ({
          title: t.title,
          tests: [{
            projectName: 'chromium',
            status: t.status === 'skipped' ? 'skipped' : t.flaky ? 'flaky' : t.status === 'passed' ? 'expected' : 'unexpected',
            results: [{
              status: t.status, duration: 1200,
              ...(t.error ? { error: { message: `\u001b[31m${t.error}\u001b[39m\n  at line 3` } } : {}),
              ...(t.attachment ? { attachments: [{ name: 'screenshot', path: t.attachment }] } : {}),
            }],
          }],
        })),
      }],
    }],
    errors: [],
  })
}

describe('Playwright checks: validation', () => {
  it('reads a test file with defaults for a browser run', () => {
    expect(validateCheck({ name: 'home', playwright: 'e2e/home.spec.ts' })).toEqual({
      name: 'home', url: 'e2e/home.spec.ts', method: 'PLAYWRIGHT', headers: {}, everyMs: 3_600_000, timeoutMs: 180_000, expect: {},
      playwright: { spec: 'e2e/home.spec.ts' },
    })
    expect(validateCheck({ name: 'og', playwright: 'e2e/og.spec.ts', grep: 'card', project: 'chromium', everySeconds: 600, timeoutMs: 60_000 }).playwright)
      .toEqual({ spec: 'e2e/og.spec.ts', grep: 'card', project: 'chromium' })
  })

  it('refuses files outside the app, non-test files, typos and runs too often', () => {
    expect(() => validateCheck({ name: 'x', playwright: '../other/e2e/a.spec.ts' })).toThrow('inside the app root')
    expect(() => validateCheck({ name: 'x', playwright: '/etc/a.spec.ts' })).toThrow('inside the app root')
    expect(() => validateCheck({ name: 'x', playwright: 'scripts/deploy.sh' })).toThrow('test file')
    expect(() => validateCheck({ name: 'x', playwright: 'e2e/a.spec.ts', expect: { status: 200 } })).toThrow('unknown field `expect`')
    expect(() => validateCheck({ name: 'x', playwright: 'e2e/a.spec.ts', everySeconds: 30 })).toThrow('from 60')
  })
})

describe('Playwright checks: the JSON report', () => {
  it('names each test, keeps the first lines of an error and the artifacts of a failure', () => {
    const root = '/app'
    const parsed = parseReport(report([
      { title: 'shows markets', status: 'passed' },
      { title: 'opens a market', status: 'failed', error: 'Expected heading to be visible', attachment: '/app/test-results/opens/screenshot.png' },
      { title: 'retries', status: 'passed', flaky: true },
      { title: 'later', status: 'skipped' },
    ]), root)
    expect(parsed?.tests).toEqual([
      { title: 'home.spec.ts › home page › shows markets [chromium]', status: 'passed', durationMs: 1200 },
      { title: 'home.spec.ts › home page › opens a market [chromium]', status: 'failed', durationMs: 1200, error: 'Expected heading to be visible\n  at line 3' },
      { title: 'home.spec.ts › home page › retries [chromium]', status: 'passed', durationMs: 1200, flaky: true },
      { title: 'home.spec.ts › home page › later [chromium]', status: 'skipped', durationMs: 1200 },
    ])
    expect(parsed?.artifacts).toEqual(['test-results/opens/screenshot.png'])
  })

  it('is undefined for output that is not a report', () => {
    expect(parseReport('Error: Cannot find module', '/app')).toBeUndefined()
    expect(parseReport('{"not":"a report"}', '/app')).toBeUndefined()
  })
})

describe('Playwright checks: limits', () => {
  it('names what was applied, never claims limits it could not set', () => {
    const root = appRoot()
    roots.push(root)
    expect(playwrightCommand(root, ['test'], { PATH: '' })?.limits).toBe('none')
    expect(playwrightCommand(root, ['test'], { PATH: '', OBSERVE_PLAYWRIGHT_MEMORY: 'lots' })?.limits).toBe('none (OBSERVE_PLAYWRIGHT_MEMORY / OBSERVE_PLAYWRIGHT_CPU not understood)')
    // On macOS and wherever systemd-run is missing the limits are reported as not applied.
    if (process.platform !== 'linux') expect(playwrightCommand(root, ['test'], { PATH: '', OBSERVE_PLAYWRIGHT_MEMORY: '1G' })?.limits).toBe('none (systemd-run is not available)')
    expect(playwrightCommand(join(root, 'missing'), ['test'], {})).toBeUndefined()
  })
})

describe('Playwright checks: the runner', () => {
  const check = (name: string, spec = 'e2e/home.spec.ts') => validateCheck({ name, playwright: spec })

  it('runs the test file with the trace header and the app address, and judges the report', async () => {
    const root = appRoot()
    roots.push(root)
    const calls: PlaywrightInvocation[] = []
    const spawn = async (run: PlaywrightInvocation): Promise<PlaywrightRun> => {
      calls.push(run)
      return { code: 1, stdout: report([{ title: 'shows markets', status: 'passed' }, { title: 'opens a market', status: 'failed', error: 'Error: Timeout 5000ms exceeded' }]), stderr: '', timedOut: false }
    }
    const results: CheckResult[] = []
    const runner = new CheckRunner({ checks: [check('home')], baseUrl: 'http://127.0.0.1:3107', root, env: { PATH: '' }, spawnPlaywright: spawn, onResult: (_, r) => results.push(r) })
    const result = await runner.run(check('home'))
    expect(calls[0].args).toEqual(['test', 'e2e/home.spec.ts', '--reporter=json'])
    expect(calls[0].cwd).toBe(root)
    expect(calls[0].env.PLAYWRIGHT_BASE_URL).toBe('http://127.0.0.1:3107')
    const headers = JSON.parse(calls[0].env.OBSERVE_CHECK_HEADERS) as Record<string, string>
    // The run's requests carry the result's trace, marked as the observer's own.
    expect(headers.traceparent).toContain(result!.traceId)
    expect(headers[CHECK_HEADER]).toBe('home')
    expect(runner.isCheckTrace(result!.traceId)).toBe(true)
    expect(result).toMatchObject({ ok: false, limits: 'none', reason: '1 of 2 tests failed: home.spec.ts › home page › opens a market [chromium] — Timeout 5000ms exceeded' })
    expect(result?.tests).toHaveLength(2)
    expect(results).toHaveLength(1)
  })

  it('reports a run that ran out of time, a missing Playwright and a run without tests', async () => {
    const root = appRoot()
    roots.push(root)
    const timedOut = new CheckRunner({ checks: [], baseUrl: '', root, env: { PATH: '' }, spawnPlaywright: async () => ({ code: null, stdout: '', stderr: '', timedOut: true }) })
    expect((await timedOut.run(check('slow')))?.reason).toBe('the run did not finish within 180000 ms and was stopped')
    const missing = new CheckRunner({ checks: [], baseUrl: '', root: join(root, 'nowhere'), env: {}, spawnPlaywright: vi.fn() })
    expect((await missing.run(check('none')))?.reason).toContain('Playwright is not installed in the app')
    const empty = new CheckRunner({ checks: [], baseUrl: '', root, env: { PATH: '' }, spawnPlaywright: async () => ({ code: 0, stdout: report([]), stderr: '', timedOut: false }) })
    expect((await empty.run(check('empty')))?.reason).toBe('no tests ran (check the file, `grep` and `project`)')
  })

  /** A fake Playwright whose runs finish when the test says so, one release per run. */
  function heldSpawn() {
    const releases: (() => void)[] = []
    const spawn = vi.fn((run: PlaywrightInvocation) => new Promise<PlaywrightRun>((resolve) => {
      releases.push(() => resolve({ code: 0, stdout: report([{ title: run.args[1], status: 'passed' }]), stderr: '', timedOut: false }))
    }))
    return { spawn, release: () => releases.shift()!() }
  }

  it('runs one browser at a time: a second "Run now" waits its turn', async () => {
    const root = appRoot()
    roots.push(root)
    const { spawn, release } = heldSpawn()
    const runner = new CheckRunner({ checks: [check('a'), check('b', 'e2e/other.spec.ts')], baseUrl: '', root, env: { PATH: '' }, spawnPlaywright: spawn })
    const status = (name: string) => runner.list().find((c) => c.name === name)
    expect(runner.runNow('a')).toEqual({ started: true })
    expect(runner.runNow('a')).toEqual({ started: false, reason: 'a run of this check is going on' })
    await vi.waitFor(() => expect(spawn).toHaveBeenCalledTimes(1))
    expect(runner.runNow('b')).toEqual({ started: true, queued: true })
    expect(runner.runNow('b')).toEqual({ started: false, reason: 'it is already waiting for the browser' })
    expect(status('a')?.running).toBe(true)
    expect(status('b')?.queued).toBe(true)
    // Not two browsers: b starts only once a is done.
    await new Promise((r) => setTimeout(r, 20))
    expect(spawn).toHaveBeenCalledTimes(1)
    release()
    await vi.waitFor(() => expect(spawn).toHaveBeenCalledTimes(2))
    expect(spawn.mock.calls[1][0].args[1]).toBe('e2e/other.spec.ts')
    expect(status('a')?.last?.ok).toBe(true)
    expect(status('b')?.queued).toBeUndefined()
    release()
    await vi.waitFor(() => expect(status('b')?.last?.ok).toBe(true))
    expect(runner.runNow('nope')).toEqual({ started: false, reason: 'no check named "nope"' })
  })

  it('checks that come due together all run, one after another — none waits a whole interval', async () => {
    const root = appRoot()
    roots.push(root)
    const { spawn, release } = heldSpawn()
    const checks = [check('a', 'e2e/a.spec.ts'), check('b', 'e2e/b.spec.ts'), check('c', 'e2e/c.spec.ts')]
    // Hourly checks, all due at start: before the queue only the first one ever got the browser.
    const runner = new CheckRunner({ checks, baseUrl: '', root, env: { PATH: '' }, spawnPlaywright: spawn, firstDelayMs: 0 })
    runner.start()
    try {
      await vi.waitFor(() => expect(spawn).toHaveBeenCalledTimes(1))
      expect(runner.list().filter((c) => c.queued).map((c) => c.name)).toEqual(['b', 'c'])
      release()
      await vi.waitFor(() => expect(spawn).toHaveBeenCalledTimes(2))
      release()
      await vi.waitFor(() => expect(spawn).toHaveBeenCalledTimes(3))
      release()
      await vi.waitFor(() => expect(runner.list().every((c) => c.last?.ok)).toBe(true))
      expect(spawn.mock.calls.map((call) => call[0].args[1])).toEqual(['e2e/a.spec.ts', 'e2e/b.spec.ts', 'e2e/c.spec.ts'])
    } finally {
      runner.stop()
    }
  })

  it('forgets the waiting checks when stopped', async () => {
    const root = appRoot()
    roots.push(root)
    const { spawn, release } = heldSpawn()
    const runner = new CheckRunner({ checks: [check('a'), check('b', 'e2e/b.spec.ts')], baseUrl: '', root, env: { PATH: '' }, spawnPlaywright: spawn, firstDelayMs: 0 })
    runner.start()
    await vi.waitFor(() => expect(spawn).toHaveBeenCalledTimes(1))
    runner.stop()
    release()
    await new Promise((r) => setTimeout(r, 20))
    expect(spawn).toHaveBeenCalledTimes(1)
    expect(runner.list().some((c) => c.queued)).toBe(false)
  })
})

describe('Playwright checks: the process group', () => {
  const alive = (pid: number) => {
    try {
      process.kill(pid, 0)
      return true
    } catch {
      return false
    }
  }

  it.skipIf(process.platform === 'win32')('takes the browser down with the observer: the group is killed on exit, the hook is gone after the run', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'observe-pw-group-'))
    roots.push(dir)
    // Stands in for Playwright: a child of its own (the browser) and a wait for it.
    const script = join(dir, 'fake-playwright.sh')
    const pidFile = join(dir, 'browser.pid')
    writeFileSync(script, `#!/bin/sh\nsleep 30 &\necho $! > "${pidFile}"\nwait\n`)
    chmodSync(script, 0o755)
    const before = new Set(process.listeners('exit'))
    const done = spawnPlaywright({ command: script, args: [], cwd: dir, env: {}, timeoutMs: 60_000 })
    const hooks = process.listeners('exit').filter((l) => !before.has(l))
    expect(hooks).toHaveLength(1)
    await vi.waitFor(() => expect(readFileSync(pidFile, 'utf8').trim()).toMatch(/^\d+$/))
    const browser = Number(readFileSync(pidFile, 'utf8'))
    expect(alive(browser)).toBe(true)
    // What process.exit() runs: the hook alone, called directly — emitting 'exit' would end the test runner.
    ;(hooks[0] as () => void)()
    const run = await done
    expect(run.code).toBeNull()
    await vi.waitFor(() => expect(alive(browser)).toBe(false))
    expect(process.listeners('exit').filter((l) => !before.has(l))).toHaveLength(0)
  })
})

describe('Playwright checks: POST /api/checks/run', () => {
  it('starts a run for the same origin and refuses pages elsewhere', async () => {
    const runNow = vi.fn((name: string) => (name === 'home' ? { started: true } : { started: false, reason: `no check named "${name}"` }))
    const collector = await startCollector({ port: 0, uiDir: false, checks: { list: () => [], runNow } })
    try {
      const url = collector.url + '/api/checks/run'
      const host = new URL(collector.url).host
      const post = (body: unknown, origin?: string) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...(origin ? { origin } : {}) }, body: JSON.stringify(body) })
      expect((await post({ name: 'home' }, 'https://evil.example')).status).toBe(403)
      expect(runNow).not.toHaveBeenCalled()
      const started = await post({ name: 'home' }, `http://${host}`)
      expect(started.status).toBe(202)
      expect(await started.json()).toEqual({ started: true })
      expect((await post({ name: 'nope' })).status).toBe(404)
      expect((await post({})).status).toBe(400)
    } finally {
      await collector.close()
    }
  })
})

describe('Playwright checks: the question for the agents', () => {
  it('sends them to the run\'s trace, not after a request that went unanswered', () => {
    const question = checkFailureQuestion({
      name: 'site tour', method: 'PLAYWRIGHT', url: 'e2e/site-tour.spec.ts', rule: 'in_row', count: 2, runs: 2,
      reason: '1 of 8 tests failed: site-tour.spec.ts › movers shows market cards — expect(locator).toBeVisible() failed',
      answered: false, traceId: 'abc123',
    })
    expect(question).toContain('Playwright check "site tour" (test file e2e/site-tour.spec.ts) failed 2 times in a row')
    expect(question).toContain('Every request the tests made to the app is in trace abc123')
    expect(question).not.toContain('No answer came back')
    expect(question).not.toContain('PLAYWRIGHT e2e')
    // A plain request keeps its own wording.
    expect(whereToLook({ answered: false, traceId: 'abc123', method: 'GET' })).toContain('No answer came back')
  })
})
