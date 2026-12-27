import { randomUUID } from 'node:crypto'
import { Pool } from 'pg'
import { afterAll, describe } from 'vitest'

import { PostgresOwnerData } from '../src/auth/postgres-owner-data.js'
import { authStoreContract } from './contract/auth.js'

// The PostgreSQL Concrete Strategy of `AuthStore` against its contract, on a disposable server: each test gets its own
// database, dropped at the end.
const url = process.env.OBSERVE_TEST_POSTGRES_URL
const databases: string[] = []

async function freshDatabase(): Promise<string> {
  const name = 'observer_auth_contract_' + randomUUID().replaceAll('-', '')
  const admin = new Pool({ connectionString: url })
  try { await admin.query(`CREATE DATABASE "${name}"`) } finally { await admin.end() }
  databases.push(name)
  const target = new URL(url!)
  target.pathname = '/' + name
  return target.toString()
}

describe.skipIf(!url)('AuthStore in PostgreSQL', () => {
  afterAll(async () => {
    const admin = new Pool({ connectionString: url })
    try { for (const name of databases) await admin.query(`DROP DATABASE IF EXISTS "${name}"`) } finally { await admin.end() }
  })

  authStoreContract('PostgreSQL', async () => PostgresOwnerData.connect(await freshDatabase()))
})
