import { DatabaseSync, type SQLOutputValue } from 'node:sqlite'
import { readFile } from 'node:fs/promises'
import type { Pool, PoolClient } from 'pg'
import { z } from 'zod'
import { postgresTransaction } from '../collector/postgres-query.js'
import { APPLICATION_SCHEMA, applicationLock } from './postgres-state.js'

interface Snapshots {
  traceDb: string
  semanticDb: string
  ownerDb: string
  checksFile?: string
}
type OwnerTarget = { provider: 'local' } | { provider: 'supabase'; userId: string }
type Source = keyof Omit<Snapshots, 'checksFile'>
type Row = Record<string, SQLOutputValue>
interface Table {
  source: Source
  name: string
  columns: readonly string[]
  optional?: boolean
}

const tables: Table[] = [
  { source: 'traceDb', name: 'boards', columns: ['id', 'updated_at', 'body'] },
  { source: 'traceDb', name: 'board_versions', columns: ['id', 'version', 'body'] },
  { source: 'traceDb', name: 'board_messages', columns: ['seq', 'id', 'body'] },
  { source: 'traceDb', name: 'board_settings', columns: ['key', 'value'] },
  { source: 'semanticDb', name: 'semantic_checkpoints', columns: ['app', 'session', 'seq', 'id', 'timestamp', 'body'] },
  { source: 'semanticDb', name: 'semantic_session_browsers', columns: ['app', 'session', 'browser'], optional: true },
  { source: 'semanticDb', name: 'semantic_session_sources', columns: ['app', 'session', 'kind'], optional: true },
  { source: 'semanticDb', name: 'semantic_goals', columns: ['id', 'app', 'body', 'updated_at'], optional: true },
  { source: 'semanticDb', name: 'semantic_feedback', columns: ['id', 'created', 'body'], optional: true },
  { source: 'semanticDb', name: 'semantic_tasks', columns: ['id', 'created', 'body'], optional: true },
  { source: 'semanticDb', name: 'semantic_task_jobs', columns: ['id', 'task', 'app', 'action', 'target', 'status', 'created', 'lease_until', 'token', 'result'], optional: true },
  { source: 'ownerDb', name: 'observer_installation', columns: ['id', 'installation_id', 'activation_key'], optional: true },
  { source: 'ownerDb', name: 'ai_settings', columns: ['id', 'value'], optional: true },
  { source: 'ownerDb', name: 'ai_usage_turns', columns: ['id', 'reference', 'scope', 'question', 'started', 'input', 'output', 'tokens', 'usd', 'calls', 'measured', 'priced'], optional: true },
]
const insertBatch = 100

function hasTable(source: DatabaseSync, table: string) {
  return Boolean(source.prepare("SELECT 1 FROM sqlite_master WHERE name = ? AND type = 'table'").get(table))
}

async function insert(client: PoolClient, name: string, columns: readonly string[], rows: Row[]) {
  if (!rows.length) return
  const values = rows.flatMap(row => columns.map(column => row[column]))
  const tuples = rows.map((_, row) => '(' + columns.map((_, column) => '$' + (row * columns.length + column + 1)).join(',') + ')')
  await client.query(`INSERT INTO ${APPLICATION_SCHEMA}.${name} (${columns.join(',')}) VALUES ${tuples.join(',')}`, values)
}

async function copyTable(client: PoolClient, source: DatabaseSync, table: Table): Promise<number> {
  if (!hasTable(source, table.name) && table.optional) return 0
  let count = 0
  let batch: Row[] = []
  const rows = source.prepare(`SELECT ${table.columns.join(',')} FROM ${table.name}`)
  rows.setReadBigInts(true)
  for (const row of rows.iterate()) {
    batch.push(row)
    if (batch.length === insertBatch) {
      await insert(client, table.name, table.columns, batch)
      count += batch.length
      batch = []
    }
  }
  await insert(client, table.name, table.columns, batch)
  return count + batch.length
}

