// `next-observer` CLI — the observer for apps instrumented with next-observe. Pure logic lives here; bin.ts wires real process I/O.
import type { ChildProcess, SpawnOptions } from 'node:child_process'
import { mkdir, readFile } from 'node:fs/promises'
import { existsSync, watch as watchDir } from 'node:fs'
import { createRequire } from 'node:module'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { PerformanceReports, RunCapture, MemoryStorage, startCollector, type Collector, type CollectorOptions, type NormalizedSpan, type StorageAdapter } from './collector/index.js'
import { seedDemo, startLiveDemo } from './debug/demo.js'
import { Boards } from './boards/store.js'
import { detectPackageManager, init, installArgs, type InitChange, type PackageManager } from './init.js'
import { CheckManagement } from './checks/management.js'
import { CheckRunner } from './checks/runner.js'
import { PLAYWRIGHT_RUNNER_IMAGE } from './checks/playwright.js'
import { CheckWatch } from './checks/watch.js'
import { validateChecks, type Check } from './checks/spec.js'
import { AnomalyDetector } from './debug/detector.js'
import { OwnerAuthError, ownerTransport } from './auth/protocol.js'
import type { InstallationRegistration } from './registration/client.js'
import { DEFAULT_REGISTRATION_PUBLIC_KEY, DEFAULT_REGISTRATION_URL } from './registration/default-issuer.js'
import type { TelemetrySettings } from './settings/telemetry.js'
import type { OwnerAuthStore } from './auth/owner-store.js'
import { storageChoice, type StorageChoice } from './storage/client.js'
import type { RecordStore } from './storage/record-store.js'
import { IngestRejections } from './settings/ingest-status.js'
import { IngestKeys } from './settings/ingest-keys.js'
import { InvestigationBudget, parseBudget } from './collector/budget.js'

// Type-only: the agents module (and @google/adk behind it) is loaded lazily, so `next-observer --help` stays instant.
type AgentsModule = typeof import('./agents/index.js')

export const HELP = `Usage:
  next-observer [start]
      Start a standalone Observer with persistent storage. The first local visit creates the owner in the browser.

  next-observer init [--root <dir>] [--proxy]
      Connect a Next.js app to next-observe: install it, wrap next.config in withObserve(), add instrumentation.ts and
      instrumentation-client.ts, and an "observe" script. Safe to run again. --proxy also adds the runtime proxy route.

  next-observer dev [--root <dir>] [--port <n>] [-- <next dev args>]
      Start the collector and \`next dev\` for the app in <dir> (default: current directory).
      Example: next-observer dev --root apps/web -- -p 3100

  next-observer migrate-traces --from <sqlite-file>
      Copy an Observer SQLite trace database to the configured external telemetry database.

  next-observer registration-server
      Serve free Observer registration requests and email signed activation keys.

  next-observer owner reset-password [--auth-db <file>]
      Read the owner's new password from stdin and revoke current sign-ins.

  next-observer playwright-runner setup
      Build the isolated Docker runner for uploaded Playwright tests.

  next-observer task-worker [--once]
      Process approved local task jobs with Kitana or GitHub CLI.

  next-observer collector [--host <host>] [--port <n>] [--api-key <key>] [--ui-password <password>] [--demo]
      Start only the collector (e.g. on a server). Reads OBSERVE_HOST, OBSERVE_PORT, OBSERVE_API_KEY, OBSERVE_UI_PASSWORD.
      --api-key protects ingest (x-api-key); --ui-password protects the UI, API and chat (browser login).
      --auth-db <file> (or OBSERVE_AUTH_DB) enables owner setup and login. Open the one-time setup link printed at
      startup to create the owner. A public instance also needs HTTPS OBSERVE_PUBLIC_URL and an ingest key.
      --trace-db <file> (or OBSERVE_TRACE_DB) keeps traces on disk (SQLite), so they outlive a restart; without it they
      live in memory. --trace-retention-days <n> (or OBSERVE_TRACE_RETENTION_DAYS, default 14) is how long they are kept.
      --semantic-db <file> enables semantic checkpoints: on a loopback collector, or with both --api-key and --ui-password.
      OBSERVE_SEMANTIC_REPLAY_URL sets the local application origin for replay links.
      --capture-dir <dir> (or OBSERVE_CAPTURE_DIR) enables local run archives and run APIs.
      --performance-report-dir <dir> (or OBSERVE_PERFORMANCE_REPORT_DIR) reads external analysis reports; requires capture.
      --demo preloads the workshop "shop" scenario (a regression in v2, 30% inventory errors, an N+1, an error new in v2).

Environment: OBSERVE_ROOT, OBSERVE_PORT (default 4318), OBSERVE_HOST (default 127.0.0.1), OBSERVE_API_KEY,
             OBSERVE_AI (mock | real), OBSERVE_DETECTOR (off to disable the anomaly detector),
             OBSERVE_APP_URL (where the checks from observe.checks.ts are sent; default http://localhost:3000),
             OBSERVE_MODEL_TIMEOUT_MS (one model call; default 90000, a call that hangs is started again once),
             OBSERVE_AUTO_INVESTIGATIONS (investigations the agents start on their own: 5, 5/30m or 5/2h; default 5 per
             60 min, 0 = only when asked)`

export class CliError extends Error {}

export type Env = Record<string, string | undefined>

export interface CliArgs {
  command: 'start' | 'init' | 'dev' | 'collector' | 'help'
  dataDirectory?: string
  root: string
  port: number
  host: string
  apiKey?: string
  uiPassword?: string
  authDb?: string
  publicUrl?: string
  captureDir?: string
  semanticDb?: string
  /** `--semantic-db` was given, not taken from the data directory. */
  semanticDbGiven?: boolean
  traceDb?: string
  traceRetentionDays?: number
  performanceReportDir?: string
  demo: boolean
  proxy: boolean
  nextArgs: string[]
  /** Built for a serverless platform: nothing on disk, no port, no timers, no file watching. */
  serverless?: boolean
}

