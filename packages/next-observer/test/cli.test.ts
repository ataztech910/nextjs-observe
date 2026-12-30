import { EventEmitter } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ChildProcess, SpawnOptions } from 'node:child_process'
import { describe, expect, it } from 'vitest'
import { appUrl, CliError, HELP, parseCliArgs, run, type CliDeps, type Env } from '../src/cli.js'
import { startCollector } from '../src/collector/index.js'

// A project dir with a resolvable `next` package, like a real app after npm install.
function fixtureApp(withNext = true): string {
  const root = mkdtempSync(join(tmpdir(), 'nxo-app-'))
  writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'fixture-app' }))
  if (withNext) {
    mkdirSync(join(root, 'node_modules', 'next', 'dist', 'bin'), { recursive: true })
    writeFileSync(join(root, 'node_modules', 'next', 'package.json'), JSON.stringify({ name: 'next', version: '16.0.0' }))
    writeFileSync(join(root, 'node_modules', 'next', 'dist', 'bin', 'next'), '')
  }
  return root
}

class FakeChild extends EventEmitter {
  exitCode: number | null = null
  killedWith: string | null = null
  kill(signal: string) {
    this.killedWith = signal
    setImmediate(() => this.emit('exit', null, signal))
    return true
  }
  exit(code: number) {
    this.exitCode = code
    this.emit('exit', code, null)
  }
}

function harness(env: Env = {}) {
  const logs: string[] = []
  const spawned: { command: string; args: string[]; options: SpawnOptions; child: FakeChild }[] = []
  let stop!: (signal: string) => void
  const deps: CliDeps = {
    env,
    cwd: '/work',
    log: (line) => logs.push(line),
    spawn: (command, args, options) => {
      const child = new FakeChild()
      spawned.push({ command, args, options, child })
      return child as unknown as ChildProcess
    },
    shutdownSignal: new Promise((resolve) => (stop = resolve)),
  }
  const collectorUrl = () => logs.join('\n').match(/collector\s+(http:\/\/\S+)/)?.[1]
  return { deps, logs, spawned, stop: (s = 'SIGINT') => stop(s), collectorUrl }
}

const until = async (condition: () => unknown) => {
  for (let i = 0; i < 200 && !condition(); i++) await new Promise((r) => setTimeout(r, 5))
  if (!condition()) throw new Error('condition not met')
}
const reachable = (url: string) => fetch(`${url}/health`).then(() => true, () => false)

describe('parseCliArgs', () => {
  it('starts the standalone app without a command and still accepts --help', () => {
    expect(parseCliArgs([], { OBSERVE_DATA_DIR: '/work/observer-data' }, '/work')).toMatchObject({
      command: 'start', traceDb: '/work/observer-data/traces.sqlite',
      authDb: '/work/observer-data/traces.sqlite.auth.sqlite', semanticDb: '/work/observer-data/semantic.sqlite',
    })
    expect(parseCliArgs(['--help'], {}, '/work').command).toBe('help')
    expect(parseCliArgs(['dev', '-h'], {}, '/work').command).toBe('help')
  })

  it('resolves --root against cwd and passes args after -- to next dev', () => {
    expect(parseCliArgs(['dev', '--root', 'apps/web', '--', '-p', '3100'], {}, '/work')).toEqual({
      command: 'dev',
      root: '/work/apps/web',
      port: 4318,
      host: '127.0.0.1',
      apiKey: undefined,
      demo: false,
      proxy: false,
      nextArgs: ['-p', '3100'],
    })
    expect(parseCliArgs(['dev', '--root=apps/web'], {}, '/work').root).toBe('/work/apps/web')
  })

  it('reads env for cloud use, flags win over env', () => {
    const env = { OBSERVE_ROOT: 'site', OBSERVE_PORT: '9000', OBSERVE_HOST: '0.0.0.0', OBSERVE_API_KEY: 'k' }
    expect(parseCliArgs(['collector'], env, '/work')).toMatchObject({ root: '/work/site', port: 9000, host: '0.0.0.0', apiKey: 'k' })
    expect(parseCliArgs(['collector', '--port', '9100'], env, '/work').port).toBe(9100)
  })

  it('keeps traces on disk with --trace-db (or OBSERVE_TRACE_DB) for the days it is told', () => {
    expect(parseCliArgs(['collector', '--trace-db', 'data/traces.sqlite'], {}, '/work')).toMatchObject({ traceDb: '/work/data/traces.sqlite' })
    expect(parseCliArgs(['collector'], {}, '/work')).not.toHaveProperty('traceDb')
    const env = { OBSERVE_TRACE_DB: '/var/traces.sqlite', OBSERVE_TRACE_RETENTION_DAYS: '30' }
    expect(parseCliArgs(['collector'], env, '/work')).toMatchObject({ traceDb: '/var/traces.sqlite', traceRetentionDays: 30 })
    expect(parseCliArgs(['collector', '--trace-retention-days', '7'], env, '/work').traceRetentionDays).toBe(7)
    for (const bad of ['0', '-1', 'abc']) expect(() => parseCliArgs(['collector', `--trace-retention-days=${bad}`], {}, '/w')).toThrow(`invalid trace retention "${bad}"`)
    expect(() => parseCliArgs(['collector'], { OBSERVE_TRACE_RETENTION_DAYS: 'never' }, '/w')).toThrow('invalid trace retention "never"')
  })

  it('rejects bad input with CliError', () => {
    expect(() => parseCliArgs(['deploy'], {}, '/w')).toThrow(CliError)
    expect(() => parseCliArgs(['dev', '--port', 'abc'], {}, '/w')).toThrow('invalid port "abc"')
    expect(() => parseCliArgs(['dev', '--port', '70000'], {}, '/w')).toThrow(CliError)
    expect(() => parseCliArgs(['dev', '--nope'], {}, '/w')).toThrow(CliError)
  })
})

describe('run: help and errors', () => {
  it('prints help and exits 0', async () => {
    const h = harness()
    expect(await run(['--help'], h.deps)).toBe(0)
    expect(h.logs).toEqual([HELP])
  })

  it('prints the error plus help and exits 1', async () => {
    const h = harness()
    expect(await run(['deploy'], h.deps)).toBe(1)
    expect(h.logs[0]).toMatch(/^next-observer: unknown command "deploy"/)
  })

  it('explains a busy port', async () => {
    const busy = await startCollector({ port: 0 })
    try {
      const h = harness()
      expect(await run(['collector', '--port', String(busy.port)], h.deps)).toBe(1)
      expect(h.logs[0]).toContain(`port ${busy.port} is already in use`)
    } finally {
      await busy.close()
    }
  })
})

