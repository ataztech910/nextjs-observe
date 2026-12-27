import { describe, expect, it } from 'vitest'

import { storageChoice } from '../src/storage/client.js'

const supabase = 'postgresql://postgres:secret@db.example.supabase.co:5432/postgres'
const clickhouse = 'https://observer:secret@ch.example.test:8443/telemetry'

describe('storageChoice', () => {
  it('keeps every Strategy in SQLite by default', () => {
    expect(storageChoice({})).toEqual({ auth: { storage: 'sqlite' }, records: { storage: 'sqlite' }, telemetry: { storage: 'sqlite' } })
    expect(storageChoice({ OBSERVE_STORAGE: ' ', OBSERVE_DATABASE_URL: '' })).toEqual(storageChoice({}))
  })

  it('puts every Strategy in one PostgreSQL database with the common setting', () => {
    const pg = { storage: 'postgres', url: supabase }
    expect(storageChoice({ OBSERVE_STORAGE: ' postgres ', OBSERVE_DATABASE_URL: ` ${supabase} ` })).toEqual({ auth: pg, records: pg, telemetry: pg })
  })

  it('lets one Strategy override the common setting', () => {
    const other = 'postgres://observer@telemetry.example.test/observer'
    expect(storageChoice({ OBSERVE_STORAGE: 'postgres', OBSERVE_DATABASE_URL: supabase, OBSERVE_TELEMETRY_DATABASE_URL: other })).toEqual({
      auth: { storage: 'postgres', url: supabase }, records: { storage: 'postgres', url: supabase }, telemetry: { storage: 'postgres', url: other },
    })
    expect(storageChoice({ OBSERVE_STORAGE: 'postgres', OBSERVE_DATABASE_URL: supabase, OBSERVE_TELEMETRY_STORAGE: 'sqlite' }).telemetry).toEqual({ storage: 'sqlite' })
    expect(storageChoice({ OBSERVE_AUTH_STORAGE: 'postgres', OBSERVE_AUTH_DATABASE_URL: supabase })).toEqual({
      auth: { storage: 'postgres', url: supabase }, records: { storage: 'sqlite' }, telemetry: { storage: 'sqlite' },
    })
  })

  it('keeps telemetry in ClickHouse while the rest is in PostgreSQL', () => {
    expect(storageChoice({
      OBSERVE_STORAGE: 'postgres', OBSERVE_DATABASE_URL: supabase,
      OBSERVE_TELEMETRY_STORAGE: 'clickhouse', OBSERVE_TELEMETRY_DATABASE_URL: clickhouse,
    })).toEqual({ auth: { storage: 'postgres', url: supabase }, records: { storage: 'postgres', url: supabase }, telemetry: { storage: 'clickhouse', url: clickhouse } })
  })

  it('accepts ClickHouse for telemetry only', () => {
    expect(() => storageChoice({ OBSERVE_STORAGE: 'clickhouse', OBSERVE_DATABASE_URL: clickhouse }))
      .toThrow('OBSERVE_STORAGE must be sqlite or postgres. ClickHouse keeps telemetry only: set OBSERVE_TELEMETRY_STORAGE=clickhouse.')
    expect(() => storageChoice({ OBSERVE_AUTH_STORAGE: 'clickhouse', OBSERVE_AUTH_DATABASE_URL: clickhouse }))
      .toThrow('OBSERVE_AUTH_STORAGE must be sqlite or postgres. ClickHouse keeps telemetry only.')
    expect(() => storageChoice({ OBSERVE_RECORDS_STORAGE: 'clickhouse', OBSERVE_RECORDS_DATABASE_URL: clickhouse }))
      .toThrow('OBSERVE_RECORDS_STORAGE must be sqlite or postgres. ClickHouse keeps telemetry only.')
  })

  it('refuses an unknown value', () => {
    expect(() => storageChoice({ OBSERVE_STORAGE: 'mysql' })).toThrow('OBSERVE_STORAGE must be sqlite or postgres.')
    expect(() => storageChoice({ OBSERVE_STORAGE: 'Postgres' })).toThrow('OBSERVE_STORAGE must be sqlite or postgres.')
    expect(() => storageChoice({ OBSERVE_TELEMETRY_STORAGE: 'mongodb' })).toThrow('OBSERVE_TELEMETRY_STORAGE must be sqlite, postgres or clickhouse.')
  })

  it('needs a URL for a database server', () => {
    expect(() => storageChoice({ OBSERVE_STORAGE: 'postgres' })).toThrow('OBSERVE_STORAGE=postgres needs OBSERVE_AUTH_DATABASE_URL or OBSERVE_DATABASE_URL.')
    expect(() => storageChoice({ OBSERVE_TELEMETRY_STORAGE: 'clickhouse' }))
      .toThrow('OBSERVE_TELEMETRY_STORAGE=clickhouse needs OBSERVE_TELEMETRY_DATABASE_URL or OBSERVE_DATABASE_URL.')
  })

  it('refuses a URL of the wrong kind without printing it', () => {
    const wrong = (env: Record<string, string>) => {
      try { storageChoice(env) } catch (error) { return (error as Error).message }
      throw new Error('expected an error')
    }
    expect(wrong({ OBSERVE_STORAGE: 'postgres', OBSERVE_DATABASE_URL: clickhouse }))
      .toBe('OBSERVE_DATABASE_URL must be a PostgreSQL connection URL (postgresql://…) for OBSERVE_STORAGE=postgres.')
    expect(wrong({ OBSERVE_STORAGE: 'postgres', OBSERVE_DATABASE_URL: supabase, OBSERVE_TELEMETRY_STORAGE: 'clickhouse' }))
      .toBe('OBSERVE_DATABASE_URL must be a ClickHouse HTTP(S) URL for OBSERVE_TELEMETRY_STORAGE=clickhouse.')
    expect(wrong({ OBSERVE_RECORDS_STORAGE: 'postgres', OBSERVE_RECORDS_DATABASE_URL: 'not a url secret' }))
      .toBe('OBSERVE_RECORDS_DATABASE_URL must be a PostgreSQL connection URL (postgresql://…) for OBSERVE_RECORDS_STORAGE=postgres.')
  })

  it('refuses a URL that no Strategy uses', () => {
    expect(() => storageChoice({ OBSERVE_DATABASE_URL: supabase }))
      .toThrow('OBSERVE_DATABASE_URL is set, but no storage uses it. Set OBSERVE_STORAGE=postgres, or remove it.')
    expect(() => storageChoice({ OBSERVE_TELEMETRY_DATABASE_URL: supabase })).toThrow('OBSERVE_TELEMETRY_DATABASE_URL is set, but OBSERVE_STORAGE is sqlite.')
    expect(() => storageChoice({ OBSERVE_STORAGE: 'postgres', OBSERVE_DATABASE_URL: supabase, OBSERVE_AUTH_STORAGE: 'sqlite', OBSERVE_AUTH_DATABASE_URL: supabase }))
      .toThrow('OBSERVE_AUTH_DATABASE_URL is set, but OBSERVE_AUTH_STORAGE is sqlite.')
  })
})
