import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { TelemetrySettings } from '../src/settings/telemetry.js'
import type { RecordStore } from '../src/storage/record-store.js'
import { MemoryRecordStore } from './contract/memory-record-store.js'

// A saved PostgreSQL destination that refuses connections: opening it fails, so a test sees whether it was used.
const refused = { backend: 'postgres', url: 'postgres://observer@127.0.0.1:1/observer' }
const savedRows = (store: RecordStore) =>
  store.collection<{ id: number; value: unknown }>('telemetry_settings', { key: ['id'], fields: { id: 'integer', value: 'json' } })
const traceFile = () => join(mkdtempSync(join(tmpdir(), 'nxo-telemetry-settings-')), 'traces.sqlite')
const toSqlite = { target: { backend: 'sqlite' }, migrate: false }

it('uses the saved choice when the environment does not set the telemetry database', async () => {
  const store = MemoryRecordStore.open()
  await (await savedRows(store)).put({ id: 1, value: refused })
  await expect(TelemetrySettings.open(store, {}, traceFile())).rejects.toThrow('Could not open the configured telemetry database')
})

it('lets the environment win: the saved choice is ignored and the settings page cannot switch', async () => {
  const store = MemoryRecordStore.open()
  await (await savedRows(store)).put({ id: 1, value: refused })
  for (const [env, variable] of [
    [{ OBSERVE_TELEMETRY_STORAGE: 'sqlite' }, 'OBSERVE_TELEMETRY_STORAGE'],
    [{ OBSERVE_STORAGE: 'sqlite' }, 'OBSERVE_STORAGE'],
  ] as const) {
    const settings = await TelemetrySettings.open(store, env, traceFile())
    try {
      expect(settings.view()).toMatchObject({ active: 'sqlite', configured: false, canMigrate: false, fixedBy: variable })
      await expect(settings.change(toSqlite)).rejects.toThrow(`The telemetry database is set by ${variable} in the server environment`)
    } finally { await settings.close() }
  }
})

it('saves a switch through the RecordStore it holds, and setStrategy replaces it', async () => {
  const first = MemoryRecordStore.open()
  const second = MemoryRecordStore.open()
  const path = traceFile()
  const settings = await TelemetrySettings.open(first, {}, path)
  try {
    expect(settings.view()).toEqual({ active: 'sqlite', configured: false, busy: false, sqliteAvailable: true, canMigrate: true })
    expect(await settings.change(toSqlite)).toMatchObject({ active: 'sqlite', configured: true })
    expect(await (await savedRows(first)).get({ id: 1 })).toEqual({ id: 1, value: { backend: 'sqlite' } })
    settings.setStrategy(second)
    await settings.change(toSqlite)
    expect(await (await savedRows(second)).get({ id: 1 })).toEqual({ id: 1, value: { backend: 'sqlite' } })
  } finally { await settings.close() }
  const reopened = await TelemetrySettings.open(first, {}, path)
  expect(reopened.view().configured).toBe(true)
  await reopened.close()
})