describe('run collector', () => {
  it('serves until the shutdown signal, then closes', async () => {
    const h = harness({ OBSERVE_API_KEY: 'secret' })
    const exit = run(['collector', '--port', '0'], h.deps)
    await until(h.collectorUrl)
    const url = h.collectorUrl()!
    expect(await reachable(url)).toBe(true)
    expect(h.logs[0]).toContain('x-api-key required')
    const unauthorized = await fetch(`${url}/v1/traces`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
    expect(unauthorized.status).toBe(401)

    h.stop()
    expect(await exit).toBe(0)
    expect(await reachable(url)).toBe(false)
  })
})

describe('standalone owner setup', () => {
  it('creates an owner from the local browser without a setup code and refuses forwarded setup', async () => {
    const home = mkdtempSync(join(tmpdir(), 'nxo-standalone-'))
    const h = harness({ OBSERVE_DATA_DIR: join(home, 'data') })
    const opened: string[] = []
    h.deps.openOwnerSetup = (url) => { opened.push(url) }
    const running = run(['--port', '0'], h.deps)
    try {
      await until(h.collectorUrl)
      const origin = h.collectorUrl()!
      expect(opened).toEqual([`${origin}/setup`])
      const status = (headers?: HeadersInit) => fetch(origin + '/api/auth/status', { headers }).then(res => res.json())
      expect(await status()).toMatchObject({ enabled: true, setupRequired: true, setupWithoutCode: true })
      const forwarded = { 'x-forwarded-host': 'public.example.test' }
      expect(await status(forwarded)).not.toHaveProperty('setupWithoutCode')
      const setup = (extra: HeadersInit = {}) => fetch(origin + '/api/auth/setup', {
        method: 'POST', headers: { origin, 'content-type': 'application/json', ...extra },
        body: JSON.stringify({ email: 'owner@example.test', password: 'A long fixture password 7' }),
      })
      const rejected = await setup(forwarded)
      expect(rejected.status).toBe(401)
      expect(await status()).toMatchObject({ setupRequired: true })
      const created = await setup()
      expect(created.status).toBe(200)
      const cookie = created.headers.get('set-cookie')!.split(';')[0]
      expect(await status({ cookie })).toMatchObject({ setupRequired: false, registrationRequired: true })
      expect((await setup()).status).toBe(409)
    } finally {
      h.stop()
      expect(await running).toBe(0)
    }
  })

  it('explains invalid owner provisioning credentials without printing the password', async () => {
    const home = mkdtempSync(join(tmpdir(), 'nxo-invalid-owner-'))
    const passwordPath = join(home, 'password')
    writeFileSync(passwordPath, 'short-test\n', { mode: 0o600 })
    const h = harness({ OBSERVE_OWNER_EMAIL: 'owner@example.test', OBSERVE_OWNER_PASSWORD_FILE: passwordPath })
    expect(await run(['collector', '--port', '0', '--auth-db', join(home, 'owner.sqlite')], h.deps)).toBe(1)
    expect(h.logs.join('')).toContain('Could not provision the first owner. Enter at least 12 password characters')
    expect(h.logs.join('')).not.toContain('short-test')
  })

  it('stops on a storage choice without a Concrete Strategy, naming the variable', async () => {
    const home = mkdtempSync(join(tmpdir(), 'nxo-owner-store-'))
    for (const [env, message] of [
      [{ OBSERVE_STORAGE: 'postgres' }, 'OBSERVE_STORAGE=postgres needs OBSERVE_AUTH_DATABASE_URL or OBSERVE_DATABASE_URL.'],
      [{ OBSERVE_AUTH_STORAGE: 'clickhouse', OBSERVE_AUTH_DATABASE_URL: 'https://ch.example.test' }, 'OBSERVE_AUTH_STORAGE must be sqlite or postgres. ClickHouse keeps telemetry only.'],
      [{ OBSERVE_RECORDS_STORAGE: 'redis' }, 'OBSERVE_RECORDS_STORAGE must be sqlite or postgres.'],
    ] as const) {
      const h = harness(env)
      expect(await run(['collector', '--port', '0', '--auth-db', join(home, 'owner.sqlite')], h.deps)).toBe(1)
      expect(h.logs.join('')).toContain(message)
      const reset = harness(env)
      expect(await run(['owner', 'reset-password'], reset.deps)).toBe(1)
      expect(reset.logs.join('')).toContain(message)
    }
  })

  it('keeps semantic data in the records database on PostgreSQL: a semantic file or no records database stops the start', async () => {
    const home = mkdtempSync(join(tmpdir(), 'nxo-semantic-records-'))
    const env = { OBSERVE_STORAGE: 'postgres', OBSERVE_DATABASE_URL: 'postgres://db.example.test/observer' }
    const given = harness(env)
    expect(await run(['collector', '--port', '0', '--auth-db', join(home, 'owner.sqlite'), '--semantic-db', join(home, 'semantic.sqlite')], given.deps)).toBe(1)
    expect(given.logs.join('')).toContain('--semantic-db names an SQLite file, but the records database is PostgreSQL')
    const unsigned = harness({ ...env, OBSERVE_DATA_DIR: home })
    expect(await run(['start', '--port', '0', '--demo'], unsigned.deps)).toBe(1)
    expect(unsigned.logs.join('')).toContain('Semantic data on PostgreSQL needs owner authentication')
    expect(existsSync(join(home, 'semantic.sqlite'))).toBe(false)
  })

  it('migrates traces only to an external telemetry database chosen by the Client', async () => {
    for (const env of [{}, { OBSERVE_STORAGE: 'postgres', OBSERVE_DATABASE_URL: 'postgres://db.example.test/observer', OBSERVE_TELEMETRY_STORAGE: 'sqlite' }]) {
      const h = harness(env)
      expect(await run(['migrate-traces', '--from', 'traces.sqlite'], h.deps)).toBe(1)
      expect(h.logs.join('')).toContain('migrate-traces requires --from and OBSERVE_TELEMETRY_STORAGE (or OBSERVE_STORAGE) set to postgres or clickhouse.')
    }
    const h = harness({ OBSERVE_POSTGRES_URL: 'postgres://db.example.test/observer' })
    expect(await run(['migrate-traces', '--from', 'traces.sqlite'], h.deps)).toBe(1)
    expect(h.logs.join('')).toContain('migrate-traces requires --from')
  })

  it('provisions a public owner with a mounted password file before serving requests', async () => {
    const home = mkdtempSync(join(tmpdir(), 'nxo-provisioned-owner-'))
    const passwordPath = join(home, 'password')
    writeFileSync(passwordPath, 'A long fixture password 7\n', { mode: 0o600 })
    const publicUrl = 'https://observer.example.test'
    const h = harness({
      OBSERVE_PUBLIC_URL: publicUrl, OBSERVE_API_KEY: 'test-ingest',
      OBSERVE_OWNER_EMAIL: 'owner@example.test', OBSERVE_OWNER_PASSWORD_FILE: passwordPath,
    })
    const running = run(['collector', '--port', '0', '--auth-db', join(home, 'owner.sqlite')], h.deps)
    try {
      await until(h.collectorUrl)
      const origin = h.collectorUrl()!
      expect(h.logs[0]).not.toContain('owner setup')
      const page = await fetch(origin, { redirect: 'manual' })
      expect(page.headers.get('location')).toBe('/login?returnTo=%2F')
      const login = await fetch(origin + '/api/auth/login', {
        method: 'POST', headers: { origin: publicUrl, 'content-type': 'application/json' },
        body: JSON.stringify({ email: 'owner@example.test', password: 'A long fixture password 7' }),
      })
      expect(login.status).toBe(200)
      expect(login.headers.get('set-cookie')).toContain('Secure')
    } finally {
      h.stop()
      expect(await running).toBe(0)
    }
  })
})

describe('run collector with --trace-db', () => {
  it('still has the traces after a restart', async () => {
    const db = join(mkdtempSync(join(tmpdir(), 'nxo-traces-')), 'traces.sqlite')
    const trace = {
      resourceSpans: [{
        resource: { attributes: [{ key: 'service.name', value: { stringValue: 'shop' } }] },
        scopeSpans: [{ scope: { name: 'test' }, spans: [{
          traceId: 'ab'.repeat(16), spanId: 'cd'.repeat(8), name: 'GET /checkout', kind: 2,
          startTimeUnixNano: '1800000000000000000', endTimeUnixNano: '1800000000250000000',
        }] }],
      }],
    }
    const first = harness()
    const opened: string[] = []
    first.deps.openOwnerSetup = (url) => { opened.push(url) }
    const running = run(['collector', '--port', '0', '--trace-db', db], first.deps)
    await until(first.collectorUrl)
    expect(first.logs[0]).toContain(`traces     ${db} · kept 14 days`)
    expect(first.logs[0]).toContain('boards     /boards · kept with the settings')
    const origin = first.collectorUrl()!
    const link = new URL(first.logs[0].match(/owner setup\s+(https?:\/\/\S+)/)![1])
    expect(link.origin).toBe(origin)
    expect(link.pathname).toBe('/setup')
    expect(link.search).toBe('')
    expect(opened).toEqual([link.href])
    const code = new URLSearchParams(link.hash.slice(1)).get('setup')
    expect(code).toMatch(/^[A-Za-z0-9_-]{43}$/)
    const owner = await fetch(`${origin}/api/auth/setup`, { method: 'POST',
      headers: { 'content-type': 'application/json', origin },
      body: JSON.stringify({ code, email: 'owner@example.test', password: 'A long fixture password 7' }) })
    expect(owner.status).toBe(200)
    const cookie = owner.headers.get('set-cookie')!.split(';')[0]
    const board = await fetch(`${origin}/api/boards`, { method: 'POST', headers: { 'content-type': 'application/json', origin, cookie }, body: JSON.stringify({ title: 'Kept board' }) })
    expect(board.status).toBe(201)
    const sent = await fetch(`${first.collectorUrl()}/v1/traces`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(trace) })
    expect(sent.status).toBe(200)
    first.stop()
    expect(await running).toBe(0)

    const second = harness()
    second.deps.openOwnerSetup = (url) => { opened.push(url) }
    const again = run(['collector', '--port', '0', '--trace-db', db], second.deps)
    await until(second.collectorUrl)
    expect(second.logs[0]).not.toContain('owner setup')
    expect(opened).toEqual([link.href])
    const traces = (await (await fetch(`${second.collectorUrl()}/api/traces`, { headers: { cookie } })).json()) as { traceId: string; rootName: string; durationMs: number }[]
    expect(traces).toMatchObject([{ traceId: 'ab'.repeat(16), rootName: 'GET /checkout', durationMs: 250 }])
    expect(await (await fetch(`${second.collectorUrl()}/api/boards`, { headers: { cookie } })).json()).toMatchObject([{ title: 'Kept board' }])
    second.stop()
    expect(await again).toBe(0)
  })

  it('creates the folders of its database files (an app\'s git-ignored .observe/ on a fresh clone)', async () => {
    const folder = join(mkdtempSync(join(tmpdir(), 'nxo-fresh-')), 'app', '.observe')
    const h = harness()
    h.deps.openOwnerSetup = () => {}
    const running = run(['collector', '--port', '0', '--trace-db', join(folder, 'traces.db'), '--semantic-db', join(folder, 'semantic.db')], h.deps)
    try {
      await until(h.collectorUrl)
      expect(readdirSync(folder).sort()).toEqual(expect.arrayContaining(['semantic.db', 'traces.db', 'traces.db.auth.sqlite']))
    } finally {
      h.stop()
      expect(await running).toBe(0)
    }
  })

  it('prints the public HTTPS setup link without trying to open a browser on the server', async () => {
    const db = join(mkdtempSync(join(tmpdir(), 'nxo-public-owner-')), 'owner.sqlite')
    const h = harness({ OBSERVE_PUBLIC_URL: 'https://observer.example.test', OBSERVE_API_KEY: 'test-ingest' })
    const opened: string[] = []
    h.deps.openOwnerSetup = (url) => { opened.push(url) }
    const running = run(['collector', '--port', '0', '--auth-db', db], h.deps)
    try {
      await until(h.collectorUrl)
      expect(h.logs[0]).toMatch(/owner setup +https:\/\/observer\.example\.test\/setup#setup=[A-Za-z0-9_-]{43}/)
      expect(opened).toEqual([])
    } finally {
      h.stop()
      expect(await running).toBe(0)
    }
  })

  it('says traces are in memory without it', async () => {
    const h = harness()
    const running = run(['collector', '--port', '0'], h.deps)
    await until(h.collectorUrl)
    expect(h.logs[0]).toContain('traces     in memory, lost on restart (--trace-db <file> keeps them)')
    expect(h.logs[0]).toContain('boards     /boards · in memory, lost on restart (--trace-db <file> keeps them)')
    h.stop()
    expect(await running).toBe(0)
  })
})

describe('run dev', () => {
  it('starts the collector, then next dev in the app with OBSERVE_ENDPOINT pointing at it', async () => {
    const root = fixtureApp()
    const h = harness({ PATH: '/bin', OBSERVE_ENDPOINT: 'https://prod.example.com' })
    const exit = run(['dev', '--root', root, '--port', '0', '--', '-p', '3100'], h.deps)
    await until(() => h.spawned.length)

    const [{ command, args, options, child }] = h.spawned
    expect(command).toBe(process.execPath)
    // require.resolve returns the real path (on macOS tmpdir is a symlink to /private/var)
    expect(args).toEqual([join(realpathSync(root), 'node_modules', 'next', 'dist', 'bin', 'next'), 'dev', '-p', '3100'])
    expect(options.cwd).toBe(root)
    expect(options.stdio).toBe('inherit')
    expect(options.env).toMatchObject({ PATH: '/bin', OBSERVE_ENDPOINT: h.collectorUrl() })
    expect(await reachable(h.collectorUrl()!)).toBe(true)

    child.exit(3)
    expect(await exit).toBe(3)
    expect(await reachable(h.collectorUrl()!)).toBe(false)
  })

  it('on Ctrl+C stops next dev and the collector', async () => {
    const h = harness()
    const exit = run(['dev', '--root', fixtureApp(), '--port', '0'], h.deps)
    await until(() => h.spawned.length)
    h.stop('SIGINT')
    expect(await exit).toBe(0)
    expect(h.spawned[0].child.killedWith).toBe('SIGTERM')
    expect(await reachable(h.collectorUrl()!)).toBe(false)
  })

  it('fails clearly without package.json or without next, and starts nothing', async () => {
    const empty = mkdtempSync(join(tmpdir(), 'nxo-empty-'))
    const h1 = harness()
    expect(await run(['dev', '--root', empty, '--port', '0'], h1.deps)).toBe(1)
    expect(h1.logs[0]).toContain('no package.json')

    const h2 = harness()
    expect(await run(['dev', '--root', fixtureApp(false), '--port', '0'], h2.deps)).toBe(1)
    expect(h2.logs[0]).toContain('next is not installed')
    expect([...h1.spawned, ...h2.spawned]).toHaveLength(0)
  })
})

describe('chat in the CLI', () => {
  it('enables chat in mock mode when @google/adk is installed', async () => {
    const h = harness({})
    const exit = run(['collector', '--port', '0'], h.deps)
    await until(h.collectorUrl)
    expect(h.logs[0]).toMatch(/chat\s+mock\s+\(OBSERVE_AI=real for a real model\)/)
    expect(await (await fetch(`${h.collectorUrl()}/api/chat`)).json()).toEqual({ enabled: true, mode: 'mock', budget: { limit: 5, periodMs: 3_600_000, used: 0, nextAtMs: null, byType: {} } })
    h.stop()
    expect(await exit).toBe(0)
  })

  it('fails clearly on a bad OBSERVE_AI', async () => {
    const bad = harness({ OBSERVE_AI: 'bogus' })
    expect(await run(['collector', '--port', '0'], bad.deps)).toBe(1)
    expect(bad.logs[0]).toContain('OBSERVE_AI must be "mock" or "real"')
  })
})

describe('project agents (observe.agents.*)', () => {
  const cacheAgent = `{ name: 'cache_agent', description: 'Cache specialist', instruction: 'Check versions.', tools: ['get_services'] }`

  function project(files: Record<string, string>): string {
    const root = fixtureApp(false)
    for (const [name, content] of Object.entries(files)) writeFileSync(join(root, name), content)
    return root
  }

  async function start(root: string) {
    const h = harness({})
    const exit = run(['collector', '--port', '0', '--root', root], h.deps)
    return { h, exit }
  }

  it('loads a .ts file, merges it with the built-ins and lists it in the banner', async () => {
    // Type annotations prove the file goes through TypeScript stripping, not plain JS.
    const root = project({ 'observe.agents.ts': `const agents: object[] = [${cacheAgent}, { name: 'latency_agent', description: 'Mine', instruction: 'Mine.', tools: ['compare_versions'] as string[] }]\nexport default agents\n` })
    const { h, exit } = await start(root)
    await until(h.collectorUrl)
    expect(h.logs[0]).toContain('  agents     observe.agents.ts: cache_agent, latency_agent (replaces built-in); built-in: error_agent, traffic_agent')

    const response = await fetch(`${h.collectorUrl()}/api/chat`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ question: 'What is going on?' }) })
    const body = await response.text()
    expect(body).toContain('"agent":"cache_agent","tool":"get_services"')
    expect(body).toContain('"agent":"latency_agent","tool":"compare_versions"')
    expect(body).not.toContain('"agent":"latency_agent","tool":"get_operation_stats"')
    h.stop()
    expect(await exit).toBe(0)
  })

  it('accepts a single default export from .mjs', async () => {
    const { h, exit } = await start(project({ 'observe.agents.mjs': `export default ${cacheAgent}\n` }))
    await until(h.collectorUrl)
    expect(h.logs[0]).toContain('observe.agents.mjs: cache_agent; built-in: latency_agent, error_agent, traffic_agent')
    h.stop()
    expect(await exit).toBe(0)
  })

  it('an empty list says there are no specialists of its own yet', async () => {
    const { h, exit } = await start(project({ 'observe.agents.mjs': 'export default []\n' }))
    await until(h.collectorUrl)
    expect(h.logs[0]).toContain('  agents     observe.agents.mjs: no specialists of your own yet; built-in: latency_agent, error_agent, traffic_agent')
    h.stop()
    expect(await exit).toBe(0)
  })

  it('without a file the banner has no agents line', async () => {
    const { h, exit } = await start(project({}))
    await until(h.collectorUrl)
    expect(h.logs[0]).not.toMatch(/^  agents /m)
    h.stop()
    expect(await exit).toBe(0)
  })

  it.each([
    [{ 'observe.agents.mjs': `export default [{ ${cacheAgent.slice(1, -1)}, tools: ['run_sql'] }]` }, 'observe.agents.mjs: specialist "cache_agent": unknown tools run_sql'],
    [{ 'observe.agents.mjs': `export default [${cacheAgent}, ${cacheAgent}]` }, 'observe.agents.mjs: specialist "cache_agent" is defined twice'],
    [{ 'observe.agents.mjs': 'export const x = 1' }, 'observe.agents.mjs: export default an array of specialists { name, description, instruction, tools }'],
    [{ 'observe.agents.mjs': 'export default [' }, 'observe.agents.mjs: '],
    [{ 'observe.agents.mjs': `export default ${cacheAgent}`, 'observe.agents.ts': `export default ${cacheAgent}` }, 'found observe.agents.ts and observe.agents.mjs'],
  ])('fails with a clear message %#', async (files, message) => {
    const h = harness({})
    expect(await run(['collector', '--port', '0', '--root', project(files)], h.deps)).toBe(1)
    expect(h.logs[0]).toContain(message)
  })
})