export function parseCliArgs(argv: string[], env: Env, cwd: string): CliArgs {
  const separator = argv.indexOf('--')
  const own = separator === -1 ? argv : argv.slice(0, separator)
  const nextArgs = separator === -1 ? [] : argv.slice(separator + 1)

  let parsed
  try {
    parsed = parseArgs({
      args: own,
      allowPositionals: true,
      options: {
        root: { type: 'string' },
        port: { type: 'string' },
        host: { type: 'string' },
        'api-key': { type: 'string' },
        'ui-password': { type: 'string' },
        'auth-db': { type: 'string' },
        'capture-dir': { type: 'string' },
        'semantic-db': { type: 'string' },
        'trace-db': { type: 'string' },
        'trace-retention-days': { type: 'string' },
        'performance-report-dir': { type: 'string' },
        demo: { type: 'boolean' },
        proxy: { type: 'boolean' },
        help: { type: 'boolean', short: 'h' },
      },
    })
  } catch (error) {
    throw new CliError((error as Error).message)
  }
  const { values, positionals } = parsed

  const command = values.help ? 'help' : positionals[0] ?? 'start'
  if (command !== 'start' && command !== 'init' && command !== 'dev' && command !== 'collector' && command !== 'help') throw new CliError(`unknown command "${command}"`)

  const rawPort = values.port ?? env.OBSERVE_PORT ?? '4318'
  const port = Number(rawPort)
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new CliError(`invalid port "${rawPort}"`)

  const dataDirectory = command === 'start' ? resolve(cwd, env.OBSERVE_DATA_DIR || join(homedir(), '.next-observer')) : undefined
  const rawTraceDb = values['trace-db'] ?? env.OBSERVE_TRACE_DB ?? (dataDirectory && join(dataDirectory, 'traces.sqlite'))
  const traceDb = rawTraceDb ? resolve(cwd, rawTraceDb) : undefined
  const uiPassword = values['ui-password'] ?? env.OBSERVE_UI_PASSWORD
  const existingAuth = traceDb ? `${traceDb}.auth.sqlite` : undefined
  const authDb = values['auth-db'] ?? env.OBSERVE_AUTH_DB ?? (
    existingAuth && (existsSync(existingAuth) || (!values.demo && !uiPassword && (dataDirectory || !existsSync(traceDb!)))) ? existingAuth : undefined
  )
  const rawRetention = values['trace-retention-days'] ?? env.OBSERVE_TRACE_RETENTION_DAYS
  const traceRetentionDays = rawRetention === undefined ? undefined : Number(rawRetention)
  if (traceRetentionDays !== undefined && !(traceRetentionDays > 0)) throw new CliError(`invalid trace retention "${rawRetention}": a positive number of days`)

  return {
    command,
    ...(dataDirectory ? { dataDirectory } : {}),
    root: resolve(cwd, values.root ?? env.OBSERVE_ROOT ?? '.'),
    port,
    host: values.host ?? env.OBSERVE_HOST ?? '127.0.0.1',
    apiKey: values['api-key'] ?? env.OBSERVE_API_KEY,
    uiPassword,
    ...(authDb ? { authDb: resolve(cwd, authDb), publicUrl: env.OBSERVE_PUBLIC_URL } : {}),
    ...((values['capture-dir'] ?? env.OBSERVE_CAPTURE_DIR) ? { captureDir: resolve(cwd, (values['capture-dir'] ?? env.OBSERVE_CAPTURE_DIR)!) } : {}),
    ...((values['performance-report-dir'] ?? env.OBSERVE_PERFORMANCE_REPORT_DIR) ? { performanceReportDir: resolve(cwd, (values['performance-report-dir'] ?? env.OBSERVE_PERFORMANCE_REPORT_DIR)!) } : {}),
    ...(values['semantic-db'] ? { semanticDb: resolve(cwd, values['semantic-db']), semanticDbGiven: true }
      : dataDirectory ? { semanticDb: join(dataDirectory, 'semantic.sqlite') } : {}),
    ...(traceDb ? { traceDb } : {}),
    ...(traceRetentionDays !== undefined ? { traceRetentionDays } : {}),
    demo: values.demo ?? false,
    proxy: values.proxy ?? false,
    nextArgs,
  }
}

export interface CliDeps {
  env: Env
  cwd: string
  log: (line: string) => void
  readOwnerPassword?: () => Promise<string>
  openOwnerSetup?: (url: string) => void
  spawn: (command: string, args: string[], options: SpawnOptions) => ChildProcess
  /** Resolves when the CLI should stop (SIGINT/SIGTERM in real use). */
  shutdownSignal: Promise<string>
  /** Replaces init() in tests. */
  init?: typeof init
  /** Loads the agents module; injectable for tests. */
  loadAgents?: () => Promise<AgentsModule>
}

function resolveNextBin(root: string): string {
  if (!existsSync(join(root, 'package.json'))) throw new CliError(`no package.json in ${root} — pass --root <app dir>`)
  try {
    const nextPackage = createRequire(join(root, 'package.json')).resolve('next/package.json')
    return join(dirname(nextPackage), 'dist', 'bin', 'next')
  } catch {
    throw new CliError(`next is not installed in ${root} — run npm install there first`)
  }
}

export const AGENTS_FILES = ['observe.agents.ts', 'observe.agents.mts', 'observe.agents.js', 'observe.agents.mjs']

export const CHECKS_FILES = ['observe.checks.ts', 'observe.checks.mts', 'observe.checks.js', 'observe.checks.mjs']

/** Bumped on every reload: the import URL must differ, or Node hands back the module it has cached. */
let reloads = 0

/** The default export of the one file from `names` that exists in the app root; `{}` when there is none. */
async function importProjectFile(root: string, names: string[], fresh = false): Promise<{ file?: string; exported?: unknown }> {
  const found = names.filter((name) => existsSync(join(root, name)))
  if (found.length === 0) return {}
  if (found.length > 1) throw new CliError(`found ${found.join(' and ')} in ${root} — keep one`)
  const file = found[0]
  // Next apps rarely have "type": "module", so Node warns that it reparses the .ts file as ESM — noise, not a problem.
  const emitWarning = process.emitWarning
  process.emitWarning = ((warning: string | Error, ...rest: unknown[]) => {
    const code = (rest[0] as { code?: string } | undefined)?.code
    if (code === 'MODULE_TYPELESS_PACKAGE_JSON' && String(warning).includes(file)) return
    return (emitWarning as (...args: unknown[]) => void).call(process, warning, ...rest)
  }) as typeof process.emitWarning
  try {
    // On a reload a fresh number goes in the URL: Node caches modules by URL (a file's mtime can repeat on coarse
    // filesystems). Only this file is reloaded — modules it imports stay as first loaded.
    const url = pathToFileURL(join(root, file)).href
    return { file, exported: (await import(fresh ? `${url}?v=${++reloads}` : url)).default }
  } catch (error) {
    const e = error as NodeJS.ErrnoException
    if (e?.code === 'ERR_UNKNOWN_FILE_EXTENSION') throw new CliError(`${file}: this Node.js cannot load TypeScript — use Node.js ≥22.18 or rename it to ${file.replace(/\.m?ts$/, '.mjs')}`)
    throw new CliError(`${file}: ${e?.message ?? String(error)}`)
  } finally {
    process.emitWarning = emitWarning
  }
}

