import { randomUUID } from 'node:crypto'
import { Pool, type PoolClient } from 'pg'

import { postgresTransaction } from '../collector/postgres-query.js'
import type { McpKeyView } from '../mcp/types.js'
import type { AuthStore, McpKeyRow } from '../storage/auth-store.js'
import type { Installation, NewSession, OwnerRow } from './owner-store.js'

const SCHEMA = `
  DO $schema$
  BEGIN
    IF to_regnamespace('observer_auth') IS NULL THEN
      CREATE SCHEMA observer_auth;
    END IF;
  END
  $schema$;
  CREATE TABLE IF NOT EXISTS observer_auth.owner (
    id integer PRIMARY KEY CHECK (id = 1),
    email text NOT NULL, salt text NOT NULL, password_hash text NOT NULL
  );
  CREATE TABLE IF NOT EXISTS observer_auth.sessions (token_hash text PRIMARY KEY, expires_at bigint NOT NULL);
  CREATE INDEX IF NOT EXISTS observer_auth_sessions_expiry ON observer_auth.sessions (expires_at);
  CREATE TABLE IF NOT EXISTS observer_auth.installation (
    id integer PRIMARY KEY CHECK (id = 1),
    installation_id text UNIQUE NOT NULL, activation_key text
  );
  CREATE TABLE IF NOT EXISTS observer_auth.login_failures (
    id integer PRIMARY KEY CHECK (id = 1), window_start bigint NOT NULL, failures integer NOT NULL
  );
  CREATE TABLE IF NOT EXISTS observer_auth.mcp_keys (
    id text PRIMARY KEY, label text NOT NULL, project text NOT NULL,
    token_hash text NOT NULL UNIQUE, created_at bigint NOT NULL, expires_at bigint NOT NULL
  );
`

async function insertSession(client: PoolClient, { tokenHash, expiresAt, now, replaceHash }: NewSession) {
  if (replaceHash) await client.query('DELETE FROM observer_auth.sessions WHERE token_hash = $1', [replaceHash])
  await client.query('DELETE FROM observer_auth.sessions WHERE expires_at <= $1', [now])
  await client.query('INSERT INTO observer_auth.sessions (token_hash, expires_at) VALUES ($1, $2)', [tokenHash, expiresAt])
}

/**
 * The PostgreSQL Concrete Strategy of `AuthStore`: the owner, its sessions, the installation id and the assistant keys,
 * shared by every Observer instance on the database.
 */
export class PostgresOwnerData implements AuthStore {
  private constructor(private readonly pool: Pool) {}

  static async connect(url: string): Promise<PostgresOwnerData> {
    let endpoint: URL
    try { endpoint = new URL(url) } catch { throw new Error('OBSERVE_POSTGRES_URL must be a PostgreSQL connection URL.') }
    if (!['postgres:', 'postgresql:'].includes(endpoint.protocol)) throw new Error('OBSERVE_POSTGRES_URL must be a PostgreSQL connection URL.')
    const pool = new Pool({ connectionString: endpoint.toString(), max: 4, connectionTimeoutMillis: 10_000, statement_timeout: 10_000 })
    pool.on('error', () => console.warn('[next-observer] PostgreSQL closed an idle owner store connection.'))
    try {
      await postgresTransaction(pool, async (client) => {
        await client.query('SELECT pg_advisory_xact_lock(1280195315, 2)')
        await client.query(SCHEMA)
        await client.query('INSERT INTO observer_auth.installation (id, installation_id) VALUES (1, $1) ON CONFLICT (id) DO NOTHING', [randomUUID()])
      })
      return new PostgresOwnerData(pool)
    } catch (error) {
      await pool.end()
      throw error
    }
  }

  async owner(): Promise<OwnerRow | undefined> {
    return (await this.pool.query<OwnerRow>('SELECT email, salt, password_hash FROM observer_auth.owner WHERE id = 1')).rows[0]
  }

  async installation(): Promise<Installation> {
    const { rows } = await this.pool.query<Installation>(
      'SELECT installation_id AS id, activation_key AS "activationKey" FROM observer_auth.installation WHERE id = 1')
    return rows[0]!
  }

  async activateInstallation(key: string) {
    await this.pool.query('UPDATE observer_auth.installation SET activation_key = $1 WHERE id = 1', [key])
  }