describe('project checks (observe.checks.*)', () => {
  function project(files: Record<string, string>, withNext = false): string {
    const root = fixtureApp(withNext)
    for (const [name, content] of Object.entries(files)) writeFileSync(join(root, name), content)
    return root
  }
  const checks = async (h: ReturnType<typeof harness>) => (await (await fetch(`${h.collectorUrl()}/api/checks`)).json()).checks

  it('loads a .ts file, lists it in the banner and serves the checks at /api/checks', async () => {
    const root = project({ 'observe.checks.ts': `const checks: object[] = [{ name: 'catalog answers', url: '/api/products', expect: { status: 200, maxMs: 500 } }, { name: 'docs', url: 'https://example.com/docs', everySeconds: 300 }]\nexport default checks\n` })
    const h = harness({ OBSERVE_APP_URL: 'http://localhost:3100/' })
    const exit = run(['collector', '--port', '0', '--root', root], h.deps)
    await until(h.collectorUrl)
    expect(h.logs[0]).toMatch(/^  checks     observe\.checks\.ts: 2 checks against http:\/\/localhost:3100 → agents investigate one that fails 2 times in a row$/m)
    expect(await checks(h)).toEqual([
      { name: 'catalog answers', method: 'GET', url: 'http://localhost:3100/api/products', everySeconds: 60, expect: { status: [200], maxMs: 500 }, failures: 0, history: [] },
      { name: 'docs', method: 'GET', url: 'https://example.com/docs', everySeconds: 300, expect: {}, failures: 0, history: [] },
    ])
    h.stop()
    expect(await exit).toBe(0)
  })

  it('in dev the checks go to the port next dev was given', async () => {
    const root = project({ 'observe.checks.mjs': `export default [{ name: 'home', url: '/' }]` }, true)
    const h = harness({})
    const exit = run(['dev', '--port', '0', '--root', root, '--', '-p', '3100'], h.deps)
    await until(h.collectorUrl)
    expect(h.logs[0]).toContain('  checks     observe.checks.mjs: 1 check against http://localhost:3100 → agents investigate one that fails 2 times in a row')
    expect((await checks(h))[0].url).toBe('http://localhost:3100/')
    h.stop()
    expect(await exit).toBe(0)
  })

  it('names no app when every check has a full URL', async () => {
    const h = harness({})
    const exit = run(['collector', '--port', '0', '--root', project({ 'observe.checks.mjs': `export default [{ name: 'docs', url: 'https://example.com/docs' }]` })], h.deps)
    await until(h.collectorUrl)
    expect(h.logs[0]).toMatch(/^  checks     observe\.checks\.mjs: 1 check → agents investigate one that fails 2 times in a row$/m)
    h.stop()
    expect(await exit).toBe(0)
  })

  it.each([[{}], [{ 'observe.checks.mjs': 'export default []' }]])('without checks there is no line and the list is empty %#', async (files) => {
    const h = harness({})
    const exit = run(['collector', '--port', '0', '--root', project(files)], h.deps)
    await until(h.collectorUrl)
    expect(h.logs[0]).not.toMatch(/^  checks /m)
    expect(await checks(h)).toEqual([])
    h.stop()
    expect(await exit).toBe(0)
  })

  it('runs the checks while the observer is up and stops them with it', async () => {
    const hits: string[] = []
    const app = (await import('node:http')).createServer((req, res) => {
      hits.push(`${req.url} ${req.headers['x-observe-check']}`)
      res.writeHead(req.url === '/down' ? 503 : 200).end('ok')
    })
    await new Promise<void>((resolve) => app.listen(0, '127.0.0.1', resolve))
    const base = `http://127.0.0.1:${(app.address() as import('node:net').AddressInfo).port}`
    const root = project({ 'observe.checks.mjs': `export default [{ name: 'up', url: '/up', everySeconds: 5 }, { name: 'down', url: '/down', everySeconds: 5 }]` })
    const h = harness({ OBSERVE_APP_URL: base })
    const exit = run(['collector', '--port', '0', '--root', root], h.deps)
    await until(h.collectorUrl)
    // The first run comes 3 s after the start.
    for (let i = 0; i < 100 && hits.length < 2; i++) await new Promise((r) => setTimeout(r, 50))
    expect(hits.sort()).toEqual(['/down down', '/up up'])
    const list = await checks(h)
    expect(list.map((c: { name: string; failures: number; last: { ok: boolean; status: number; reason?: string } }) => [c.name, c.failures, c.last.ok, c.last.status, c.last.reason])).toEqual([
      ['up', 0, true, 200, undefined],
      ['down', 1, false, 503, 'expected status 2xx, got 503'],
    ])
    h.stop()
    expect(await exit).toBe(0)
    await new Promise((r) => setTimeout(r, 5500))
    expect(hits).toHaveLength(2)
    app.close()
  }, 15_000)

  it('a check that fails twice in a row starts an investigation; with the detector off it does not', async () => {
    const app = (await import('node:http')).createServer((_req, res) => void res.writeHead(503).end('down'))
    await new Promise<void>((resolve) => app.listen(0, '127.0.0.1', resolve))
    const base = `http://127.0.0.1:${(app.address() as import('node:net').AddressInfo).port}`
    const root = project({ 'observe.checks.mjs': `export default [{ name: 'health', url: '/health', everySeconds: 5 }]` })
    const on = harness({ OBSERVE_APP_URL: base })
    const off = harness({ OBSERVE_APP_URL: base, OBSERVE_DETECTOR: 'off' })
    const exits = [run(['collector', '--port', '0', '--root', root], on.deps), run(['collector', '--port', '0', '--root', root], off.deps)]
    await until(() => on.collectorUrl() && off.collectorUrl())
    expect(off.logs[0]).toMatch(/^  checks     observe\.checks\.mjs: 1 check against http:\/\/127\.0\.0\.1:\d+$/m)

    // Runs at 3 s and 8 s, the anomaly is picked up within 5 s more; the mock agents answer at once.
    const events = async (h: ReturnType<typeof harness>) => {
      const res = await fetch(`${h.collectorUrl()}/api/chat/events`, { signal: AbortSignal.timeout(500) })
      const reader = res.body!.getReader()
      let text = ''
      try {
        for (;;) {
          const { done, value } = await reader.read()
          if (done) break
          text += new TextDecoder().decode(value)
        }
      } catch {
        // the timeout: the stream never ends on its own
      }
      return text
    }
    let seen = ''
    for (let i = 0; i < 40 && !seen.includes('"type":"report"'); i++) {
      await new Promise((r) => setTimeout(r, 500))
      seen = await events(on)
    }
    expect(seen).toContain('"type":"anomaly"')
    expect(seen).toContain('"check":{"name":"health","method":"GET","url":"' + base + '/health","rule":"in_row","reason":"expected status 2xx, got 503","status":503')
    expect(seen).toContain('"type":"report"')
    expect(await events(off)).not.toContain('"type":"anomaly"')
    const failures = async (h: ReturnType<typeof harness>) => (await checks(h))[0].failures
    expect(await failures(off)).toBeGreaterThanOrEqual(2)
    // The Checks page says whether anyone is sent to look.
    const report = async (h: ReturnType<typeof harness>) => (await fetch(`${h.collectorUrl()}/api/checks`)).json()
    expect(await report(on)).toEqual({ checks: expect.any(Array), nowMs: expect.any(Number), investigates: true, managesChecks: true, rule: { failuresInRow: 2, shareWindow: 10, shareFailures: 3 } })
    expect(await report(off)).toMatchObject({ investigates: false, rule: { failuresInRow: 2, shareWindow: 10, shareFailures: 3 } })

    on.stop()
    off.stop()
    expect(await Promise.all(exits)).toEqual([0, 0])
    app.close()
  }, 40_000)

  it.each([
    [{ 'observe.checks.mjs': `export default [{ name: 'a', url: 'api' }]` }, 'observe.checks.mjs: check "a": `url` must be a path'],
    [{ 'observe.checks.mjs': `export default [{ name: 'a', url: '/a' }, { name: 'a', url: '/b' }]` }, 'observe.checks.mjs: check "a" is defined twice'],
    [{ 'observe.checks.mjs': 'export const x = 1' }, 'observe.checks.mjs: export default an array of checks'],
    [{ 'observe.checks.mjs': 'export default [' }, 'observe.checks.mjs: '],
    [{ 'observe.checks.mjs': 'export default []', 'observe.checks.ts': 'export default []' }, 'found observe.checks.ts and observe.checks.mjs'],
  ])('fails with a clear message %#', async (files, message) => {
    const h = harness({})
    expect(await run(['collector', '--port', '0', '--root', project(files)], h.deps)).toBe(1)
    expect(h.logs[0]).toContain(message)
  })

  it('rejects a bad OBSERVE_APP_URL only when it is needed', async () => {
    const h = harness({ OBSERVE_APP_URL: 'localhost:3000' })
    expect(await run(['collector', '--port', '0', '--root', project({ 'observe.checks.mjs': `export default [{ name: 'a', url: '/a' }]` })], h.deps)).toBe(1)
    expect(h.logs[0]).toContain('invalid OBSERVE_APP_URL "localhost:3000"')

    const unusedIn: Record<string, string>[] = [{}, { 'observe.checks.mjs': `export default [{ name: 'docs', url: 'https://example.com/docs' }]` }]
    for (const files of unusedIn) {
      const unused = harness({ OBSERVE_APP_URL: 'localhost:3000' })
      const exit = run(['collector', '--port', '0', '--root', project(files)], unused.deps)
      await until(unused.collectorUrl)
      unused.stop()
      expect(await exit).toBe(0)
    }
  })
})

