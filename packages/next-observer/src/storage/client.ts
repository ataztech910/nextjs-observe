import type { Env } from '../agents/model.js'

/** The database one Strategy keeps its data in: which Concrete Strategy the Client gives its Context. */
export type Choice =
  | { storage: 'sqlite' }
  | { storage: 'postgres'; url: string }
  | { storage: 'clickhouse'; url: string }

export type StorageChoice = { auth: Choice; records: Choice; telemetry: Choice }

const strategies = { auth: 'AUTH', records: 'RECORDS', telemetry: 'TELEMETRY' } as const
const kinds = {
  postgres: { protocols: ['postgres:', 'postgresql:'], name: 'a PostgreSQL connection URL (postgresql://…)' },
  clickhouse: { protocols: ['http:', 'https:'], name: 'a ClickHouse HTTP(S) URL' },
}

function setting(env: Env, name: string): string | undefined {
  return env[name]?.trim() || undefined
}

/**
 * Reads where each Strategy keeps its data: OBSERVE_STORAGE / OBSERVE_DATABASE_URL for all of them, or
 * OBSERVE_<AUTH|RECORDS|TELEMETRY>_STORAGE / _DATABASE_URL for one. A combination without a Concrete Strategy, or one
 * that looks like a mistake, throws an error naming the variable. Errors never include a URL: it carries credentials.
 */
export function storageChoice(env: Env): StorageChoice {
  const common = setting(env, 'OBSERVE_STORAGE') ?? 'sqlite'
  if (common !== 'sqlite' && common !== 'postgres') {
    throw new Error(`OBSERVE_STORAGE must be sqlite or postgres.${common === 'clickhouse' ? ' ClickHouse keeps telemetry only: set OBSERVE_TELEMETRY_STORAGE=clickhouse.' : ''}`)
  }
  const commonUrl = setting(env, 'OBSERVE_DATABASE_URL')
  let commonUrlUsed = false

  const choose = (strategy: keyof typeof strategies): Choice => {
    const storageName = `OBSERVE_${strategies[strategy]}_STORAGE`
    const urlName = `OBSERVE_${strategies[strategy]}_DATABASE_URL`
    const own = setting(env, storageName)
    const chosenBy = own ? storageName : 'OBSERVE_STORAGE'
    const storage = own ?? common
    const telemetry = strategy === 'telemetry'
    if (!['sqlite', 'postgres', ...(telemetry ? ['clickhouse'] : [])].includes(storage)) {
      throw new Error(`${storageName} must be ${telemetry ? 'sqlite, postgres or clickhouse' : 'sqlite or postgres'}.${storage === 'clickhouse' ? ' ClickHouse keeps telemetry only.' : ''}`)
    }
    const ownUrl = setting(env, urlName)
    if (storage === 'sqlite') {
      if (ownUrl) throw new Error(`${urlName} is set, but ${chosenBy} is sqlite.`)
      return { storage: 'sqlite' }
    }
    const url = ownUrl ?? commonUrl
    if (!url) throw new Error(`${chosenBy}=${storage} needs ${urlName} or OBSERVE_DATABASE_URL.`)
    if (!ownUrl) commonUrlUsed = true
    const kind = kinds[storage as 'postgres' | 'clickhouse']
    let protocol: string | undefined
    try { protocol = new URL(url).protocol } catch { protocol = undefined }
    if (!protocol || !kind.protocols.includes(protocol)) {
      throw new Error(`${ownUrl ? urlName : 'OBSERVE_DATABASE_URL'} must be ${kind.name} for ${chosenBy}=${storage}.`)
    }
    return { storage: storage as 'postgres' | 'clickhouse', url }
  }

  const choice = { auth: choose('auth'), records: choose('records'), telemetry: choose('telemetry') }
  if (commonUrl && !commonUrlUsed) {
    throw new Error('OBSERVE_DATABASE_URL is set, but no storage uses it. Set OBSERVE_STORAGE=postgres, or remove it.')
  }
  return choice
}