  async hasSession(tokenHash: string, now: number) {
    const { rowCount } = await this.pool.query('SELECT 1 FROM observer_auth.sessions WHERE token_hash = $1 AND expires_at > $2', [tokenHash, now])
    return Boolean(rowCount)
  }

  async createOwner(owner: OwnerRow, session: NewSession) {
    return postgresTransaction(this.pool, async (client) => {
      const { rowCount } = await client.query(
        'INSERT INTO observer_auth.owner (id, email, salt, password_hash) VALUES (1, $1, $2, $3) ON CONFLICT (id) DO NOTHING',
        [owner.email, owner.salt, owner.password_hash])
      if (!rowCount) return false
      await insertSession(client, session)
      return true
    })
  }

  async startSession(passwordHash: string, session: NewSession) {
    return postgresTransaction(this.pool, async (client) => {
      // The row lock orders this against a password reset: a session is never written for an old password.
      const { rows } = await client.query<{ password_hash: string }>('SELECT password_hash FROM observer_auth.owner WHERE id = 1 FOR UPDATE')
      if (rows[0]?.password_hash !== passwordHash) return false
      await insertSession(client, session)
      return true
    })
  }

  async resetPassword(salt: string, passwordHash: string) {
    await postgresTransaction(this.pool, async (client) => {
      await client.query('UPDATE observer_auth.owner SET salt = $1, password_hash = $2 WHERE id = 1', [salt, passwordHash])
      await client.query('DELETE FROM observer_auth.sessions')
    })
  }

  async endSession(tokenHash: string) {
    await this.pool.query('DELETE FROM observer_auth.sessions WHERE token_hash = $1', [tokenHash])
  }

  async failures(now: number, windowMs: number) {
    const { rows } = await this.pool.query<{ failures: number }>(
      'SELECT failures FROM observer_auth.login_failures WHERE id = 1 AND window_start > $1', [now - windowMs])
    return rows[0]?.failures ?? 0
  }

  async addFailure(now: number, windowMs: number) {
    // One statement, so failures counted on several instances at once are never lost. SET sees the old row.
    await this.pool.query(`INSERT INTO observer_auth.login_failures AS f (id, window_start, failures) VALUES (1, $1, 1)
      ON CONFLICT (id) DO UPDATE SET
        window_start = CASE WHEN f.window_start <= $2 THEN $1 ELSE f.window_start END,
        failures = CASE WHEN f.window_start <= $2 THEN 1 ELSE f.failures + 1 END`, [now, now - windowMs])
  }

  async clearFailures() {
    await this.pool.query('DELETE FROM observer_auth.login_failures')
  }

  async listKeys(): Promise<McpKeyView[]> {
    const { rows } = await this.pool.query<McpKeyView>(`SELECT id, label, project, created_at AS "createdAt",
      expires_at AS "expiresAt" FROM observer_auth.mcp_keys ORDER BY created_at DESC, id DESC`)
    return rows.map((row) => ({ ...row, createdAt: Number(row.createdAt), expiresAt: Number(row.expiresAt) }))
  }

  async keyProject(tokenHash: string, now: number) {
    const { rows } = await this.pool.query<{ project: string }>(
      'SELECT project FROM observer_auth.mcp_keys WHERE token_hash = $1 AND expires_at > $2', [tokenHash, now])
    return rows[0]?.project
  }

  async addKey(key: McpKeyRow, now: number, limit: number) {
    return postgresTransaction(this.pool, async (client) => {
      // The lock orders every addKey on this database, so instances sharing it never pass the limit together.
      await client.query('SELECT pg_advisory_xact_lock(1280195315, 3)')
      await client.query('DELETE FROM observer_auth.mcp_keys WHERE expires_at <= $1', [now])
      const { rows } = await client.query<{ count: string }>('SELECT count(*) AS count FROM observer_auth.mcp_keys')
      if (Number(rows[0]?.count) >= limit) return false
      await client.query(`INSERT INTO observer_auth.mcp_keys (id, label, project, token_hash, created_at, expires_at)
        VALUES ($1, $2, $3, $4, $5, $6)`, [key.id, key.label, key.project, key.tokenHash, key.createdAt, key.expiresAt])
      return true
    })
  }

  async deleteKey(id: string) {
    const { rowCount } = await this.pool.query('DELETE FROM observer_auth.mcp_keys WHERE id = $1', [id])
    return Boolean(rowCount)
  }

  async close() {
    await this.pool.end()
  }
}