/**
 * Where checks with a path go: OBSERVE_APP_URL, else the host and port `next dev` was given (-H, -p, PORT), else
 * localhost:3000. A guess: when that port is busy `next dev` moves to the next free one without telling us — the banner
 * names the address so it can be compared with the one Next prints.
 */
export function appUrl(env: Env, nextArgs: string[] = []): string {
  const given = env.OBSERVE_APP_URL
  if (given) {
    const url = /^https?:\/\//i.test(given) && URL.canParse(given) ? new URL(given) : undefined
    // Judged on the text too: `http://host?` parses with an empty query and would turn every path into one.
    if (!url || /[?#]/.test(given) || url.username || url.password) throw new CliError(`invalid OBSERVE_APP_URL "${given}" — expected something like http://localhost:3000`)
    return `${url.origin}${url.pathname}`.replace(/\/+$/, '')
  }
  let port = env.PORT
  let host = 'localhost'
  // The value after a flag — unless what follows is the next flag (`-H --turbo`).
  const valueAfter = (i: number) => (nextArgs[i + 1]?.startsWith('-') === false ? nextArgs[i + 1] : undefined)
  nextArgs.forEach((arg, i) => {
    if (arg === '-p' || arg === '--port') port = valueAfter(i) ?? port
    else if (arg.startsWith('--port=')) port = arg.slice('--port='.length)
    else if (/^-p\d+$/.test(arg)) port = arg.slice(2)
    else if (arg === '-H' || arg === '--hostname') host = valueAfter(i) ?? host
    else if (arg.startsWith('--hostname=')) host = arg.slice('--hostname='.length)
  })
  // "All interfaces" is not an address to call.
  if (host === '0.0.0.0' || host === '::' || !/^[\w.-]+$/.test(host)) host = 'localhost'
  return `http://${host}:${port && /^\d+$/.test(port) ? port : '3000'}`
}

/** The checks from observe.checks.* in the app root (`export default [{ name, url, expect }]`), ready to run. */
async function loadChecks(root: string, env: Env, nextArgs: string[], watch: CheckWatch | undefined, management: CheckManagement, fresh = false): Promise<{ runner: CheckRunner; project: Check[]; line?: string }> {
  const { file, exported } = await importProjectFile(root, CHECKS_FILES, fresh)
  let project: Check[]
  try {
    project = file ? validateChecks(exported) : []
  } catch (error) {
    throw new CliError(`${file}: ${(error as Error).message}`)
  }
  await management.load()
  const checks = management.checks(project)
  // Playwright checks test the app too: they get its address as PLAYWRIGHT_BASE_URL.
  const own = checks.some((c) => c.url.startsWith('/') || c.playwright)
  // Asked for only when a check needs it: a wrong OBSERVE_APP_URL nobody uses is not a reason to refuse to start.
  let baseUrl = ''
  try { baseUrl = appUrl(env, nextArgs) } catch (error) { if (own) throw error }
  const runner: CheckRunner = new CheckRunner({ checks, baseUrl, root, env, onResult: (check, result, failures) => watch?.observe(check, result, failures, runner.urlOf(check)) })
  const reaction = watch ? ` → agents investigate one that fails ${watch.options.failuresInRow} times in a row` : ''
  const browser = checks.filter((c) => c.playwright).length
  const kinds = browser > 0 ? ` (${browser} Playwright)` : ''
  return { runner, project, line: checks.length ? `  checks     ${file ?? 'Observer'}: ${checks.length} ${checks.length === 1 ? 'check' : 'checks'}${kinds}${own ? ` against ${baseUrl}` : ''}${reaction}` : undefined }
}

type SpecialistSpec = import('./agents/index.js').SpecialistSpec
type GoalsGetter = import('./agents/index.js').InvestigatorOptions['goals']

/**
 * The project's own specialists from observe.agents.* in the app root, plain data:
 * `export default [{ name, description, instruction, tools }]`.
 * Same name as a built-in replaces it, a new name adds a specialist. Node ≥22.18 runs the .ts file as is (type stripping).
 */
async function loadProjectSpecialists(root: string, agents: AgentsModule, fresh = false): Promise<{ file?: string; specs: SpecialistSpec[] }> {
  const { file, exported } = await importProjectFile(root, AGENTS_FILES, fresh)
  if (!file) return { specs: [] }
  const list = Array.isArray(exported) ? exported : exported === undefined ? undefined : [exported]
  if (!list) throw new CliError(`${file}: export default an array of specialists { name, description, instruction, tools }`)
  const specs: SpecialistSpec[] = []
  for (const item of list) {
    try {
      specs.push(agents.defineSpecialist(item as SpecialistSpec))
    } catch (error) {
      throw new CliError(`${file}: ${(error as Error).message}`)
    }
  }
  const names = specs.map((s) => s.name)
  const duplicate = names.find((name, i) => names.indexOf(name) !== i)
  if (duplicate) throw new CliError(`${file}: specialist "${duplicate}" is defined twice`)
  return { file, specs }
}

function agentsLine(builtIn: SpecialistSpec[], file: string, project: SpecialistSpec[]): string {
  const builtInNames = new Set(builtIn.map((s) => s.name))
  const own = project.map((s) => (builtInNames.has(s.name) ? `${s.name} (replaces built-in)` : s.name))
  const kept = builtIn.filter((s) => !project.some((p) => p.name === s.name)).map((s) => s.name)
  // An empty list is a file waiting for its first specialist (the workshop ships one) — say so, not "file: ;".
  if (own.length === 0) return `  agents     ${file}: no specialists of your own yet; built-in: ${kept.join(', ')}`
  return `  agents     ${file}: ${own.join(', ')}${kept.length ? `; built-in: ${kept.join(', ')}` : ''}`
}

async function loadChat(storage: StorageAdapter, root: string, deps: CliDeps, fresh = false, goals?: GoalsGetter): Promise<{ chat: CollectorOptions['chat']; line: string; agents: string }> {
  const agents = await (deps.loadAgents ?? (() => import('./agents/index.js')))()
  const project = await loadProjectSpecialists(root, agents, fresh)
  // Recorded visits (--semantic-db) bring the conversion specialist; without them it would have no goals to report.
  const builtIn = goals ? [...agents.BUILT_IN_SPECIALISTS, agents.CONVERSION_SPECIALIST] : agents.BUILT_IN_SPECIALISTS
  const specialists = agents.mergeSpecialists(builtIn, project.specs)
  try {
    const chat = await agents.createChatHandler({ storage, env: deps.env, specialists, goals })
    const hint = chat.mode === 'mock' ? '  (OBSERVE_AI=real for a real model)' : ''
    const line = `  chat       ${chat.mode}${hint}`
    const own = project.file ? agentsLine(builtIn, project.file, project.specs) : undefined
    return { chat, line: own ? `${line}\n${own}` : line, agents: own ?? '  agents     built-in only (no observe.agents.*)' }
  } catch (error) {
    throw new CliError((error as Error).message)
  }
}

/**
 * Calls `onChange` when observe.checks.* or observe.agents.* in the app root is created, changed or removed — a moment
 * after the last event, since editors save in several steps. People write these files while the observer runs.
 */
function watchProjectFiles(root: string, onChange: (kind: 'checks' | 'agents') => void): () => void {
  const timers = new Map<string, NodeJS.Timeout>()
  let watcher: ReturnType<typeof watchDir>
  try {
    watcher = watchDir(root, (_event, name) => {
      // Some platforms do not say which file changed: then both are looked at again.
      const kinds = name == null ? (['checks', 'agents'] as const) : CHECKS_FILES.includes(name) ? (['checks'] as const) : AGENTS_FILES.includes(name) ? (['agents'] as const) : []
      for (const kind of kinds) {
        clearTimeout(timers.get(kind))
        timers.set(kind, setTimeout(() => onChange(kind), 300))
      }
    })
  } catch {
    return () => {} // a root we cannot watch: the files are read at start, as before
  }
  watcher.on('error', () => {})
  return () => {
    watcher.close()
    for (const timer of timers.values()) clearTimeout(timer)
  }
}

/** The agents' model, with the same per-call deadline and retries as the chat's. */
async function boardModelFor(deps: CliDeps) {
  const [{ LLMRegistry }, { getModel }, { ResilientLlm }, { usageRates }] = await Promise.all([import('@google/adk'), import('./agents/model.js'), import('./agents/resilient-llm.js'), import('./settings/ai.js')])
  const chosen = await getModel(deps.env)
  return new ResilientLlm(typeof chosen === 'string' ? LLMRegistry.newLlm(chosen) : chosen, {
    rates: usageRates(deps.env),
    onRetry: ({ attempt, attempts, reason }) => deps.log(`[next-observer] board model call: ${reason} — trying again (${attempt}/${attempts})`),
  })
}

/** The Client's choice of database for each Strategy: OBSERVE_STORAGE, or OBSERVE_<AUTH|RECORDS|TELEMETRY>_STORAGE. */
function chooseStorage(env: Env): StorageChoice {
  try { return storageChoice(env) } catch (error) { throw new CliError((error as Error).message) }
}

async function start(args: CliArgs, deps: CliDeps): Promise<{ collector: Collector; chatLine: string; setupUrl?: string; stop: () => Promise<void> }> {
  const chosen = chooseStorage(deps.env)
  if (args.serverless && [chosen.auth, chosen.records, chosen.telemetry].some((area) => area.storage !== 'postgres')) {
    throw new CliError('On a serverless platform the disk does not last: set OBSERVE_STORAGE=postgres and OBSERVE_DATABASE_URL.')
  }
  const ownerPostgres = chosen.auth.storage === 'postgres' ? chosen.auth.url : undefined
  // Semantic data is records: on PostgreSQL it goes to the records database, with SQLite to its own file.
  const semanticInRecords = Boolean(args.semanticDb) && chosen.records.storage === 'postgres'
  if (semanticInRecords && args.semanticDbGiven) {
    throw new CliError('--semantic-db names an SQLite file, but the records database is PostgreSQL: semantic data goes there. Remove --semantic-db.')
  }
  if (semanticInRecords && !args.authDb) {
    throw new CliError('Semantic data on PostgreSQL needs owner authentication (--auth-db or OBSERVE_DATA_DIR): the records database opens with it.')
  }
  if (args.authDb) {
    try { ownerTransport(args.host, args.publicUrl, args.apiKey) }
    catch (error) { throw new CliError((error as Error).message) }
  }
  const issuerUrl = deps.env.OBSERVE_REGISTRATION_URL
  const publicKeyFile = deps.env.OBSERVE_REGISTRATION_PUBLIC_KEY_FILE
  if ((issuerUrl || publicKeyFile) && !(args.authDb && issuerUrl && publicKeyFile)) {
    throw new CliError('Free registration requires owner authentication, OBSERVE_REGISTRATION_URL and OBSERVE_REGISTRATION_PUBLIC_KEY_FILE.')
  }
  const ownerEmail = deps.env.OBSERVE_OWNER_EMAIL
  const ownerPasswordFile = deps.env.OBSERVE_OWNER_PASSWORD_FILE
  if ((ownerEmail || ownerPasswordFile) && !(args.authDb && ownerEmail && ownerPasswordFile)) {
    throw new CliError('To provision an owner at startup, enable owner authentication and set OBSERVE_OWNER_EMAIL and OBSERVE_OWNER_PASSWORD_FILE.')
  }
  if (args.dataDirectory) await mkdir(args.dataDirectory, { recursive: true, mode: 0o700 })
  // An app's `.observe/` is git-ignored, so a fresh clone has none: SQLite cannot open a file in a missing folder.
  for (const file of args.serverless ? [] : [args.traceDb, semanticInRecords ? undefined : args.semanticDb, args.authDb]) if (file) await mkdir(dirname(file), { recursive: true, mode: 0o700 })
  /** Where boards go without a chosen RecordStore (no auth file): the trace file, as before, or memory. */
  let boardStore: RecordStore | undefined
  let traces: { close(): void | Promise<void> } | undefined
  let metricStorage: CollectorOptions['metricStorage']
  let ownerAuth: OwnerAuthStore | undefined
  let records: RecordStore | undefined
  let registration: InstallationRegistration | undefined
  let telemetry: TelemetrySettings | undefined
  try {
    if (args.authDb) {
      const { OwnerAuthStore } = await import('./auth/owner-store.js')
      ownerAuth = await OwnerAuthStore.open(args.authDb, { postgresUrl: ownerPostgres })
      // The Client gives the settings Contexts the RecordStore it chose; SQLite keeps them in the auth file, as before.
      records = chosen.records.storage === 'postgres'
        ? await (await import('./storage/postgres-record-store.js')).PostgresRecordStore.connect(chosen.records.url)
        : (await import('./storage/sqlite-record-store.js')).SqliteRecordStore.open(args.authDb)
      const registrationUrl = issuerUrl ?? (args.command === 'start' ? DEFAULT_REGISTRATION_URL : undefined)
      if (registrationUrl) {
        const { InstallationRegistration } = await import('./registration/client.js')
        const pem = publicKeyFile ? await readFile(resolve(deps.cwd, publicKeyFile), 'utf8') : DEFAULT_REGISTRATION_PUBLIC_KEY
        registration = await InstallationRegistration.connect(ownerAuth, registrationUrl, pem)
      }
      const code = ownerAuth.setupCode
      if (code && ownerEmail && ownerPasswordFile) {
        const password = await readFile(resolve(deps.cwd, ownerPasswordFile), 'utf8').catch(() => {
          throw new CliError('Could not read the initial owner password from OBSERVE_OWNER_PASSWORD_FILE.')
        })
        try {
          const session = await ownerAuth.setup(code, ownerEmail, password.replace(/\r?\n$/, ''))
          await ownerAuth.signOut(session)
        } catch (error) {
          // 409: another instance on the same database created the owner a moment earlier.
          if (!(error instanceof OwnerAuthError)) throw error
          if (error.status !== 409) throw new CliError(`Could not provision the first owner. ${error.message}`)
        }
      }
    }
    let storage: StorageAdapter = new MemoryStorage()
    const telemetryDb = chosen.telemetry
    if (records && (telemetryDb.storage !== 'sqlite' || args.traceDb)) {
      const { TelemetrySettings } = await import('./settings/telemetry.js')
      telemetry = await TelemetrySettings.open(records, deps.env, args.traceDb, args.traceRetentionDays)
      storage = telemetry.storage
      metricStorage = telemetry.metrics
      traces = telemetry
    } else if (telemetryDb.storage === 'clickhouse') {
      const { ClickHouseStorage } = await import('./collector/clickhouse-storage.js')
      const external = await ClickHouseStorage.connect({ url: telemetryDb.url, retentionDays: args.traceRetentionDays })
      storage = traces = external
      metricStorage = external.metrics
    } else if (telemetryDb.storage === 'postgres') {
      const { PostgresStorage } = await import('./collector/postgres-storage.js')
      const external = await PostgresStorage.connect({ url: telemetryDb.url, retentionDays: args.traceRetentionDays })
      storage = traces = external
      metricStorage = external.metrics
    } else if (args.traceDb) {
      const { SqliteStorage } = await import('./collector/sqlite-storage.js')
      const local = new SqliteStorage(args.traceDb, { retentionDays: args.traceRetentionDays })
      storage = traces = local
    }
    const backend = telemetry?.view().active ?? telemetryDb.storage
    const label = backend === 'clickhouse' ? 'ClickHouse' : backend === 'postgres' ? 'PostgreSQL' : args.traceDb
    if (!records) boardStore = (await import('./storage/sqlite-record-store.js')).SqliteRecordStore.open(args.traceDb ?? ':memory:')
    return await startWith(storage, args, deps, traces, records ?? boardStore!, label, metricStorage, ownerAuth, registration, telemetry, records,
      semanticInRecords ? records : undefined)
  } catch (error) {
    await records?.close()
    await ownerAuth?.close()
    await traces?.close()
    await boardStore?.close()
    throw error
  }
}

async function startWith(storage: StorageAdapter, args: CliArgs, deps: CliDeps,
  traces: { close(): void | Promise<void> } | undefined, boardStore: RecordStore, traceLabel?: string, metricStorage?: CollectorOptions['metricStorage'],
  ownerAuth?: OwnerAuthStore,
  registration?: InstallationRegistration,
  telemetry?: TelemetrySettings,
  records?: RecordStore,
  /** The records database semantic data goes to instead of its SQLite file. */
  semanticRecords?: RecordStore,
): Promise<{ collector: Collector; chatLine: string; setupUrl?: string; stop: () => Promise<void> }> {
  if (args.demo) await seedDemo(storage)
  const aiSettings = records && new (await import('./settings/ai.js')).AiSettings(records, deps.env)
  let modelEnv = (await aiSettings?.currentEnv()) ?? deps.env
  // `semantic` is created further down; the AI agents read it only during an investigation, once the collector runs.
  const goals: GoalsGetter = args.semanticDb ? () => semantic?.goals : undefined
  const first = await loadChat(storage, args.root, { ...deps, env: modelEnv }, false, goals)
  const chatLine = first.line
  // The collector keeps this object; a reload of observe.agents.* swaps what is behind it.
  let currentChat = first.chat
  const chat: CollectorOptions['chat'] = currentChat && { get mode() { return currentChat!.mode }, handle: (request, emit) => currentChat!.handle(request, emit) }
  const detector = deps.env.OBSERVE_DETECTOR === 'off' ? undefined : new AnomalyDetector()
  const lines = [chatLine]
  if (detector) {
    const o = detector.options
    lines.push(`  detector   errors > ${o.errorRate * 100}%, slow (>${o.slowMs}ms) > ${o.slowRate * 100}%, silence > ${o.noTrafficMs / 1000}s → agents investigate on their own`)
  } else lines.push('  detector   off (OBSERVE_DETECTOR=off)')
  let budget: InvestigationBudget
  try {
    budget = new InvestigationBudget(parseBudget(deps.env.OBSERVE_AUTO_INVESTIGATIONS))
  } catch (error) {
    throw new CliError((error as Error).message)
  }
  const { limit, periodMs } = budget.options
  lines.push(limit === 0 ? '  budget     0 — agents investigate only when asked (OBSERVE_AUTO_INVESTIGATIONS=0)' : `  budget     ${limit} investigation${limit === 1 ? '' : 's'} on their own per ${periodMs / 60_000} min (OBSERVE_AUTO_INVESTIGATIONS)`)
  // The detector switched off means "no investigations on their own" — for failing checks too. One watch for the whole
  // run: a reload of observe.checks.* keeps its cooldowns.
  const watch = detector ? new CheckWatch() : undefined
  // The tests' settings go where the boards go: the chosen database, else the trace file, else memory.
  const management = await CheckManagement.open(boardStore, args.root,
    Boolean((args.uiPassword || ownerAuth) && (deps.env.OBSERVE_PLAYWRIGHT_UPLOADS === 'on' || deps.env.OBSERVE_PLAYWRIGHT_RUNNER_SOCKET?.trim())))
  let current = await loadChecks(args.root, deps.env, args.nextArgs, watch, management)
  let previous: CheckRunner | undefined
  if (current.line) lines.push(current.line)
  if (args.demo) lines.push('  demo       "shop" scenario: v1 → v2 regression, inventory errors, catalog N+1, an error new in v2 — live v2 traffic every 2 s')
  lines.push(traceLabel ? `  traces     ${traceLabel} · kept ${args.traceRetentionDays ?? 14} days` : '  traces     in memory, lost on restart (--trace-db <file> keeps them)')
  lines.push(records ? '  boards     /boards · kept with the settings' : args.traceDb ? '  boards     /boards · kept with the traces'
    : '  boards     /boards · in memory, lost on restart (--trace-db <file> keeps them)')
  // Building boards by chat runs on the same model as the agents; with the mock model boards are made by hand.
  let boardModel = first.chat?.mode === 'real' ? await boardModelFor({ ...deps, env: modelEnv }) : undefined
  let modelConfigRevision = 0
  const activateAi = async (env: Env) => {
    const next = await loadChat(storage, args.root, { ...deps, env }, false, goals)
    const model = next.chat?.mode === 'real' ? await boardModelFor({ ...deps, env }) : undefined
    return () => {
      modelConfigRevision++
      modelEnv = env
      currentChat = next.chat
      boardModel = model
    }
  }
  if (!boardModel) lines.push('             building boards by chat needs a model (OBSERVE_AI=real)')
  if (args.semanticDb) lines.push(`  semantic   enabled · /semantic${semanticRecords ? ' · kept with the settings' : ''}`)
  const line = lines.join('\n')
  const taskWorkflow = args.semanticDb && deps.env.OBSERVE_TASK_WORKER_KEY ? (await import('./tasks/worker.js')).taskWorkflowConfig(deps.env) : undefined
  const semantic = args.semanticDb ? new (await import('./collector/semantic.js')).SemanticStore(semanticRecords ?? args.semanticDb) : undefined
  // --demo with Semantic: a week of shop visits with their server traces, and goals, so Goals has something to count.
  if (args.demo && semantic) {
    const visitSpans: NormalizedSpan[] = []
    const seeded = await (await import('./debug/demo-sessions.js')).seedDemoSessions(semantic, Date.now(), undefined, visitSpans)
    if (visitSpans.length) await storage.insertSpans(visitSpans)
    if (seeded) deps.log(`  demo       ${seeded} shop visits over 7 days in Semantic, with goals — /goals`)
  }
  try {
    // Read through `current` on every call, so the collector follows reloads of observe.checks.*.
    const checks: CollectorOptions['checks'] = {
      list: () => current.runner.list(),
      ...((ownerAuth || args.uiPassword || ['127.0.0.1', '::1', 'localhost'].includes(args.host)) ? {
        playwrightSpecs: () => management.playwrightSpecs(),
        playwrightUploads: management.uploadsEnabled,
        manage: async (action: unknown) => {
          await management.change(action, current.project, current.runner)
          watch?.discardInactive((name) => current.runner.isActive(name))
        },
      } : {}),
      // The previous runner's requests are still being exported for a few seconds after a reload — not traffic either.
      isCheckTrace: (traceId) => Boolean(current.runner?.isCheckTrace(traceId) || previous?.isCheckTrace(traceId)),
      checkOf: (traceId) => current.runner?.checkOf(traceId) ?? previous?.checkOf(traceId),
      runNow: (name) => current.runner?.runNow(name) ?? { started: false, reason: `no check named "${name}"` },
      get anomalies() {
        return watch && current.runner.isActive() ? () => watch.take().filter((anomaly) => !anomaly.check || current.runner.isActive(anomaly.check.name)) : undefined
      },
      ...(watch ? { rule: watch.rule } : {}),
    }
    const capture = args.captureDir ? new RunCapture(args.captureDir) : undefined
    if (args.performanceReportDir && !capture) throw new CliError('--performance-report-dir requires --capture-dir')
    const performanceReports = args.performanceReportDir && capture ? new PerformanceReports(args.performanceReportDir, capture) : undefined
    const collector = await startCollector({ listen: !args.serverless, port: args.port, host: args.host, apiKey: args.apiKey, uiPassword: args.uiPassword, ownerAuth, registration, publicUrl: args.publicUrl, standaloneOwnerSetup: args.command === 'start', storage, metricStorage, chat, detector, budget, checks, boards: new Boards(boardStore), get boardModel() { return boardModel }, aiSettings, ...(ownerAuth && records ? { n8n: ownerAuth.n8nSettings(records), mqtt: ownerAuth.mqttSettings(records), alerts: ownerAuth.telegramAlerts(records), ingestRejections: new IngestRejections(records), ingestKeys: new IngestKeys(records) } : {}), activateAi, telemetry, ...(semantic ? { semantic, semanticReplayUrl: deps.env.OBSERVE_SEMANTIC_REPLAY_URL, taskWorkflow } : {}), ...(capture ? { capture } : {}), ...(performanceReports ? { performanceReports } : {}) })
    if (!args.serverless) current.runner?.start()
    const stopDemo = args.demo ? startLiveDemo({ storage, detector }) : undefined

    // Reloads, one at a time. A file that does not load keeps what was running — with a line saying why. Trade-offs,
    // fine for a file people edit by hand: reloaded agents start new conversations; reloaded checks start a new runner
    // (fresh history, the start-up grace again).
    let stopped = false
    const reloadChecks = async () => {
      try {
        const next = await loadChecks(args.root, deps.env, args.nextArgs, watch, management, true)
        if (stopped) return // finished loading after stop(): starting it now would leave a timer nobody stops
        current.runner?.stop()
        previous = current.runner ?? previous
        current = next
        next.runner?.start()
        deps.log(next.line ? next.line.replace('  checks     ', '  checks     reloaded · ') : '  checks     reloaded · none')
      } catch (error) {
        deps.log(`  checks     ${(error as Error).message} — the previous checks keep running`)
      }
    }
    const reloadAgents = async () => {
      try {
        const revision = modelConfigRevision
        const next = await loadChat(storage, args.root, { ...deps, env: modelEnv }, true, goals)
        if (stopped || revision !== modelConfigRevision) return
        currentChat = next.chat
        deps.log(next.agents.replace('  agents     ', '  agents     reloaded · '))
      } catch (error) {
        deps.log(`  agents     ${(error as Error).message} — the previous specialists keep answering`)
      }
    }
    // One queue for both files: two imports must not overlap (importProjectFile swaps process.emitWarning meanwhile).
    let queue = Promise.resolve()
    const stopWatching = args.serverless ? () => {} : watchProjectFiles(args.root, (kind) => {
      queue = queue.then(kind === 'checks' ? reloadChecks : reloadAgents)
    })
    const code = ownerAuth?.setupCode
    const directSetup = args.command === 'start' && (args.publicUrl?.startsWith('https://')
      || (!args.publicUrl && ['127.0.0.1', '::1'].includes(args.host)))
    const setupUrl = code ? new URL(directSetup ? '/setup' : `/setup#setup=${code}`, args.publicUrl || collector.url).href : undefined
    return {
      collector,
      chatLine: line,
      setupUrl,
      stop: async () => {
        stopped = true
        stopWatching()
        stopDemo?.()
        current.runner?.stop()
        try { await collector.close() } finally { await records?.close(); await ownerAuth?.close(); await semantic?.close(); await traces?.close(); if (boardStore !== records) await boardStore.close() }
      },
    }
  } catch (error) {
    await semantic?.close()
    if ((error as NodeJS.ErrnoException).code === 'EADDRINUSE') {
      throw new CliError(`port ${args.port} is already in use — is another next-observer running? Use --port <n>`)
    }
    throw error
  }
}

/**
 * The observer `next-observer start` builds, for a serverless platform: from `env`, everything in PostgreSQL, owner
 * authentication and semantic data on, public (`0.0.0.0`: OBSERVE_API_KEY and an HTTPS OBSERVE_PUBLIC_URL required; the
 * URL defaults to Vercel's production URL). Requests go to `collector.handle`.
 */
export async function serverlessObserver(given: Env): Promise<Collector> {
  const cwd = process.cwd()
  // PostgreSQL is the only storage that lasts here, so a database URL alone chooses it.
  const env = !given.OBSERVE_STORAGE?.trim() && given.OBSERVE_DATABASE_URL?.trim() ? { ...given, OBSERVE_STORAGE: 'postgres' } : given
  // Vercel names the production domain (without a scheme) before anyone knows the project's URL.
  const vercel = env.VERCEL_PROJECT_PRODUCTION_URL?.trim()
  const publicUrl = env.OBSERVE_PUBLIC_URL?.trim() || (vercel ? `https://${vercel}` : undefined)
  // On PostgreSQL the auth path names no file and semantic data goes to the records database: ':memory:' only turns them on.
  const args: CliArgs = { command: 'start', serverless: true, root: cwd, port: 0, host: '0.0.0.0', apiKey: env.OBSERVE_API_KEY,
    authDb: ':memory:', publicUrl, semanticDb: ':memory:', demo: false, proxy: false, nextArgs: [] }
  const { collector } = await start(args, {
    env, cwd, log: (line) => console.log(line), shutdownSignal: new Promise(() => {}),
    spawn: () => { throw new Error('no child processes on a serverless platform') },
  })
  return collector
}

const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '::1'])