describe('appUrl', () => {
  it.each([
    [{}, [], 'http://localhost:3000'],
    [{}, ['-p', '3100'], 'http://localhost:3100'],
    [{}, ['--turbopack', '--port', '3200'], 'http://localhost:3200'],
    [{}, ['--port=3300'], 'http://localhost:3300'],
    [{ PORT: '3400' }, [], 'http://localhost:3400'],
    [{ PORT: '3400' }, ['-p', '3100'], 'http://localhost:3100'],
    [{}, ['-p'], 'http://localhost:3000'],
    [{}, ['-p', 'abc'], 'http://localhost:3000'],
    [{}, ['-p3500'], 'http://localhost:3500'],
    [{}, ['-H', '192.168.1.5', '-p', '3100'], 'http://192.168.1.5:3100'],
    [{}, ['--hostname=shop.local'], 'http://shop.local:3000'],
    [{}, ['--hostname', '0.0.0.0'], 'http://localhost:3000'],
    [{}, ['-H', '::'], 'http://localhost:3000'],
    [{}, ['-H', '--turbo', '-p', '3100'], 'http://localhost:3100'],
    [{ PORT: '4000' }, ['-p', '--turbo'], 'http://localhost:4000'],
    [{ OBSERVE_APP_URL: 'HTTP://Shop.Example:8080' }, [], 'http://shop.example:8080'],
    [{ OBSERVE_APP_URL: 'https://shop.example/' }, ['-p', '3100'], 'https://shop.example'],
    [{ OBSERVE_APP_URL: 'https://shop.example/eu/' }, [], 'https://shop.example/eu'],
  ])('%j %j → %s', (env, nextArgs, expected) => {
    expect(appUrl(env, nextArgs)).toBe(expected)
  })

  it.each(['shop.example', 'http://host/?env=dev', 'http://host/#top', 'http://localhost:3000?', 'http://localhost:3000#', 'http://user:pass@host:3000'])('rejects %s', (value) => {
    expect(() => appUrl({ OBSERVE_APP_URL: value })).toThrow(CliError)
  })
})

