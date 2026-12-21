import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { parseReport, playwrightCommand, spawnPlaywright, type PlaywrightInvocation, type PlaywrightRun } from '../src/checks/playwright.js'
import { runPlaywrightOnSocket } from '../src/checks/playwright-socket.js'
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

it('hands a standalone job to the Unix socket and accepts its Playwright report', async () => {
  const root = mkdtempSync(join(tmpdir(), 'observe-pw-'))
  roots.push(root)
  const path = join(root, 'runner.sock')
  const job = { filename: 'flow-2.spec.ts', source: '// fixture', baseUrl: 'http://example.test', headers: {}, timeoutMs: 2000 }
  const expected = { code: 0, stdout: report([{ title: 'flow', status: 'passed' }]), stderr: '', timedOut: false }
  const received = vi.fn()
  const server = createServer((socket) => {
    let line = ''
    socket.on('data', (data) => {
      line += data
      if (!line.endsWith('\n')) return
      received(JSON.parse(line))
      socket.end(JSON.stringify(expected))
    })
  })
  await new Promise<void>((ready, reject) => server.once('error', reject).listen(path, ready))
  try {
    expect(await runPlaywrightOnSocket(path, job)).toEqual(expected)
    expect(received).toHaveBeenCalledExactlyOnceWith(job)
  } finally {
    await new Promise<void>((done) => server.close(() => done()))
  }
})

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

describe('Playwright checks: while the app is starting', () => {
  const check = (name: string) => validateCheck({ name, playwright: 'e2e/home.spec.ts' })
  const refused = () => Promise.reject(Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } }))
  const passed = async (): Promise<PlaywrightRun> => ({ code: 0, stdout: report([{ title: 'ok', status: 'passed' }]), stderr: '', timedOut: false })

  it('waits for the app to listen before the first timer run: no false failure, no result until it answers', async () => {
    const root = appRoot()
    roots.push(root)
    let refusals = 2
    const calls: RequestInit[] = []
    const fetch = vi.fn((_url: string | URL | Request, init?: RequestInit) => {
      calls.push(init ?? {})
      return refusals-- > 0 ? refused() : Promise.resolve(new Response('ok'))
    }) as unknown as typeof globalThis.fetch
    const spawn = vi.fn(passed)
    const results: CheckResult[] = []
    const runner = new CheckRunner({
      checks: [check('tour')], baseUrl: 'http://127.0.0.1:3108', root, env: { PATH: '' }, spawnPlaywright: spawn, fetch,
      firstDelayMs: 0, startupRetryMs: 10, onResult: (_, r) => results.push(r),
    })
    runner.start()
    try {
      await vi.waitFor(() => expect(results).toHaveLength(1))
      // Asked three times — refused, refused, answered — and the browser ran once, after the answer.
      expect(fetch).toHaveBeenCalledTimes(3)
      expect(spawn).toHaveBeenCalledTimes(1)
      expect(results[0].ok).toBe(true)
      // The question is marked as the check's own request, with a trace the runner knows.
      const headers = calls[0].headers as Record<string, string>
      expect(headers[CHECK_HEADER]).toBe('tour')
      expect(runner.isCheckTrace(headers.traceparent.split('-')[1])).toBe(true)
    } finally {
      runner.stop()
    }
  })

  it('starts no browser for a runner stopped while the app was being asked', async () => {
    const root = appRoot()
    roots.push(root)
    let answer!: () => void
    const fetch = vi.fn((_url: string | URL | Request, init?: RequestInit) => new Promise<Response>((resolve, reject) => {
      answer = () => resolve(new Response('ok'))
      init?.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })))
    })) as unknown as typeof globalThis.fetch
    const spawn = vi.fn(passed)
    const runner = new CheckRunner({ checks: [check('tour')], baseUrl: 'http://127.0.0.1:3108', root, env: { PATH: '' }, spawnPlaywright: spawn, fetch, firstDelayMs: 0 })
    runner.start()
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1))
    runner.stop()
    answer()
    await new Promise((r) => setTimeout(r, 30))
    expect(spawn).not.toHaveBeenCalled()
    expect(runner.list()[0].last).toBeUndefined()
  })

  it('a restart waits for the browser of the run before it: never two browsers', async () => {
    const root = appRoot()
    roots.push(root)
    const releases: (() => void)[] = []
    let running = 0
    let most = 0
    const spawn = vi.fn(() => new Promise<PlaywrightRun>((resolve) => {
      most = Math.max(most, ++running)
      // Like a real child process, the run ends when it ends — not the moment the runner is stopped.
      releases.push(() => { running--; resolve({ code: 0, stdout: report([{ title: 'ok', status: 'passed' }]), stderr: '', timedOut: false }) })
    }))
    const runner = new CheckRunner({ checks: [check('tour')], baseUrl: '', root, env: { PATH: '' }, spawnPlaywright: spawn, firstDelayMs: 0 })
    runner.start()
    try {
      await vi.waitFor(() => expect(spawn).toHaveBeenCalledTimes(1))
      runner.stop()
      runner.start()
      await new Promise((r) => setTimeout(r, 30))
      // The old run still holds the browser: the new start's run waits for it.
      expect(spawn).toHaveBeenCalledTimes(1)
      expect(runner.list()[0].queued).toBe(true)
      releases.shift()!()
      await vi.waitFor(() => expect(spawn).toHaveBeenCalledTimes(2))
      releases.shift()!()
      await vi.waitFor(() => expect(runner.list()[0].last?.ok).toBe(true))
      expect(most).toBe(1)
    } finally {
      runner.stop()
    }
  })

  it('runs anyway once the startup grace is over, and "Run now" never waits', async () => {
    const root = appRoot()
    roots.push(root)
    const fetch = vi.fn(refused) as unknown as typeof globalThis.fetch
    const lateResults: CheckResult[] = []
    const watched = new CheckRunner({ checks: [check('tour')], baseUrl: 'http://127.0.0.1:3108', root, env: { PATH: '' }, spawnPlaywright: vi.fn(passed), fetch, firstDelayMs: 0, startupGraceMs: 0, onResult: (_, r) => lateResults.push(r) })
    watched.start()
    try {
      await vi.waitFor(() => expect(lateResults).toHaveLength(1))
      expect(fetch).not.toHaveBeenCalled()
    } finally {
      watched.stop()
    }
    const spawn = vi.fn(passed)
    const byHand = new CheckRunner({ checks: [check('tour')], baseUrl: 'http://127.0.0.1:3108', root, env: { PATH: '' }, spawnPlaywright: spawn, fetch })
    byHand.start()
    try {
      expect(byHand.runNow('tour')).toEqual({ started: true })
      await vi.waitFor(() => expect(spawn).toHaveBeenCalledTimes(1))
      expect(fetch).not.toHaveBeenCalled()
    } finally {
      byHand.stop()
    }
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

  it('does not start a process for a run that was stopped before it began', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'observe-pw-aborted-'))
    roots.push(dir)
    const script = join(dir, 'fake-playwright.sh')
    const marker = join(dir, 'started')
    writeFileSync(script, `#!/bin/sh\necho yes > "${marker}"\n`)
    chmodSync(script, 0o755)
    const controller = new AbortController()
    controller.abort()
    const run = await spawnPlaywright({ command: script, args: [], cwd: dir, env: {}, timeoutMs: 60_000, signal: controller.signal })
    expect(run).toMatchObject({ code: null, timedOut: false })
    await new Promise((r) => setTimeout(r, 50))
    expect(existsSync(marker)).toBe(false)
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