/** What protects the collector — and a warning when it listens beyond this machine with an open UI. */
export function authLines(args: Pick<CliArgs, 'host' | 'apiKey' | 'uiPassword' | 'authDb'>): string[] {
  const lines: string[] = []
  if (args.apiKey) lines.push('  auth       ingest: x-api-key required')
  if (args.authDb) lines.push('  auth       UI and API: owner sign-in required')
  else if (args.uiPassword) lines.push('  auth       UI, API and chat: password required')
  if (!LOCAL_HOSTS.has(args.host)) {
    if (!args.uiPassword && !args.authDb) lines.push(`  WARNING    listening on ${args.host}: the UI, traces and chat are open to anyone who can reach it — set --ui-password`)
    if (!args.apiKey) lines.push(`  WARNING    listening on ${args.host}: anyone can send traces — set --api-key`)
  }
  return lines
}

function banner(collector: Collector, extra: string[] = []): string {
  return [
    'next-observer',
    `  ui         ${collector.url}`,
    `  collector  ${collector.url}  (OTLP: /v1/traces, API: /api/traces, /api/operations, /api/services)`,
    ...extra,
  ].join('\n')
}

function announceStartup(args: CliArgs, deps: CliDeps, collector: Collector, lines: string[], setupUrl?: string): void {
  if (setupUrl) lines.push(`  owner setup  ${setupUrl}`)
  deps.log(banner(collector, lines))
  if (setupUrl?.startsWith('http://') && LOCAL_HOSTS.has(args.host)) deps.openOwnerSetup?.(setupUrl)
}

