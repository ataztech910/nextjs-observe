import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import type { Pool, PoolClient } from 'pg'
import { postgresTransaction } from '../collector/postgres-query.js'
import { applicationLock } from '../database/postgres-state.js'
import type { OwnerBackend } from './owner-backend.js'
import { hashToken, passwordHash, SESSION_MS, TOKEN, validEmail, validNewPassword, validPassword } from './owner-credentials.js'
import { OwnerAuthError } from './protocol.js'
import type { SupabasePassword } from './supabase-password.js'

interface OwnerRow {
  email: string
  provider: 'local' | 'supabase'
  provider_user_id: string | null
  salt: string | null
  password_hash: string | null
}

type Authentication = { provider: 'local' } | { provider: 'supabase'; auth: SupabasePassword }
const INVALID = 'Email or password is incorrect.'
const WINDOW_MS = 60_000
const MAX_ATTEMPTS = 12

export class PostgresOwnerStore implements OwnerBackend {
  private bootstrap?: string
  private working = false
  private failureWindow = 0
  private failures = 0

  private constructor(private readonly pool: Pool, private readonly authentication: Authentication, private readonly now: () => number) {}

  static async connect(pool: Pool, authentication: Authentication, now = Date.now): Promise<PostgresOwnerStore> {
    const store = new PostgresOwnerStore(pool, authentication, now)
    await pool.query('INSERT INTO observer_state.observer_installation(id, installation_id) VALUES (1, $1) ON CONFLICT (id) DO NOTHING', [randomUUID()])
    const owner = await store.owner()
    if (owner && owner.provider !== authentication.provider) throw new Error('The saved owner uses a different authentication provider.')
    if (!owner) store.bootstrap = randomBytes(32).toString('base64url')
    return store
  }

  get setupCode(): string | undefined { return this.bootstrap }
  get ownerEmail(): Promise<string | undefined> { return this.owner().then(owner => owner?.email) }

  private async owner(client: Pick<Pool, 'query'> = this.pool): Promise<OwnerRow | undefined> {
    const { rows } = await client.query<OwnerRow>('SELECT email, provider, provider_user_id, salt, password_hash FROM observer_state.instance_owner WHERE id = 1')
    return rows[0]
  }

  async installation(): Promise<{ id: string; activationKey: string | null }> {
    const { rows } = await this.pool.query<{ id: string; activationKey: string | null }>(
      'SELECT installation_id AS id, activation_key AS "activationKey" FROM observer_state.observer_installation WHERE id = 1')
    return rows[0]
  }

  async activateInstallation(key: string): Promise<void> {
    await this.pool.query('UPDATE observer_state.observer_installation SET activation_key = $1 WHERE id = 1', [key])
  }

  async status(token?: string): Promise<{ setupRequired: boolean; email?: string }> {
    const result = await this.pool.query<{ email: string; signed_in: boolean }>(
      `SELECT email, EXISTS(SELECT 1 FROM observer_state.owner_sessions WHERE token_hash = $1 AND expires_at > $2) AS signed_in
       FROM observer_state.instance_owner WHERE id = 1`, [token && TOKEN.test(token) ? hashToken(token) : null, this.now()])
    const row = result.rows[0]
    return row ? { setupRequired: false, ...(row.signed_in ? { email: row.email } : {}) } : { setupRequired: true }
  }

  private async attempt<T>(work: () => Promise<T>): Promise<T> {
    const now = this.now()
    if (now - this.failureWindow >= WINDOW_MS) {
      this.failureWindow = now
      this.failures = 0
    }
    if (this.working || this.failures >= MAX_ATTEMPTS) throw new OwnerAuthError(429, 'Too many sign-in attempts. Try again shortly.')
    this.working = true
    try {
      const result = await work()
      this.failures = 0
      return result
    } catch (error) {
      if (error instanceof OwnerAuthError && error.status === 401) this.failures++
      throw error
    } finally { this.working = false }
  }

  private async session(client: PoolClient, expiresInMs: number, replace?: string): Promise<string> {
    const now = this.now()
    const token = randomBytes(32).toString('base64url')
    await client.query('DELETE FROM observer_state.owner_sessions WHERE expires_at <= $1 OR token_hash = $2',
      [now, replace && TOKEN.test(replace) ? hashToken(replace) : null])
    await client.query('INSERT INTO observer_state.owner_sessions (token_hash, expires_at) VALUES ($1, $2)', [hashToken(token), now + expiresInMs])
    return token
  }

  async setup(code: unknown, emailInput: unknown, passwordInput: unknown, replace?: string): Promise<string> {
    return this.attempt(async () => {
      if (await this.owner()) throw new OwnerAuthError(409, 'The instance owner already exists.')
      if (!this.bootstrap || typeof code !== 'string' || !TOKEN.test(code)
        || !timingSafeEqual(Buffer.from(hashToken(code), 'hex'), Buffer.from(hashToken(this.bootstrap), 'hex'))) {
        throw new OwnerAuthError(401, 'The setup code does not match the current Observer console.')
      }
      const email = validEmail(emailInput)
      const mode = this.authentication
      const supabase = mode.provider === 'supabase' ? await mode.auth.signIn(email, passwordInput) : undefined
      const salt = supabase ? null : randomBytes(16).toString('hex')
      const key = salt ? (await passwordHash(validNewPassword(passwordInput), salt)).toString('hex') : null
      const session = await postgresTransaction(this.pool, async client => {
        await applicationLock(client)
        const result = await client.query(
          'INSERT INTO observer_state.instance_owner(id, email, provider, provider_user_id, salt, password_hash) VALUES (1, $1, $2, $3, $4, $5) ON CONFLICT (id) DO NOTHING',
          [email, mode.provider, supabase?.id ?? null, salt, key])
        if (!result.rowCount) throw new OwnerAuthError(409, 'The instance owner already exists.')
        return this.session(client, supabase ? Math.min(SESSION_MS, supabase.expiresIn * 1000) : SESSION_MS, replace)
      })
      this.bootstrap = undefined
      return session
    })
  }

  async signIn(emailInput: unknown, passwordInput: unknown, replace?: string): Promise<string> {
    return this.attempt(async () => {
      const owner = await this.owner()
      if (!owner) throw new OwnerAuthError(409, 'Create the instance owner first.')
      const email = validEmail(emailInput)
      const password = validPassword(passwordInput)
      const mode = this.authentication
      if (email !== owner.email || owner.provider !== mode.provider) throw new OwnerAuthError(401, INVALID)
      let expiresInMs = SESSION_MS
      if (mode.provider === 'supabase') {
        const account = await mode.auth.signIn(email, password)
        if (account.id !== owner.provider_user_id) throw new OwnerAuthError(401, INVALID)
        expiresInMs = Math.min(SESSION_MS, account.expiresIn * 1000)
      } else {
        const key = await passwordHash(password, owner.salt!)
        if (!timingSafeEqual(key, Buffer.from(owner.password_hash!, 'hex'))) throw new OwnerAuthError(401, INVALID)
      }
      return postgresTransaction(this.pool, async client => {
        await applicationLock(client)
        const current = await this.owner(client)
        if (!current || current.email !== owner.email || current.provider !== owner.provider
          || current.provider_user_id !== owner.provider_user_id || current.password_hash !== owner.password_hash) {
          throw new OwnerAuthError(401, INVALID)
        }
        return this.session(client, expiresInMs, replace)
      })
    })
  }

  async signOut(token?: string): Promise<void> {
    if (token && TOKEN.test(token)) await this.pool.query('DELETE FROM observer_state.owner_sessions WHERE token_hash = $1', [hashToken(token)])
  }
}