describe('init', () => {
  it('installs next-observe with the project\'s package manager and prints what changed', async () => {
    const root = fixtureApp(false)
    writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'app', dependencies: { next: '16.3.8' } }))
    writeFileSync(join(root, 'pnpm-lock.yaml'), '')
    const h = harness({})
    const exit = run(['init', '--root', root], h.deps)
    await until(() => h.spawned.length === 1)
    expect(h.spawned[0]).toMatchObject({ command: 'pnpm', args: ['add', 'next-observe', '--prefer-offline'], options: { cwd: root } })
    h.spawned[0].child.exit(0)
    expect(await exit).toBe(0)
    const out = h.logs.join('\n')
    // No tsconfig.json: a JavaScript app gets JavaScript files only.
    expect(out).toMatch(/created\s+next\.config\.mjs/)
    expect(out).toMatch(/created\s+instrumentation\.js\s+server traces/)
    expect(out).toMatch(/created\s+instrumentation-client\.js\s+browser traces/)
    expect(out).toContain('pnpm run observe')
    expect(JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).scripts.observe).toMatch(/^npx --yes --prefer-offline next-observer@\^0\.\d+ dev$/)
  })

  it('when installing from the cache fails, tries once more without --prefer-offline', async () => {
    const root = fixtureApp(false)
    writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'app', dependencies: { next: '16.3.8' } }))
    const h = harness({})
    const exit = run(['init', '--root', root], h.deps)
    await until(() => h.spawned.length === 1)
    expect(h.spawned[0]).toMatchObject({ command: 'npm', args: ['install', 'next-observe', '--prefer-offline'] })
    h.spawned[0].child.exit(1) // e.g. ETARGET from an inconsistent cache right after a release
    await until(() => h.spawned.length === 2)
    expect(h.spawned[1]).toMatchObject({ command: 'npm', args: ['install', 'next-observe'] })
    h.spawned[1].child.exit(0)
    expect(await exit).toBe(0)
    expect(h.logs.join('\n')).toMatch(/updated\s+package\.json\s+npm added next-observe/)
  })

  it('both attempts failed: a manual step, and no third attempt', async () => {
    const root = fixtureApp(false)
    writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'app', dependencies: { next: '16.3.8' } }))
    const h = harness({})
    const exit = run(['init', '--root', root], h.deps)
    await until(() => h.spawned.length === 1)
    h.spawned[0].child.exit(1)
    await until(() => h.spawned.length === 2)
    h.spawned[1].child.exit(1)
    await exit
    expect(h.spawned).toHaveLength(2)
    expect(h.logs.join('\n')).toContain('installing failed — run `npm install next-observe`')
  })

  it('yarn has no cached variant, so a failure is not repeated', async () => {
    const root = fixtureApp(false)
    writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'app', dependencies: { next: '16.3.8' } }))
    writeFileSync(join(root, 'yarn.lock'), '')
    const h = harness({})
    const exit = run(['init', '--root', root], h.deps)
    await until(() => h.spawned.length === 1)
    expect(h.spawned[0]).toMatchObject({ command: 'yarn', args: ['add', 'next-observe'] })
    h.spawned[0].child.exit(1)
    await exit
    expect(h.spawned).toHaveLength(1)
  })

  it('fails clearly outside a Next.js app', async () => {
    const h = harness({})
    expect(await run(['init', '--root', mkdtempSync(join(tmpdir(), 'not-next-'))], h.deps)).toBe(1)
    expect(h.logs[0]).toContain('no package.json')
  })
})