async function runCollector(args: CliArgs, deps: CliDeps): Promise<number> {
  const { collector, chatLine, setupUrl, stop } = await start(args, deps)
  announceStartup(args, deps, collector, [chatLine, ...authLines(args)], setupUrl)
  await deps.shutdownSignal
  await stop()
  return 0
}

async function runDev(args: CliArgs, deps: CliDeps): Promise<number> {
  const nextBin = resolveNextBin(args.root)
  const { collector, chatLine, setupUrl, stop } = await start(args, deps)
  announceStartup(args, deps, collector, [chatLine, `  app        ${['next dev', ...args.nextArgs].join(' ')} in ${args.root}`], setupUrl)

  const child = deps.spawn(process.execPath, [nextBin, 'dev', ...args.nextArgs], {
    cwd: args.root,
    stdio: 'inherit',
    // Points both register() and the /__observe browser proxy (withObserve) at this collector.
    // Next's global types make NODE_ENV required on ProcessEnv; a plain env map is what spawn really takes.
    env: { ...deps.env, OBSERVE_ENDPOINT: collector.url } as unknown as NodeJS.ProcessEnv,
  })
  const exited = new Promise<number>((resolveExit) => {
    child.once('exit', (code) => resolveExit(code ?? 0))
    child.once('error', () => resolveExit(1))
  })

  const first = await Promise.race([exited.then((code) => ({ code })), deps.shutdownSignal.then(() => null)])
  let code: number
  if (first) {
    code = first.code
  } else {
    if (child.exitCode === null) child.kill('SIGTERM')
    await exited
    code = 0
  }
  await stop()
  return code
}

