import { randomUUID } from 'node:crypto'
import { createClient } from '@clickhouse/client'
import { ClickHouseStorage } from '../dist/collector/clickhouse-storage.js'
import { exerciseExternalStorage } from './external-storage.mjs'

const url = process.env.OBSERVE_CLICKHOUSE_URL
if (!url) throw new Error('Set OBSERVE_CLICKHOUSE_URL to a disposable ClickHouse test server.')
const auth = { url, username: process.env.OBSERVE_CLICKHOUSE_USER, password: process.env.OBSERVE_CLICKHOUSE_PASSWORD }
const database = 'observer_test_' + randomUUID().replaceAll('-', '')
const admin = createClient(auth)

try {
  await admin.command({ query: `CREATE DATABASE ${database}` })
  await exerciseExternalStorage('clickhouse', () => ClickHouseStorage.connect({ ...auth, database, retentionDays: 180 }))
} finally {
  await admin.command({ query: `DROP DATABASE IF EXISTS ${database}` })
  await admin.close()
}
