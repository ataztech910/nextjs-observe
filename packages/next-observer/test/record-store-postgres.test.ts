import { randomUUID } from 'node:crypto'
import { Client, Pool } from 'pg'
import { afterAll, describe, expect, it, vi } from 'vitest'

import { PostgresRecordStore } from '../src/storage/postgres-record-store.js'
import { recordStoreContract } from './contract/records.js'

// The PostgreSQL Concrete Strategy of `RecordStore` against its contract, on a disposable server: each test gets its
// own database, dropped at the end.
const url = process.env.OBSERVE_TEST_POSTGRES_URL
const databases: string[] = []

async function freshDatabase(): Promise<string> {
  const name = 'observer_records_contract_' + randomUUID().replaceAll('-', '')
  const admin = new Pool({ connectionString: url })
  try { await admin.query(`CREATE DATABASE "${name}"`) } finally { await admin.end() }
  databases.push(name)
  const target = new URL(url!)
  target.pathname = '/' + name
  return target.toString()
}

describe.skipIf(!url)('RecordStore in PostgreSQL', () => {
  afterAll(async () => {
    const admin = new Pool({ connectionString: url })
    try { for (const name of databases) await admin.query(`DROP DATABASE IF EXISTS "${name}"`) } finally { await admin.end() }
  })

  recordStoreContract('PostgreSQL', async () => PostgresRecordStore.connect(await freshDatabase()))

  it('creates one collection from several instances starting at once', async () => {
    const database = await freshDatabase()
    const stores = await Promise.all(Array.from({ length: 5 }, () => PostgresRecordStore.connect(database)))
    try {
      const schema = { key: ['id'], fields: { id: 'text' as const, n: 'integer' as const }, unique: [['n']], indexes: [['n']] }
      const collections = await Promise.all(stores.map((store) => store.collection<{ id: string; n: number }>('shared', schema)))
      await collections[0]!.put({ id: 'a', n: 1 })
      expect(await collections[4]!.get({ id: 'a' })).toEqual({ id: 'a', n: 1 })
    } finally {
      await Promise.all(stores.map((store) => store.close()))
    }
  })

  it('runs the statements of a transaction one at a time, also when they are started at once', async () => {
    const store = await PostgresRecordStore.connect(await freshDatabase())
    // pg 8 queues a statement sent while another runs on the client (deprecated, gone in pg 9): count those.
    const query = Client.prototype.query
    let overlapped = 0
    const spy = vi.spyOn(Client.prototype, 'query').mockImplementation(function (this: Client & { activeQuery?: unknown; queryQueue: unknown[] }, ...args: unknown[]) {
      if (this.activeQuery || this.queryQueue.length) overlapped++
      return (query as (...a: unknown[]) => unknown).apply(this, args)
    } as typeof query)
    try {
      const schema = { key: ['id'], fields: { id: 'text' as const, n: 'integer' as const } }
      await store.transaction(async (tx) => {
        const [a, b, c] = await Promise.all(['a', 'b', 'c'].map((name) => tx.collection<{ id: string; n: number }>(name, schema)))
        await Promise.all([a!.put({ id: 'x', n: 1 }), b!.put({ id: 'y', n: 2 }), c!.find()])
      })
      expect(overlapped).toBe(0)
    } finally {
      spy.mockRestore()
      await store.close()
    }
  })
})
