// A Playwright check: one of the app's own test files, run as `playwright test` in the app root, judged by its JSON
// report. The browser lives in a child process group of its own: one that hangs or grows is killed with its group on
// a timeout or when the runner stops, never inside the observer's process.
import { execFile, spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { delimiter, isAbsolute, join, relative } from 'node:path'
import { runPlaywrightOnSocket } from './playwright-socket.js'
import type { Check } from './spec.js'
import type { CheckResult, PlaywrightTestResult } from './types.js'

export interface PlaywrightInvocation {
  command: string
  args: string[]
  cwd: string
  /** Added to the observer's own environment. */
  env: Record<string, string>
  timeoutMs: number
  input?: string
  signal?: AbortSignal
}

export interface PlaywrightRun {
  /** Null when the process was killed or did not start. */
  code: number | null
  stdout: string
  stderr: string
  timedOut: boolean
}

export type SpawnPlaywright = (run: PlaywrightInvocation) => Promise<PlaywrightRun>

/** A JSON report of a large suite runs to megabytes; more than this is not kept. */
const MAX_STDOUT = 20_000_000
const MAX_STDERR = 20_000

/**
 * Starts the run in its own process group and kills the whole group on a timeout, an abort, or when the observer
 * exits — a group of its own is not killed with the observer, and a browser must not outlive it.
 */
export const spawnPlaywright: SpawnPlaywright = (run) =>
  new Promise((resolve) => {
    // Aborted before it started (the runner was stopped): an 'abort' listener added now would never fire.
    if (run.signal?.aborted) return resolve({ code: null, stdout: '', stderr: 'stopped before it started', timedOut: false })
    const group = process.platform !== 'win32'
    const child = spawn(run.command, run.args, { cwd: run.cwd, env: { ...process.env, ...run.env }, detached: group, stdio: [run.input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'] })
    const out: Buffer[] = []
    let outSize = 0
    let err = ''
    let timedOut = false
    let settled = false
    const kill = () => {
      try {
        // The negative pid is the group: the browser processes Playwright started go with it.
        if (child.pid) process.kill(group ? -child.pid : child.pid, 'SIGKILL')
      } catch {
        // Already gone.
      }
    }
    const timer = setTimeout(() => {
      timedOut = true
      kill()
    }, run.timeoutMs)
    const onAbort = () => kill()
    run.signal?.addEventListener('abort', onAbort, { once: true })
    // 'exit' listeners run synchronously, also on process.exit() (a second Ctrl+C): process.kill is synchronous too.
    process.once('exit', kill)
    const finish = (code: number | null, extra = '') => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      run.signal?.removeEventListener('abort', onAbort)
      process.removeListener('exit', kill)
      resolve({ code, stdout: Buffer.concat(out).toString('utf8'), stderr: (err + extra).slice(0, MAX_STDERR), timedOut })
    }
    if (child.stdin && run.input !== undefined) {
      child.stdin.on('error', () => {}) // A failed launch can close stdin before the file has been written.
      child.stdin.end(run.input)
    }
    child.stdout?.on('data', (chunk: Buffer) => {
      outSize += chunk.length
      if (outSize <= MAX_STDOUT) out.push(chunk)
    })
    child.stderr?.on('data', (chunk: Buffer) => {
      if (err.length < MAX_STDERR) err += chunk.toString('utf8')
    })
    child.on('error', (error) => finish(null, error.message))
    child.on('close', (code) => finish(code))
  })

const MEMORY = /^\d+[KMGT]?$/
const CPU = /^\d+%$/

/** Is `name` an executable on PATH? */
function onPath(name: string, env: NodeJS.ProcessEnv): boolean {
  return (env.PATH ?? '').split(delimiter).some((dir) => dir && existsSync(join(dir, name)))
}

/**
 * The command for a run: the app's own Playwright, wrapped in `systemd-run` with memory and CPU limits when
 * OBSERVE_PLAYWRIGHT_MEMORY ("1G") or OBSERVE_PLAYWRIGHT_CPU ("100%") ask for them and systemd-run exists. `limits`
 * says what was applied, so runs under different limits are never compared as if they were the same.
 */
export function playwrightCommand(root: string, args: string[], env: NodeJS.ProcessEnv): { command: string; args: string[]; limits: string } | undefined {
  const bin = join(root, 'node_modules', '.bin', process.platform === 'win32' ? 'playwright.cmd' : 'playwright')
  if (!existsSync(bin)) return undefined
  const memory = env.OBSERVE_PLAYWRIGHT_MEMORY?.trim()
  const cpu = env.OBSERVE_PLAYWRIGHT_CPU?.trim()
  const props = [...(memory && MEMORY.test(memory) ? [`MemoryMax=${memory}`] : []), ...(cpu && CPU.test(cpu) ? [`CPUQuota=${cpu}`] : [])]
  const asked = Boolean(memory || cpu)
  if (props.length > 0 && process.platform === 'linux' && onPath('systemd-run', env)) {
    return { command: 'systemd-run', args: ['--scope', '--quiet', ...props.flatMap((p) => ['-p', p]), bin, ...args], limits: props.join(' ') }
  }
  const why = !asked ? '' : props.length === 0 ? ' (OBSERVE_PLAYWRIGHT_MEMORY / OBSERVE_PLAYWRIGHT_CPU not understood)' : ' (systemd-run is not available)'
  return { command: bin, args, limits: `none${why}` }
}

interface JsonResult {
  status?: PlaywrightTestResult['status']
  duration?: number
  error?: { message?: string }
  errors?: { message?: string }[]
  attachments?: { name?: string; path?: string }[]
}
interface JsonTest { projectName?: string; status?: 'expected' | 'unexpected' | 'flaky' | 'skipped'; results?: JsonResult[] }
interface JsonSpec { title?: string; file?: string; tests?: JsonTest[] }
interface JsonSuite { title?: string; file?: string; specs?: JsonSpec[]; suites?: JsonSuite[] }
interface JsonReport { suites?: JsonSuite[]; errors?: { message?: string }[] }

// eslint-disable-next-line no-control-regex
const ANSI = /\u001b\[[0-9;]*[A-Za-z]/g
/** The first lines of an error, without colour codes: enough to say what broke. */
function short(message: string | undefined): string | undefined {
  if (!message) return undefined
  const text = message.replace(ANSI, '').split('\n').map((l) => l.trimEnd()).filter(Boolean).slice(0, 3).join('\n')
  return text.slice(0, 500) || undefined
}

/** The tests of a Playwright JSON report, or undefined when the output is not one. */
export function parseReport(stdout: string, root: string): { tests: PlaywrightTestResult[]; artifacts: string[]; errors: string[] } | undefined {
  const start = stdout.indexOf('{')
  if (start < 0) return undefined
  let report: JsonReport
  try {
    report = JSON.parse(stdout.slice(start)) as JsonReport
  } catch {
    return undefined
  }
  if (!report || typeof report !== 'object' || !Array.isArray(report.suites)) return undefined
  const tests: PlaywrightTestResult[] = []
  const artifacts = new Set<string>()
  const walk = (suite: JsonSuite, titles: string[]) => {
    // The top suite of a file is titled with the file name: keep it once, at the front.
    const here = suite.title ? [...titles, suite.title] : titles
    for (const spec of suite.specs ?? []) {
      for (const test of spec.tests ?? []) {
        const results = test.results ?? []
        const last = results.at(-1)
        const status: PlaywrightTestResult['status'] = test.status === 'skipped' || !last?.status ? 'skipped' : last.status
        const title = [...here, spec.title ?? ''].filter(Boolean).join(' › ') + (test.projectName ? ` [${test.projectName}]` : '')
        const error = status === 'passed' || status === 'skipped' ? undefined : short(last?.error?.message ?? last?.errors?.[0]?.message)
        tests.push({ title, status, durationMs: results.reduce((sum, r) => sum + (r.duration ?? 0), 0), ...(test.status === 'flaky' ? { flaky: true as const } : {}), ...(error ? { error } : {}) })
        if (status !== 'passed' && status !== 'skipped') {
          for (const a of last?.attachments ?? []) {
            if (a.path) artifacts.add(isAbsolute(a.path) ? relative(root, a.path) : a.path)
          }
        }
      }
    }
    for (const child of suite.suites ?? []) walk(child, here)
  }
  for (const suite of report.suites ?? []) walk(suite, [])
  const errors = (report.errors ?? []).map((e) => short(e.message)).filter((e): e is string => Boolean(e))
  return { tests, artifacts: [...artifacts], errors }
}

const FAILED = new Set<PlaywrightTestResult['status']>(['failed', 'timedOut', 'interrupted'])

/**
 * One run of a Playwright check, judged. `headers` go with every request the tests make (the app's playwright.config
 * reads OBSERVE_CHECK_HEADERS): the trace link and the mark that keeps these requests out of the detector's numbers.
 */
export const PLAYWRIGHT_RUNNER_IMAGE = 'next-observer-playwright:1.66.0'
const UPLOAD_LIMITS = 'Docker · 1 GB memory · 1 CPU'
const CONTAINER_START = [
  'mkdir -p /tmp/observer-test',
  'ln -s /runner/node_modules /tmp/observer-test/node_modules',
  'cat > "/tmp/observer-test/$1"',
  'exec timeout --signal=KILL "$2" /runner/node_modules/.bin/playwright test --config=/runner/playwright.config.cjs --reporter=json',
].join(' && ')

export async function runPlaywrightCheck(o: {
  check: Check
  root: string
  baseUrl: string
  headers: Record<string, string>
  env: NodeJS.ProcessEnv
  spawn: SpawnPlaywright
  signal?: AbortSignal
}): Promise<Omit<CheckResult, 'atMs' | 'durationMs' | 'traceId'>> {
  const pw = o.check.playwright!
  const spec = pw.exact ? `(?:^|/)${pw.spec.replaceAll('.', '\\.')}$` : pw.spec
  const args = ['test', spec, '--reporter=json', ...(pw.grep ? ['--grep', pw.grep] : []), ...(pw.project ? ['--project', pw.project] : [])]
  const runEnv = { OBSERVE_CHECK_HEADERS: JSON.stringify(o.headers), PLAYWRIGHT_BASE_URL: o.baseUrl, FORCE_COLOR: '0' }
  const upload = o.check.uploadedSource
  let run: PlaywrightRun | undefined
  let limits: string
  const socket = o.env.OBSERVE_PLAYWRIGHT_RUNNER_SOCKET?.trim()
  if (upload !== undefined && socket) {
    limits = 'systemd · separate user'
    run = await runPlaywrightOnSocket(socket, { filename: pw.spec, source: upload, baseUrl: o.baseUrl, headers: o.headers,
      timeoutMs: o.check.timeoutMs }, o.signal)
  } else if (upload !== undefined) {
    if (o.env.OBSERVE_PLAYWRIGHT_UPLOADS !== 'on') return { ok: false, reason: 'The isolated Playwright runner is disabled.' }
    const container = `observer-playwright-${randomUUID()}`
    const dockerArgs = [
      'run', '--name', container, '--rm', '--init', '--interactive', '--pull=never',
      '--user', 'pwuser', '--read-only', '--cap-drop=ALL', '--security-opt=no-new-privileges',
      '--memory=1g', '--cpus=1', '--pids-limit=256', '--shm-size=256m', '--tmpfs', '/tmp:rw,size=192m',
      ...Object.entries(runEnv).flatMap(([key, value]) => ['--env', `${key}=${value}`]),
      PLAYWRIGHT_RUNNER_IMAGE, '/bin/sh', '-c', CONTAINER_START, 'observer-playwright', pw.spec, `${Math.ceil(o.check.timeoutMs / 1000)}s`,
    ]
    limits = UPLOAD_LIMITS
    try {
      run = await o.spawn({
        command: 'docker', args: dockerArgs, cwd: o.root, env: {}, input: upload,
        timeoutMs: o.check.timeoutMs, signal: o.signal,
      })
    } finally {
      if (o.signal?.aborted || run?.timedOut) {
        await new Promise<void>((resolve) => execFile('docker', ['rm', '-f', container], { timeout: 5000 }, () => resolve()))
      }
    }
  } else {
    const command = playwrightCommand(o.root, args, o.env)
    if (!command) return { ok: false, reason: `Playwright is not installed in the app (${join('node_modules', '.bin', 'playwright')} is missing in ${o.root})` }
    limits = command.limits
    run = await o.spawn({ command: command.command, args: command.args, cwd: o.root, timeoutMs: o.check.timeoutMs, signal: o.signal,
      env: { OBSERVE_CHECK_HEADERS: runEnv.OBSERVE_CHECK_HEADERS, ...(o.baseUrl ? { PLAYWRIGHT_BASE_URL: o.baseUrl } : {}), FORCE_COLOR: '0' } })
  }
  const report = parseReport(run.stdout, upload === undefined ? o.root : '/runner')
  if (run.timedOut) {
    return { ok: false, reason: `the run did not finish within ${o.check.timeoutMs} ms and was stopped`, limits, ...(report ? { tests: report.tests } : {}) }
  }
  if (!report) {
    const said = short(run.stderr)?.split('\n')[0]
    return { ok: false, reason: `Playwright gave no report (exit ${run.code ?? 'killed'})${said ? `: ${said}` : ''}`, limits }
  }
  const failed = report.tests.filter((t) => FAILED.has(t.status))
  const ran = report.tests.filter((t) => t.status !== 'skipped')
  let reason: string | undefined
  if (failed.length > 0) {
    const first = failed[0]
    reason = `${failed.length} of ${ran.length} ${ran.length === 1 ? 'test' : 'tests'} failed: ${first.title}${first.error ? ` — ${first.error.split('\n')[0].replace(/^Error: /, '')}` : ''}`
  } else if (report.errors.length > 0) reason = report.errors[0].split('\n')[0]
  else if (ran.length === 0) reason = 'no tests ran (check the file, `grep` and `project`)'
  else if (run.code !== 0) reason = `Playwright exited with ${run.code ?? 'a signal'}`
  return {
    ok: reason === undefined,
    ...(reason ? { reason: reason.slice(0, 600) } : {}),
    tests: report.tests,
    limits,
    ...(upload === undefined && report.artifacts.length > 0 ? { artifacts: report.artifacts.slice(0, 20) } : {}),
  }
}
