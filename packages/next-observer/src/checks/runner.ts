// Runs the checks from observe.checks.ts on their timers and keeps the latest results. Each request carries a trace
// id of its own (traceparent), so a result links to the trace the app recorded for exactly that request.
import { startCheckCron } from './schedule.js'
import { randomBytes } from 'node:crypto'
import { runPlaywrightCheck, spawnPlaywright, type SpawnPlaywright } from './playwright.js'
import type { Check } from './spec.js'
import type { CheckResult, CheckRunStart, CheckStatus } from './types.js'

export type { CheckResult, CheckRule, ChecksReport, CheckRunStart, CheckStatus } from './types.js'

export interface CheckRunnerOptions {
  checks: Check[]
  /** Where checks with a path go, e.g. http://localhost:3000. */
  baseUrl: string
  fetch?: typeof fetch
  /** Wall clock, for `atMs`. */
  now?: () => number
  /** A clock that never jumps (NTP, sleep), for durations. Default performance.now. */
  elapsed?: () => number
  /** Results kept per check. Default 50. */
  history?: number
  /** The first run of every check waits this long (the app may still be starting). Default 3 s. */
  firstDelayMs?: number
  /**
   * While the app has not answered yet, a refused connection to it within this time of start() is not a result:
   * `next dev` is still starting. After it, "nobody is listening" is exactly what a check is for. Default 60 s.
   */
  startupGraceMs?: number
  /** A run that met the starting app is tried again this soon, whatever the check's interval. Default 5 s. */
  startupRetryMs?: number
  onResult?: (check: Check, result: CheckResult, failures: number) => void
  /** The app root, where Playwright checks run. Default the current directory. */
  root?: string
  /** For Playwright checks: OBSERVE_PLAYWRIGHT_MEMORY / OBSERVE_PLAYWRIGHT_CPU, PATH. Default process.env. */
  env?: NodeJS.ProcessEnv
  /** Starts a Playwright run; tests pass a fake. */
  spawnPlaywright?: SpawnPlaywright
}

/** Marks the request as the observer's own (the value is the check's name, URL-encoded: header values are ASCII). */
export const CHECK_HEADER = 'x-observe-check'
/** As much of a body as is read: enough for `bodyIncludes`, and a large download is not buffered every minute. */
export const MAX_BODY_BYTES = 1_000_000
/** Trace ids of recent check requests that are remembered, to tell their spans from real traffic. */
const REMEMBERED_TRACES = 5000
/** How long the "is the app listening?" request before a Playwright run may take. */
const APP_PROBE_MS = 5000

const STREAM = /text\/event-stream/i

/**
 * The body as text, up to MAX_BODY_BYTES (`cut` says whether more was left). Not read at all when nobody asked about
 * it (`wanted` false) or when it is an event stream, which never ends.
 */
async function readBody(response: Response, wanted: boolean): Promise<{ text: string; cut: boolean; read: boolean }> {
  if (!response.body) return { text: '', cut: false, read: true }
  if (!wanted || STREAM.test(response.headers.get('content-type') ?? '')) {
    await response.body.cancel().catch(() => {})
    return { text: '', cut: false, read: false }
  }
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  let cut = false
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(value)
    size += value.byteLength
    if (size >= MAX_BODY_BYTES) {
      cut = true
      await reader.cancel().catch(() => {})
      break
    }
  }
  return { text: Buffer.concat(chunks).subarray(0, MAX_BODY_BYTES).toString('utf8'), cut, read: true }
}

/**
 * Errors of making the connection — no listener, no such host, no route, no reply to the connection attempt, a TLS
 * handshake that failed: with one of these the request was never sent, so the app has no trace of it.
 */