describe('--demo', () => {
  it('preloads the shop scenario so the UI and chat have data without an app', async () => {
    const h = harness({})
    const exit = run(['collector', '--port', '0', '--demo'], h.deps)
    await until(h.collectorUrl)
    expect(h.logs[0]).toContain('demo       "shop" scenario: v1 → v2 regression, inventory errors, catalog N+1, an error new in v2 — live v2 traffic every 2 s')
    const services = await (await fetch(`${h.collectorUrl()}/api/services`)).json()
    expect(services[0]).toMatchObject({ name: 'shop', versions: ['v0', 'v1', 'v2'] })
    h.stop()
    expect(await exit).toBe(0)
  })

  it('keeps sending v2 traffic, so the shop never looks silent', async () => {
    const h = harness({ OBSERVE_DETECTOR: 'off' })
    const exit = run(['collector', '--port', '0', '--demo'], h.deps)
    await until(h.collectorUrl)
    const spans = async () => ((await (await fetch(`${h.collectorUrl()}/api/services`)).json()) as { spanCount: number }[])[0].spanCount
    const before = await spans()
    await new Promise((r) => setTimeout(r, 2300))
    expect(await spans()).toBeGreaterThan(before)
    h.stop()
    expect(await exit).toBe(0)
  })
})

describe('detector in the CLI', () => {
  it('is on by default with its thresholds in the banner, and can be turned off', async () => {
    const on = harness({})
    const exit = run(['collector', '--port', '0'], on.deps)
    await until(on.collectorUrl)
    expect(on.logs[0]).toContain('detector   errors > 20%, slow (>1000ms) > 30%, silence > 120s → agents investigate on their own')
    on.stop()
    await exit

    const off = harness({ OBSERVE_DETECTOR: 'off' })
    const exit2 = run(['collector', '--port', '0'], off.deps)
    await until(off.collectorUrl)
    expect(off.logs[0]).toContain('detector   off (OBSERVE_DETECTOR=off)')
    off.stop()
    await exit2
  })
})