/** "^0.2" for 0.2.x — the range the app's "observe" script asks npx for. */
function ownRange(): string {
  const { version } = createRequire(import.meta.url)('../package.json') as { version: string }
  const [major, minor] = version.split('.')
  return major === '0' ? `^0.${minor}` : `^${major}`
}

async function runInit(args: CliArgs, deps: CliDeps): Promise<number> {
  const runInstall = (root: string, pm: PackageManager, installCommand: string[]) =>
    new Promise<boolean>((resolveInstall) => {
      const child = deps.spawn(pm, installCommand, { cwd: root, stdio: 'inherit', shell: process.platform === 'win32' })
      child.once('exit', (code) => resolveInstall(code === 0))
      child.once('error', () => resolveInstall(false))
    })
  // From the cache first (a workshop's Wi-Fi). The cache can be inconsistent right after a release — npm then fails
  // with "No matching version" although the registry has it — so a failure is tried once more the plain way.
  const install = async (root: string, pm: PackageManager) => {
    const preferred = installArgs(pm)
    const plain = preferred.filter((arg) => arg !== '--prefer-offline')
    return (await runInstall(root, pm, preferred)) || (plain.length !== preferred.length && (await runInstall(root, pm, plain)))
  }
  let changes: InitChange[]
  try {
    changes = await (deps.init ?? init)({ root: args.root, proxy: args.proxy, observerRange: ownRange(), install })
  } catch (error) {
    throw new CliError((error as Error).message)
  }
  const width = Math.max(...changes.map((c) => c.file.length))
  deps.log(['next-observer init', ...changes.map((c) => `  ${c.action.padEnd(9)} ${c.file.padEnd(width)}  ${c.note}`)].join('\n'))
  const manual = changes.filter((c) => c.action === 'manual').length
  const start = `${detectPackageManager(args.root)} run observe`
  deps.log(
    manual
      ? `\n${manual} step(s) to do by hand (above). Then: ${start}`
      : `\nDone. Start the app with the observer:  ${start}   — traces and the AI agents' chat at http://127.0.0.1:4318`,
  )
  return 0
}

