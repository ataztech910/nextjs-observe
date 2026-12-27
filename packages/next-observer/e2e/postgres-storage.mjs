import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { Pool } from 'pg'
import { PostgresStorage } from '../dist/collector/postgres-storage.js'
import { exerciseExternalStorage } from './external-storage.mjs'

const url = process.env.OBSERVE_TEST_POSTGRES_URL
if (!url) throw new Error('Set OBSERVE_TEST_POSTGRES_URL to a disposable PostgreSQL test server.')
const database = 'observer_test_' + randomUUID().replaceAll('-', '')
const admin = new Pool({ connectionString: url })
const target = new URL(url)
target.pathname = '/' + database

try {
  await admin.query(`CREATE DATABASE "${database}"`)
  await exerciseExternalStorage('postgres', () => PostgresStorage.connect({ url: target.toString(), retentionDays: 180 }))
  if (!process.env.OBSERVE_OVERVIEW_BENCHMARK_SPANS) {
    const current = await PostgresStorage.connect({ url: target.toString(), retentionDays: 180 })
    const { traceId } = (await current.queryTraces({ limit: 1 }))[0]
    const existing = (await current.getTrace(traceId))[0]
    const newSpan = { ...existing, traceId: 'ca'.repeat(16) }
    const duplicate = await Promise.all([current.insertSpansOnce([newSpan]), current.insertSpansOnce([newSpan])])
    assert.equal(duplicate.flat().length, 1)
    const total = await current.count()
    await current.close()

    const importer = await PostgresStorage.connect({ url: target.toString(), retentionDays: 30, migration: true })
    await importer.insertSpansOnce([{ ...newSpan, traceId: 'cb'.repeat(16) }])
    assert.equal(await importer.count(), total + 1)
    await importer.close()

    const retained = await PostgresStorage.connect({ url: target.toString(), retentionDays: 30 })
    assert.ok(await retained.count() < total + 1)
    assert.equal(retained.isHistoryComplete(), false)
    await retained.close()
  }
} finally {
  await admin.query(`DROP DATABASE IF EXISTS "${database}"`)
  await admin.end()
}