async function copyOwner(client: PoolClient, source: DatabaseSync, target: OwnerTarget): Promise<number> {
  const owner = source.prepare('SELECT id, email, salt, password_hash FROM instance_owner WHERE id = 1').get()
  if (!owner) {
    if (target.provider === 'supabase') throw new Error('The SQLite installation needs an owner before linking it to Supabase Auth.')
    return 0
  }
  if (target.provider === 'local') {
    await insert(client, 'instance_owner', ['id', 'email', 'provider', 'salt', 'password_hash'], [{ ...owner, provider: 'local' }])
  } else {
    const id = z.uuid().parse(target.userId)
    const account = await client.query('SELECT 1 FROM auth.users WHERE id = $1 AND lower(email) = lower($2) AND email_confirmed_at IS NOT NULL', [id, owner.email])
    if (!account.rowCount) throw new Error('Choose a confirmed Supabase Auth user with the same email as the existing Observer owner.')
    await insert(client, 'instance_owner', ['id', 'email', 'provider', 'provider_user_id'], [{ id: owner.id, email: owner.email, provider: 'supabase', provider_user_id: id }])
  }
  return 1
}

async function readChecks(path?: string): Promise<Row[]> {
  if (!path) return []
  const body = await readFile(path, 'utf8').catch(error => {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return '[]'
    throw error
  })
  const items = z.array(z.looseObject({ name: z.string().min(1) })).parse(JSON.parse(body))
  return items.map((item, position) => ({ name: item.name, position, body: JSON.stringify(item) }))
}

const destinationTables = [...tables.map(({ name }) => name), 'instance_owner', 'owner_sessions', 'synthetic_checks', 'investigation_turns', 'state_import']

/** Copies an offline or quiesced application's SQLite snapshots into an empty PostgreSQL state schema. */
export async function importSqliteApplicationState(pool: Pool, snapshots: Snapshots, ownerTarget: OwnerTarget): Promise<Record<string, number>> {
  const checks = await readChecks(snapshots.checksFile)
  const sources = new Map<Source, DatabaseSync>()
  try {
    for (const source of ['traceDb', 'semanticDb', 'ownerDb'] as const) {
      const connection = new DatabaseSync(snapshots[source], { readOnly: true })
      sources.set(source, connection)
      connection.exec('BEGIN')
    }
    return await postgresTransaction(pool, async client => {
      await applicationLock(client)
      await client.query('LOCK TABLE ' + destinationTables.map(name => APPLICATION_SCHEMA + '.' + name).join(',') + ' IN SHARE ROW EXCLUSIVE MODE')
      const occupied = await client.query('SELECT ' + destinationTables.map(name => `EXISTS(SELECT 1 FROM ${APPLICATION_SCHEMA}.${name})`).join(' OR ') + ' AS occupied')
      if (occupied.rows[0].occupied) throw new Error('The destination already contains Observer application data. Choose an empty database.')
      const counts: Record<string, number> = {}
      for (const table of tables) counts[table.name] = await copyTable(client, sources.get(table.source)!, table)
      counts.instance_owner = await copyOwner(client, sources.get('ownerDb')!, ownerTarget)
      for (let offset = 0; offset < checks.length; offset += insertBatch) {
        await insert(client, 'synthetic_checks', ['name', 'position', 'body'], checks.slice(offset, offset + insertBatch))
      }
      counts.synthetic_checks = checks.length
      // An interrupted worker cannot complete a claim after the installation changes database.
      await client.query(`UPDATE observer_state.semantic_task_jobs SET status = 'failed', lease_until = NULL, token = NULL, result = $1 WHERE status = 'running'`,
        [JSON.stringify({ message: 'Observer moved to another database. Review the worker output before retrying.' })])
      await client.query(`SELECT setval(pg_get_serial_sequence('observer_state.board_messages', 'seq'),
        coalesce(max(seq), 1), count(*) > 0) FROM observer_state.board_messages`)
      await client.query('INSERT INTO observer_state.state_import(id, counts) VALUES (1, $1)', [JSON.stringify(counts)])
      return counts
    })
  } finally {
    for (const source of sources.values()) source.close()
  }
}