describe('investigation budget in the CLI', () => {
  it('shows the budget in the banner, takes OBSERVE_AUTO_INVESTIGATIONS, and refuses a value it cannot read', async () => {
    for (const [value, line] of [
      [undefined, 'budget     5 investigations on their own per 60 min (OBSERVE_AUTO_INVESTIGATIONS)'],
      ['3/30m', 'budget     3 investigations on their own per 30 min (OBSERVE_AUTO_INVESTIGATIONS)'],
      ['1', 'budget     1 investigation on their own per 60 min (OBSERVE_AUTO_INVESTIGATIONS)'],
      ['0', 'budget     0 — agents investigate only when asked (OBSERVE_AUTO_INVESTIGATIONS=0)'],
    ] as const) {
      const h = harness({ OBSERVE_AUTO_INVESTIGATIONS: value })
      const exit = run(['collector', '--port', '0'], h.deps)
      await until(h.collectorUrl)
      expect(h.logs[0]).toContain(line)
      if (value === '3/30m') expect(((await (await fetch(`${h.collectorUrl()}/api/chat`)).json()) as { budget: object }).budget).toMatchObject({ limit: 3, periodMs: 1_800_000 })
      h.stop()
      expect(await exit).toBe(0)
    }
    const bad = harness({ OBSERVE_AUTO_INVESTIGATIONS: 'lots' })
    expect(await run(['collector', '--port', '0'], bad.deps)).toBe(1)
    expect(bad.logs.join('\n')).toContain('OBSERVE_AUTO_INVESTIGATIONS="lots"')
  })
})

