import { randomUUID } from 'node:crypto'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Pool } from 'pg'
import { afterAll, afterEach, describe, expect, it } from 'vitest'

import { OwnerAuthStore } from '../src/auth/owner-store.js'

// A disposable PostgreSQL server; each test gets its own database, dropped at the end.
const url = process.env.OBSERVE_TEST_POSTGRES_URL
const credentials = { email: 'owner@example.test', password: 'A local test password 42' }
const databases: string[] = []
const stores: OwnerAuthStore[] = []
let now = Date.parse('2026-12-27T10:00:00Z')

async function freshDatabase(): Promise<string> {
  const name = 'observer_owner_test_' + randomUUID().replaceAll('-', '')
  const admin = new Pool({ connectionString: url })
  try { await admin.query(`CREATE DATABASE "${name}"`) } finally { await admin.end() }
  databases.push(name)
  const target = new URL(url!)
  target.pathname = '/' + name
  return target.toString()
}

async function open(postgresUrl: string): Promise<OwnerAuthStore> {
  const store = await OwnerAuthStore.open(':memory:', { postgresUrl, now: () => now })
  stores.push(store)
  return store
}

describe.skipIf(!url)('owner store in PostgreSQL', () => {
  afterEach(async () => {
    await Promise.all(stores.splice(0).map((store) => store.close()))
  })

  afterAll(async () => {
    const admin = new Pool({ connectionString: url })
    try { for (const name of databases) await admin.query(`DROP DATABASE IF EXISTS "${name}"`) } finally { await admin.end() }
  })

  it('keeps the owner and its session for every instance and after a restart, until the session expires', async () => {
    const database = await freshDatabase()
    const first = await open(database)
    expect(await first.status()).toEqual({ setupRequired: true })
    const session = await first.setup(first.setupCode, credentials.email, credentials.password)
    const installation = await first.installation()
    stores.splice(stores.indexOf(first), 1)
    await first.close()

    const second = await open(database)
    expect(second.setupCode).toBeUndefined()
    expect(await second.installation()).toEqual(installation)
    expect(await second.status(session)).toEqual({ setupRequired: false, email: credentials.email })
    const another = await second.signIn(credentials.email, credentials.password)
    const third = await open(database)
    expect((await third.status(another)).email).toBe(credentials.email)
    await third.signOut(another)
    expect(await second.status(another)).toEqual({ setupRequired: false })
    now += 7 * 24 * 60 * 60 * 1000
    expect(await third.status(session)).toEqual({ setupRequired: false })
  })

  it('ends up with one owner when two instances provision it at the same time', async () => {
    const database = await freshDatabase()
    const [a, b] = await Promise.all([open(database), open(database)])
    const results = await Promise.allSettled([
      a.setup(a.setupCode, credentials.email, credentials.password),
      b.setup(b.setupCode, 'other@example.test', credentials.password),
    ])
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1)
    const rejected = results.find((result) => result.status === 'rejected') as PromiseRejectedResult
    expect(rejected.reason).toMatchObject({ status: 409 })
    expect([a.setupCode, b.setupCode]).toEqual([undefined, undefined])
    expect(await a.ownerEmail()).toBe(await b.ownerEmail())
  })

  it('ends the sessions on every instance when the password is reset', async () => {
    const database = await freshDatabase()
    const a = await open(database)
    await a.setup(a.setupCode, credentials.email, credentials.password)
    const b = await open(database)
    const session = await b.signIn(credentials.email, credentials.password)
    const replacement = 'A different local test password 48'
    await a.resetPassword(replacement)
    expect(await b.status(session)).toEqual({ setupRequired: false })
    await expect(b.signIn(credentials.email, credentials.password)).rejects.toMatchObject({ status: 401 })
    expect((await a.status(await b.signIn(credentials.email, replacement))).email).toBe(credentials.email)
  })

  it('counts failed sign-ins on every instance together', async () => {
    const database = await freshDatabase()
    const a = await open(database)
    await a.setup(a.setupCode, credentials.email, credentials.password)
    const b = await open(database)
    const fail = async (store: OwnerAuthStore) => {
      for (let i = 0; i < 6; i++) await expect(store.signIn(credentials.email, 'wrong password')).rejects.toMatchObject({ status: 401 })
    }
    await Promise.all([fail(a), fail(b)])
    for (const store of [a, b]) {
      await expect(store.signIn(credentials.email, credentials.password)).rejects.toMatchObject({ status: 429 })
    }
    now += 60_000
    expect((await b.status(await a.signIn(credentials.email, credentials.password))).email).toBe(credentials.email)
  })

  it('creates no SQLite file at the auth path', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'observe-owner-pg-'))
    try {
      const path = join(directory, 'traces.sqlite.auth.sqlite')
      const store = await OwnerAuthStore.open(path, { postgresUrl: await freshDatabase(), now: () => now })
      await store.setup(store.setupCode, credentials.email, credentials.password)
      await store.close()
      expect(readdirSync(directory)).toEqual([])
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })
})