export async function run(argv: string[], deps: CliDeps): Promise<number> {
  try {
    if (argv[0] === 'registration-server') {
      if (argv.length !== 1) throw new CliError('expected registration-server')
      const { runRegistrationIssuer } = await import('./registration/command.js')
      return await runRegistrationIssuer(deps.env, deps.cwd, deps.log, deps.shutdownSignal)
    }
    if (argv[0] === 'owner') {
      if (argv[1] !== 'reset-password') throw new CliError('expected owner reset-password')
      const { values } = parseArgs({ args: argv.slice(2), options: { 'auth-db': { type: 'string' } } })
      const auth = chooseStorage(deps.env).auth
      const postgresUrl = auth.storage === 'postgres' ? auth.url : undefined
      // With the owner in PostgreSQL no local file is needed: the settings it would hold are not touched here.
      let path = ':memory:'
      if (!postgresUrl) {
        const authDb = values['auth-db'] ?? deps.env.OBSERVE_AUTH_DB
        if (!authDb) throw new CliError('Set OBSERVE_AUTH_DB or pass --auth-db for the existing owner database.')
        path = resolve(deps.cwd, authDb)
        if (!existsSync(path)) throw new CliError('The specified owner database does not exist.')
      }
      if (!deps.readOwnerPassword) throw new CliError('Pipe the new password to this command.')
      const { OwnerAuthStore } = await import('./auth/owner-store.js')
      const owner = await OwnerAuthStore.open(path, { postgresUrl })
      try {
        await owner.resetPassword(await deps.readOwnerPassword())
      } catch (error) {
        throw new CliError((error as Error).message)
      } finally {
        await owner.close()
      }
      deps.log('Owner password updated. Existing sessions were revoked.')
      return 0
    }
    if (argv[0] === 'migrate-traces') {
      const { values } = parseArgs({ args: argv.slice(1), options: { from: { type: 'string' } } })
      const telemetry = chooseStorage(deps.env).telemetry
      if (!values.from || telemetry.storage === 'sqlite') {
        throw new CliError('migrate-traces requires --from and OBSERVE_TELEMETRY_STORAGE (or OBSERVE_STORAGE) set to postgres or clickhouse.')
      }
      const retention = deps.env.OBSERVE_TRACE_RETENTION_DAYS
      const retentionDays = retention === undefined ? undefined : Number(retention)
      const { migrateSqliteTracesTo } = await import('./collector/migrate-traces.js')
      const counts = await migrateSqliteTracesTo(resolve(deps.cwd, values.from), retentionDays, async () => {
        if (telemetry.storage === 'clickhouse') {
          const { ClickHouseStorage } = await import('./collector/clickhouse-storage.js')
          return ClickHouseStorage.connect({ url: telemetry.url, retentionDays })
        }
        const { PostgresStorage } = await import('./collector/postgres-storage.js')
        return PostgresStorage.connect({ url: telemetry.url, retentionDays, migration: true })
      })
      deps.log(`Read ${counts.read} spans, copied ${counts.copied}, already present ${counts.read - counts.copied}.`)
      return 0
    }
    if (argv[0] === 'playwright-runner') {
      if (argv.length !== 2 || argv[1] !== 'setup') throw new CliError('expected playwright-runner setup')
      const context = fileURLToPath(new URL('../playwright-runner', import.meta.url))
      const code = await new Promise<number>((resolveSetup) => {
        const child = deps.spawn('docker', ['build', '-t', PLAYWRIGHT_RUNNER_IMAGE, context], { stdio: 'inherit' })
        child.once('exit', (code) => resolveSetup(code ?? 1))
        child.once('error', () => resolveSetup(1))
      })
      deps.log(code === 0
        ? 'Playwright runner ready. Start Observer with OBSERVE_PLAYWRIGHT_UPLOADS=on and OBSERVE_UI_PASSWORD set.'
        : 'Playwright runner setup failed. Verify Docker is installed and available to the Observer user.')
      return code
    }
    if (argv[0] === 'task-worker') {
      const { runTaskWorker } = await import('./tasks/worker.js')
      return await runTaskWorker(argv.slice(1), deps.env, deps.cwd, deps.log, deps.shutdownSignal)
    }
    const args = parseCliArgs(argv, deps.env, deps.cwd)
    if (args.command === 'help') {
      deps.log(HELP)
      return 0
    }
    if (args.command === 'init') return await runInit(args, deps)
    return await (args.command === 'dev' ? runDev(args, deps) : runCollector(args, deps))
  } catch (error) {
    if (!(error instanceof CliError)) throw error
    deps.log(`next-observer: ${error.message}\n\n${HELP}`)
    return 1
  }
}
