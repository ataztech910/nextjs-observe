import { randomUUID } from 'node:crypto'
import { createClient } from '@clickhouse/client'
import { ClickHouseStorage } from '../dist/collector/clickhouse-storage.js'
import { exerciseExternalStorage } from './external-storage.mjs'

// The URL carries the credentials (https://user:password@host:8443), as OBSERVE_TELEMETRY_DATABASE_URL does.
const url = process.env.OBSERVE_TEST_CLICKHOUSE_URL
if (!url) throw new Error('Set OBSERVE_TEST_CLICKHOUSE_URL to a disposable ClickHouse test server.')
const database = 'observer_test_' + randomUUID().replaceAll('-', '')
const admin = createClient({ url })
const target = new URL(url)
target.pathname = '/' + database

try {
  await admin.command({ query: `CREATE DATABASE ${database}` })
  await exerciseExternalStorage('clickhouse', () => ClickHouseStorage.connect({ url: target.toString(), retentionDays: 180 }))
} finally {
  await admin.command({ query: `DROP DATABASE IF EXISTS ${database}` })
  await admin.close()
}