describe('observe.checks.* and observe.agents.* reload while the observer runs', () => {
  // A check that never reaches the network: nothing listens on port 9, and it runs every five minutes.
  const check = (name: string) => `{ name: '${name}', url: 'http://127.0.0.1:9/${name}', everySeconds: 300 }`
  const cacheAgent = `{ name: 'cache_agent', description: 'Cache specialist', instruction: 'Check versions.', tools: ['get_services'] }`
  const waitFor = async (condition: () => Promise<boolean> | boolean, ms = 8000) => {
    const deadline = Date.now() + ms
    while (Date.now() < deadline) {
      if (await condition()) return
      await new Promise((r) => setTimeout(r, 50))
    }
    throw new Error('condition not met')
  }
  const names = async (h: ReturnType<typeof harness>) => ((await (await fetch(`${h.collectorUrl()}/api/checks`)).json()).checks as { name: string }[]).map((c) => c.name)

  it('picks up observe.checks.* written after the start, then changes to it — and keeps the traces it already has', async () => {
    const root = fixtureApp(false)
    const h = harness({})
    const exit = run(['collector', '--port', '0', '--root', root], h.deps)
    await until(h.collectorUrl)
    expect(await names(h)).toEqual([])
    // Traffic before the file exists: a restart would lose it.
    const span = { traceId: 'a'.repeat(32), spanId: 'b'.repeat(16), name: 'GET /', kind: 2, startTimeUnixNano: String(BigInt(Date.now()) * 1_000_000n), endTimeUnixNano: String(BigInt(Date.now() + 5) * 1_000_000n) }
    await fetch(`${h.collectorUrl()}/v1/traces`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ resourceSpans: [{ resource: { attributes: [{ key: 'service.name', value: { stringValue: 'shop' } }] }, scopeSpans: [{ spans: [span] }] }] }) })

    writeFileSync(join(root, 'observe.checks.mjs'), `export default [${check('first')}]`)
    await waitFor(async () => (await names(h)).join() === 'first')
    expect(h.logs.join('\n')).toContain('  checks     reloaded · observe.checks.mjs: 1 check')

    writeFileSync(join(root, 'observe.checks.mjs'), `export default [${check('second')}, ${check('third')}]`)
    await waitFor(async () => (await names(h)).join() === 'second,third')

    const traces = await (await fetch(`${h.collectorUrl()}/api/traces`)).json()
    expect(JSON.stringify(traces)).toContain('a'.repeat(32))
    h.stop()
    expect(await exit).toBe(0)
  })

  it('a file that does not load keeps the previous checks, and says why', async () => {
    const root = fixtureApp(false)
    writeFileSync(join(root, 'observe.checks.mjs'), `export default [${check('kept')}]`)
    const h = harness({})
    const exit = run(['collector', '--port', '0', '--root', root], h.deps)
    await until(h.collectorUrl)
    writeFileSync(join(root, 'observe.checks.mjs'), `export default [{ name: 'broken', url: 'api' }]`)
    await waitFor(() => h.logs.some((l) => l.includes('the previous checks keep running')))
    expect(h.logs.join('\n')).toContain('observe.checks.mjs: check "broken": `url` must be a path')
    expect(await names(h)).toEqual(['kept'])
    h.stop()
    expect(await exit).toBe(0)
  })

  it('both files changed at once are reloaded one after the other, and leave process.emitWarning as it was', async () => {
    const root = fixtureApp(false)
    const original = process.emitWarning
    const h = harness({})
    const exit = run(['collector', '--port', '0', '--root', root], h.deps)
    await until(h.collectorUrl)
    writeFileSync(join(root, 'observe.checks.mjs'), `export default [${check('both')}]`)
    writeFileSync(join(root, 'observe.agents.mjs'), `export default [${cacheAgent}]`)
    await waitFor(() => h.logs.some((l) => l.includes('checks     reloaded')) && h.logs.some((l) => l.includes('agents     reloaded')))
    // Two imports at the same time would put back each other's patch of emitWarning in the wrong order.
    expect(process.emitWarning).toBe(original)
    expect(await names(h)).toEqual(['both'])
    h.stop()
    expect(await exit).toBe(0)
  })

  it('picks up observe.agents.* written after the start: the new specialist answers in the chat', async () => {
    const root = fixtureApp(false)
    const h = harness({})
    const exit = run(['collector', '--port', '0', '--root', root], h.deps)
    await until(h.collectorUrl)
    writeFileSync(join(root, 'observe.agents.mjs'), `export default [${cacheAgent}]`)
    await waitFor(() => h.logs.some((l) => l.includes('agents     reloaded · observe.agents.mjs: cache_agent')))
    const body = await (await fetch(`${h.collectorUrl()}/api/chat`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ question: 'What is going on?' }) })).text()
    expect(body).toContain('"agent":"cache_agent","tool":"get_services"')
    h.stop()
    expect(await exit).toBe(0)
  })
})