const NO_CONNECTION = new Set(['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'EHOSTUNREACH', 'ENETUNREACH', 'EADDRNOTAVAIL', 'ETIMEDOUT', 'UND_ERR_CONNECT_TIMEOUT'])
const TLS = /^(CERT_|ERR_TLS_|ERR_SSL_|DEPTH_ZERO_|SELF_SIGNED_|UNABLE_TO_)/
const neverSent = (code: string | undefined) => code !== undefined && (NO_CONNECTION.has(code) || TLS.test(code))

/** What run() gives the timer when the app is not listening yet: try again soon. */
const STARTING = Symbol('starting')

export class CheckRunner {
  readonly baseUrl: string
  private checks: Check[]
  private readonly fetch: typeof fetch
  private readonly now: () => number
  private readonly elapsed: () => number
  private readonly keep: number
  private readonly firstDelayMs: number
  private readonly startupGraceMs: number
  private readonly startupRetryMs: number
  private readonly results = new Map<string, CheckResult[]>()
  /** Failed runs in a row per check — counted, not derived from the kept history, which is cut at `keep`. */
  private readonly streak = new Map<string, number>()
  /** Trace id → the check whose request or run started it. */
  private readonly traces = new Map<string, string>()
  private running = new Set<string>()
  private inFlight = new Set<AbortController>()
  private readonly schedules = new Map<string, { cancel: () => void; nextRunMs?: () => number | undefined }>()
  /** Changes on every start()/stop(): a run from an earlier one must not report into this one. */
  private generation = 0
  /** On the `elapsed` clock: a wall clock stepping back would keep the grace time open for ever. */
  private startedAt: number | null = null
  /** The app itself (a check with a path) has answered since start(). */
  private appAnswered = false
  /**
   * One browser at a time, across all Playwright checks: they do not compete for the CPU with each other or stack up
   * on a small host. stop() leaves it alone: a run of an earlier start(), still being killed, keeps the browser until
   * it is gone, so a new start() cannot get a second one going beside it.
   */
  private browserBusy = false
  /**
   * Playwright checks that came due while the browser was busy, in the order they did, each at most once. Skipping
   * them instead starves all but one: checks start together, so they meet again at every interval.
   */
  private browserQueue: { name: string; run: () => void }[] = []

  constructor(private readonly options: CheckRunnerOptions) {
    this.checks = options.checks
    this.baseUrl = options.baseUrl.replace(/\/+$/, '')
    this.fetch = options.fetch ?? globalThis.fetch
    this.now = options.now ?? Date.now
    this.elapsed = options.elapsed ?? (() => performance.now())
    this.keep = Math.max(1, options.history ?? 50)
    this.firstDelayMs = options.firstDelayMs ?? 3000
    this.startupGraceMs = options.startupGraceMs ?? 60_000
    this.startupRetryMs = options.startupRetryMs ?? 5000
  }

  isActive(name?: string): boolean {
    return this.checks.some((check) => !check.paused && (name === undefined || check.name === name))
  }

  /** Was this trace started by one of our own requests? Their spans are not real traffic. */
  isCheckTrace(traceId: string): boolean {
    return this.traces.has(traceId)
  }

  /** The check whose request or run started this trace, if one of ours did. */
  checkOf(traceId: string): string | undefined {
    return this.traces.get(traceId)
  }

  urlOf(check: Check): string {
    return check.url.startsWith('/') ? `${this.baseUrl}${check.url}` : check.url
  }

  /**
   * One request, judged. Never throws: a failed request is a result. Resolves with `undefined` when there is nothing
   * to report — the runner was stopped meanwhile, or the app has not started listening yet (see startupGraceMs).
   */
  async run(check: Check): Promise<CheckResult | undefined> {
    const result = await this.attempt(check)
    return result === STARTING ? undefined : result
  }

  /** A trace id for one run, remembered so its spans are told from real traffic. */
  private newTrace(check: Check): string {
    const traceId = randomBytes(16).toString('hex')
    this.traces.set(traceId, check.name)
    if (this.traces.size > REMEMBERED_TRACES) this.traces.delete(this.traces.keys().next().value as string)
    return traceId
  }

  /** Keeps a result and reports it, unless the runner was stopped or restarted since the run began. */
  private record(check: Check, result: CheckResult, generation: number): CheckResult | undefined {
    if (generation !== this.generation) return undefined
    const list = this.results.get(check.name) ?? []
    list.push(result)
    if (list.length > this.keep) list.splice(0, list.length - this.keep)
    this.results.set(check.name, list)
    const failures = result.ok ? 0 : (this.streak.get(check.name) ?? 0) + 1
    this.streak.set(check.name, failures)
    try {
      if (this.isActive(check.name)) this.options.onResult?.(check, result, failures)
    } catch {
      // A listener's problem must not stop the checks.
    }
    return result
  }

  /**
   * Is the app listening yet? While it is starting (it has not answered, within the startup grace), a refused
   * connection says no — a browser run then would fail inside the tests, as a false failure for a whole interval.
   * Anything else (an answer, or a request still waiting while `next dev` compiles) says yes.
   */
  private async appListening(check: Check, signal: AbortSignal, generation: number): Promise<boolean> {
    if (this.appAnswered || this.startedAt === null || this.elapsed() - this.startedAt >= this.startupGraceMs) return true
    try {
      // Marked as ours like every check request, so its spans are not taken for real traffic. Stopped with the run.
      const response = await this.fetch(this.baseUrl + '/', {
        method: 'GET', redirect: 'manual', signal: AbortSignal.any([signal, AbortSignal.timeout(APP_PROBE_MS)]),
        headers: { traceparent: `00-${this.newTrace(check)}-${randomBytes(8).toString('hex')}-01`, [CHECK_HEADER]: encodeURIComponent(check.name) },
      })
      void response.body?.cancel().catch(() => {})
      // An answer to an earlier start() says nothing about this one.
      if (generation === this.generation) this.appAnswered = true
      return true
    } catch (error) {
      return (error as { cause?: { code?: string } })?.cause?.code !== 'ECONNREFUSED'
    }
  }

  /**
   * A Playwright check: the app's test file in a child process, one browser at a time. A timer run waits for the app
   * to listen (STARTING, tried again shortly); one asked for by hand runs at once.
   */
  private async attemptPlaywright(check: Check, waitForApp: boolean): Promise<CheckResult | undefined | typeof STARTING> {
    const generation = this.generation
    const controller = new AbortController()
    this.inFlight.add(controller)
    // The browser is taken before the app is asked: two checks due together must not both get past the question.
    this.browserBusy = true
    try {
      if (waitForApp && !(await this.appListening(check, controller.signal, generation))) return generation === this.generation ? STARTING : undefined
      // Stopped or restarted while the app was asked: no browser for a runner that is gone.
      if (generation !== this.generation || controller.signal.aborted) return undefined
      const traceId = this.newTrace(check)
      const atMs = this.now()
      const started = this.elapsed()
      try {
        const outcome = await runPlaywrightCheck({
          check, root: this.options.root ?? process.cwd(), baseUrl: this.baseUrl, env: this.options.env ?? process.env,
          spawn: this.options.spawnPlaywright ?? spawnPlaywright, signal: controller.signal,
          // One trace for the whole run: every request the tests make lands in it, marked as the observer's own.
          headers: { traceparent: `00-${traceId}-${randomBytes(8).toString('hex')}-01`, [CHECK_HEADER]: encodeURIComponent(check.name) },
        })
        return this.record(check, { atMs, durationMs: this.elapsed() - started, traceId, ...outcome }, generation)
      } catch (error) {
        // runPlaywrightCheck does not throw on a failed run; this is the runner's own fault, reported as a result.
        return this.record(check, { atMs, durationMs: this.elapsed() - started, traceId, ok: false, reason: `the run could not start: ${(error as Error)?.message ?? String(error)}` }, generation)
      }
    } finally {
      this.inFlight.delete(controller)
      this.browserBusy = false
      // The queue belongs to the current start() (stop() empties it): it goes on whichever start this run was from —
      // after a restart the new start's checks wait in it for exactly this run to end.
      this.nextBrowserRun()
    }
  }

  /** The browser is free: the first waiting check that still wants it takes it (one already running gives up its place). */
  private nextBrowserRun(): void {
    while (!this.browserBusy && this.browserQueue.length > 0) this.browserQueue.shift()!.run()
  }

  /** `waitForApp`: a timer run of a Playwright check waits for the app to listen; one by hand (run, Run now) does not. */
  private async attempt(check: Check, waitForApp = false): Promise<CheckResult | undefined | typeof STARTING> {
    if (check.playwright) return this.attemptPlaywright(check, waitForApp)
    const own = check.url.startsWith('/')
    const generation = this.generation
    const traceId = this.newTrace(check)
    const atMs = this.now()
    const started = this.elapsed()
    const controller = new AbortController()
    this.inFlight.add(controller)
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      controller.abort()
    }, check.timeoutMs)
    let result: CheckResult
    try {
      const response = await this.fetch(this.urlOf(check), {
        method: check.method,
        // Ours last: a check cannot switch off its own trace link or mark.
        headers: { ...check.headers, traceparent: `00-${traceId}-${randomBytes(8).toString('hex')}-01`, [CHECK_HEADER]: encodeURIComponent(check.name) },
        body: check.body,
        // A redirect is an answer ("anonymous visitors are sent to /login"), not something to follow.
        redirect: 'manual',
        signal: controller.signal,
      })
      if (own) this.appAnswered = true
      const e = check.expect
      // The status is known from here on: a body that never finishes must not turn it into "no answer".
      let body: Awaited<ReturnType<typeof readBody>> | undefined
      let broken: string | undefined
      try {
        body = await readBody(response, e.bodyIncludes !== undefined || e.maxMs !== undefined)
      } catch (error) {
        // The connection broke off mid-body. Still an answer: the app handled the request, the status stands.
        if (!timedOut) broken = (error as { cause?: { code?: string }; code?: string; message?: string })?.cause?.code ?? (error as { code?: string })?.code ?? (error as Error)?.message ?? String(error)
      }
      const durationMs = this.elapsed() - started
      const reasons: string[] = []
      if (e.status ? !e.status.includes(response.status) : response.status < 200 || response.status > 299) {
        reasons.push(`expected status ${e.status ? e.status.join(' or ') : '2xx'}, got ${response.status}`)
      }
      if (e.maxMs !== undefined && durationMs > e.maxMs) reasons.push(`took ${Math.round(durationMs)} ms, limit ${e.maxMs} ms`)
      if (!body) reasons.push(broken === undefined ? `the body did not finish within ${check.timeoutMs} ms` : `the body broke off: ${broken}`)
      else if (e.bodyIncludes !== undefined && !body.text.includes(e.bodyIncludes)) {
        const where = !body.read ? ' (an event stream is not read)' : body.cut ? ' in its first megabyte (the rest is not read)' : ''
        reasons.push(`body does not contain ${JSON.stringify(e.bodyIncludes)}${where}`)
      }
      result = { atMs, ok: reasons.length === 0, durationMs, status: response.status, traceId, ...(reasons.length ? { reason: reasons.join('; ') } : {}) }
    } catch (error) {
      const durationMs = this.elapsed() - started
      const cause = (error as { cause?: { code?: string; message?: string } })?.cause
      // Only the app's own checks, only "nobody is listening": a wrong host name or a certificate error is news at once.
      const starting = own && cause?.code === 'ECONNREFUSED' && !this.appAnswered && this.startedAt !== null && started - this.startedAt < this.startupGraceMs
      if (starting) return generation === this.generation ? STARTING : undefined
      const reason = timedOut ? `no answer within ${check.timeoutMs} ms` : `request failed: ${cause?.code ?? cause?.message ?? (error as Error)?.message ?? String(error)}`
      result = { atMs, ok: false, durationMs, traceId, reason, ...(neverSent(cause?.code) ? { unreachable: true as const } : {}) }
    } finally {
      clearTimeout(timer)
      this.inFlight.delete(controller)
    }
    return this.record(check, result, generation)
  }

  /**
   * A run started by hand ("Run now"), outside the timer. Refused while a run of the same check is going on. A
   * Playwright check waits its turn while another browser runs (`queued`). The result arrives like any other.
   */
  runNow(name: string): CheckRunStart {
    const check = this.checks.find((c) => c.name === name)
    if (!check) return { started: false, reason: `no check named "${name}"` }
    if (check.paused) return { started: false, reason: 'this check is paused' }
    if (this.running.has(name)) return { started: false, reason: 'a run of this check is going on' }
    if (this.browserQueue.some((q) => q.name === name)) return { started: false, reason: 'it is already waiting for the browser' }
    const running = this.running
    const go = () => {
      if (running.has(name)) return
      running.add(name)
      void this.attempt(check).finally(() => running.delete(name))
    }
    if (check.playwright && this.browserBusy) {
      this.browserQueue.push({ name, run: go })
      return { started: true, queued: true }
    }
    go()
    return { started: true }
  }

  /** Starts the timers. A check whose previous run is still waiting for its answer is skipped, not stacked. */
  start(): void {
    this.stop()
    this.startedAt = this.elapsed()
    this.appAnswered = false
    for (const check of this.checks) this.schedule(check)
  }

  /** Change only the affected timers. In-flight runs can finish, and other checks keep their history. */
  replaceChecks(next: Check[]): void {
    const unchanged = new Map(this.checks.map((check) => [check.name, check]))
    const old = this.checks
    this.checks = next.map((check) => {
      const current = unchanged.get(check.name)
      return current && JSON.stringify(check) === JSON.stringify(current) ? current : check
    })
    for (const check of old) {
      if (this.checks.includes(check)) continue
      this.schedules.get(check.name)?.cancel()
      this.schedules.delete(check.name)
      this.browserQueue = this.browserQueue.filter((entry) => entry.name !== check.name)
    }
    if (this.startedAt !== null) {
      for (const check of this.checks) {
        if (!this.schedules.has(check.name)) this.schedule(check)
      }
    }
  }

  private schedule(check: Check) {
    if (check.paused) return
    const generation = this.generation
    const running = this.running
    let cancelled = false
    let retry: ReturnType<typeof setTimeout> | undefined
    let first: ReturnType<typeof setTimeout> | undefined
    let every: ReturnType<typeof setInterval> | undefined
    const tick = () => {
      if (cancelled || running.has(check.name)) return
      if (check.playwright && this.browserBusy) {
        if (!this.browserQueue.some((q) => q.name === check.name)) this.browserQueue.push({ name: check.name, run: tick })
        return
      }
      running.add(check.name)
      void this.attempt(check, true)
        .then((result) => {
          if (result !== STARTING || generation !== this.generation || cancelled || retry !== undefined) return
          retry = setTimeout(() => {
            retry = undefined
            tick()
          }, this.startupRetryMs)
          retry.unref?.()
        })
        .finally(() => running.delete(check.name))
    }
    const job = check.cron ? startCheckCron(check.cron, tick) : undefined
    if (!job) {
      first = setTimeout(() => {
        tick()
        every = setInterval(tick, check.everyMs)
        every.unref?.()
      }, Math.min(this.firstDelayMs, check.everyMs))
      first.unref?.()
    }
    this.schedules.set(check.name, {
      cancel: () => {
        cancelled = true
        job?.stop()
        clearTimeout(first)
        clearTimeout(retry)
        clearInterval(every)
      },
      ...(job ? { nextRunMs: () => job.nextRun()?.getTime() } : {}),
    })
  }

  /** Stops the timers and drops the requests on their way: nothing is recorded or reported after this. */
  stop(): void {
    this.generation++
    for (const schedule of this.schedules.values()) schedule.cancel()
    this.schedules.clear()
    for (const controller of this.inFlight) controller.abort()
    this.inFlight = new Set()
    this.running = new Set()
    this.browserQueue = []
    this.startedAt = null
  }

  list(): CheckStatus[] {
    return this.checks.map((check) => {
      const history = this.results.get(check.name) ?? []
      const last = history.at(-1)
      const nextRunMs = this.schedules.get(check.name)?.nextRunMs?.()
      return {
        name: check.name, method: check.method, url: this.urlOf(check), everySeconds: check.everyMs / 1000, expect: check.expect, failures: this.streak.get(check.name) ?? 0,
        ...(check.paused ? { paused: true } : {}), ...(check.cron ? { cron: check.cron } : {}), ...(nextRunMs !== undefined ? { nextRunMs } : {}),
        ...(last ? { last } : {}), history: [...history],
        ...(check.playwright ? { playwright: check.playwright } : {}), ...(this.running.has(check.name) ? { running: true as const } : {}),
        ...(this.browserQueue.some((q) => q.name === check.name) ? { queued: true as const } : {}),
      }
    })
  }
}
