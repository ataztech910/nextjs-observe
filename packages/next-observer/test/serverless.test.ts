import { generateKeyPairSync, randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Pool } from 'pg'
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'
import { activationSigner } from '../src/registration/activation.js'
import { createHandler } from '../src/serverless.js'

// A disposable PostgreSQL server; each test gets its own database, dropped at the end.
const url = process.env.OBSERVE_TEST_POSTGRES_URL
const PUBLIC = 'https://observer.example.test'
const ISSUER = 'http://127.0.0.1:9'
const KEY = 'test-ingest-key-1234'
const servers: Server[] = []
const databases: string[] = []
let directory: string | undefined

/** The platform's server, not the observer's: it hands each request to the function. */
async function platform(handler: ReturnType<typeof createHandler>): Promise<string> {
  const server = createServer((req, res) => void handler(req, res))
  servers.push(server)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise((resolve) => server.close(resolve))))
  if (directory) rmSync(directory, { recursive: true, force: true })
  directory = undefined
  vi.restoreAllMocks()
})

describe('next-observer/serverless', () => {
  it('answers 500 and logs why when the observer cannot be built', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    const base = await platform(createHandler({ OBSERVE_AI: 'mock' }))
    const res = await fetch(`${base}/health`)
    expect({ status: res.status, body: await res.json() }).toEqual({ status: 500, body: { error: 'observer could not start' } })
    expect(String(logged.mock.calls[0]?.[1])).toContain('OBSERVE_STORAGE=postgres')
  })

  describe.skipIf(!url)('on PostgreSQL', () => {
    afterAll(async () => {
      const admin = new Pool({ connectionString: url })
      // The function instances are never closed, as on the platform: their connections are cut.
      try { for (const name of databases) await admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`) } finally { await admin.end() }
    })

    it('chooses PostgreSQL from the database URL and its public URL from Vercel when they are not set', async () => {
      const name = 'observer_serverless_test_' + randomUUID().replaceAll('-', '')
      const admin = new Pool({ connectionString: url })
      try { await admin.query(`CREATE DATABASE "${name}"`) } finally { await admin.end() }
      databases.push(name)
      const database = new URL(url!)
      database.pathname = '/' + name
      directory = mkdtempSync(join(tmpdir(), 'observe-serverless-'))
      writeFileSync(join(directory, 'pw'), 'A serverless password 42\n')
      writeFileSync(join(directory, 'issuer.pub'), generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'pem' }))
      // No OBSERVE_STORAGE and no OBSERVE_PUBLIC_URL: what a deploy button leaves out.
      const base = await platform(createHandler({
        OBSERVE_AI: 'mock', OBSERVE_DATABASE_URL: database.toString(), VERCEL_PROJECT_PRODUCTION_URL: new URL(PUBLIC).host,
        OBSERVE_API_KEY: KEY, OBSERVE_REGISTRATION_URL: ISSUER, OBSERVE_REGISTRATION_PUBLIC_KEY_FILE: join(directory, 'issuer.pub'),
        OBSERVE_OWNER_EMAIL: 'owner@example.test', OBSERVE_OWNER_PASSWORD_FILE: join(directory, 'pw'),
      }))
      const ingest = await fetch(`${base}/v1/traces`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': KEY },
        body: JSON.stringify({ resourceSpans: [] }) })
      expect(ingest.status).toBe(200)
      const login = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { origin: PUBLIC, 'content-type': 'application/json' },
        body: JSON.stringify({ email: 'owner@example.test', password: 'A serverless password 42' }) })
      expect(login.status).toBe(200)
    })

    it('takes traces, keeps the owner for every instance, and starts no interval', async () => {
      const name = 'observer_serverless_test_' + randomUUID().replaceAll('-', '')
      const admin = new Pool({ connectionString: url })
      try { await admin.query(`CREATE DATABASE "${name}"`) } finally { await admin.end() }
      databases.push(name)
      const database = new URL(url!)
      database.pathname = '/' + name
      directory = mkdtempSync(join(tmpdir(), 'observe-serverless-'))
      const { publicKey, privateKey } = generateKeyPairSync('ed25519')
      writeFileSync(join(directory, 'issuer.pub'), publicKey.export({ type: 'spki', format: 'pem' }))
      writeFileSync(join(directory, 'pw'), 'A serverless password 42\n')
      const env = {
        OBSERVE_AI: 'mock', OBSERVE_STORAGE: 'postgres', OBSERVE_DATABASE_URL: database.toString(), OBSERVE_PUBLIC_URL: PUBLIC,
        OBSERVE_API_KEY: KEY, OBSERVE_REGISTRATION_URL: ISSUER, OBSERVE_REGISTRATION_PUBLIC_KEY_FILE: join(directory, 'issuer.pub'),
        OBSERVE_OWNER_EMAIL: 'owner@example.test', OBSERVE_OWNER_PASSWORD_FILE: join(directory, 'pw'),
      }
      const intervals = vi.spyOn(globalThis, 'setInterval')
      const base = await platform(createHandler(env))
      const now = Date.now()
      const span = { traceId: 'c'.repeat(32), spanId: 'd'.repeat(16), name: 'GET /from-vercel', kind: 2,
        startTimeUnixNano: `${now}000000`, endTimeUnixNano: `${now + 5}000000` }
      const trace = JSON.stringify({ resourceSpans: [{ resource: { attributes: [{ key: 'service.name', value: { stringValue: 'site' } }] }, scopeSpans: [{ spans: [span] }] }] })
      const ingest = await fetch(`${base}/v1/traces`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': KEY }, body: trace })
      expect(ingest.status).toBe(200)
      expect(intervals).not.toHaveBeenCalled()

      // Another function instance on the same database: the owner made by the first one signs in there.
      const other = await platform(createHandler(env))
      const login = await fetch(`${other}/api/auth/login`, { method: 'POST', headers: { origin: PUBLIC, 'content-type': 'application/json' },
        body: JSON.stringify({ email: 'owner@example.test', password: 'A serverless password 42' }) })
      expect(login.status).toBe(200)
      const cookie = login.headers.get('set-cookie')!.split(';')[0]
      const pool = new Pool({ connectionString: database.toString() })
      let id: string
      try { id = (await pool.query('SELECT installation_id FROM observer_auth.installation')).rows[0].installation_id } finally { await pool.end() }
      const activation = await (await activationSigner(privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(), ISSUER))(id, 'owner@example.test', now)
      const activate = await fetch(`${other}/api/registration/activate`, { method: 'POST', headers: { origin: PUBLIC, cookie, 'content-type': 'application/json' }, body: JSON.stringify({ key: activation }) })
      expect(activate.status).toBe(200)
      expect(await (await fetch(`${other}/api/traces?operation=from-vercel`, { headers: { cookie } })).json()).toMatchObject([{ rootName: 'GET /from-vercel' }])

      // Vercel's request context, as the platform sets it: what the background rounds are handed to.
      const handed: Promise<unknown>[] = []
      const context = Symbol.for('@vercel/request-context')
      ;(globalThis as Record<symbol, unknown>)[context] = { get: () => ({ waitUntil: (work: Promise<unknown>) => handed.push(work) }) }
      try {
        const cronToken = randomUUID()
        const third = await platform(createHandler({ ...env, CRON_SECRET: cronToken }))
        await fetch(`${third}/health`)
        await fetch(`${third}/health`)
        expect(handed).toHaveLength(1)
        const later = Date.now() + 6_000
        vi.spyOn(Date, 'now').mockReturnValue(later)
        await fetch(`${third}/health`)
        vi.mocked(Date.now).mockRestore()
        expect(handed).toHaveLength(2)
        await Promise.all(handed)
        expect((await fetch(`${third}/api/cron`)).status).toBe(401)
        expect((await fetch(`${third}/api/cron`, { headers: { authorization: 'Bearer wrong' } })).status).toBe(401)
        const cron = await fetch(`${third}/api/cron`, { headers: { authorization: `Bearer ${cronToken}` } })
        expect({ status: cron.status, body: await cron.json() }).toEqual({ status: 200, body: { ran: true } })
      } finally {
        delete (globalThis as Record<symbol, unknown>)[context]
      }
    })
  })
})
