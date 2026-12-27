import { McpKeys } from '../mcp/keys.js'
import { TelegramAlerts } from '../alerts/telegram.js'
import { TelemetrySettings } from '../settings/telemetry.js'
import { N8nSettings } from '../settings/n8n.js'
import { MqttSettings } from '../settings/mqtt.js'
import { AiSettings } from '../settings/ai.js'
import type { Env } from '../agents/model.js'
import type { McpKeyView } from '../mcp/types.js'
import type { AuthStore, McpKeyRow } from '../storage/auth-store.js'
import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto'
import { closeSync, openSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'

import { OWNER_PASSWORD_MAX_BYTES, OWNER_PASSWORD_MIN_LENGTH, ownerPasswordRequirements } from './password-policy.js'
import { normalizedOwnerEmail, OwnerAuthError, SESSION_SECONDS } from './protocol.js'
const SESSION_MS = SESSION_SECONDS * 1000
const LOGIN_WINDOW_MS = 60_000
const MAX_ATTEMPTS = 12
const TOKEN = /^[A-Za-z0-9_-]{43}$/
const hashToken = (token: string) => createHash('sha256').update(token).digest('hex')

export type OwnerRow = { email: string; salt: string; password_hash: string }
export type Installation = { id: string; activationKey: string | null }
export type NewSession = { tokenHash: string; expiresAt: number; now: number; replaceHash?: string }

/** Where the owner account, its sessions and the installation live. Async, so it can also be a network database. */
export interface OwnerData {
  owner(): Promise<OwnerRow | undefined>
  installation(): Promise<Installation>
  activateInstallation(key: string): Promise<void>
  hasSession(tokenHash: string, now: number): Promise<boolean>
  /** Creates the owner and its first session in one transaction; false when an owner already exists. */
  createOwner(owner: OwnerRow, session: NewSession): Promise<boolean>
  /** Starts a session while the owner's password hash is still `passwordHash`; false when it changed meanwhile. */
  startSession(passwordHash: string, session: NewSession): Promise<boolean>
  /** Sets a new password and ends every session. */
  resetPassword(salt: string, passwordHash: string): Promise<void>
  endSession(tokenHash: string): Promise<void>
  /** Failed sign-ins and setup codes in the window that started at the first failure, while it is not over. */
  failures(now: number, windowMs: number): Promise<number>
  addFailure(now: number, windowMs: number): Promise<void>
  clearFailures(): Promise<void>
  close(): Promise<void>
}

/** The SQLite Concrete Strategy of `AuthStore`. */
export class SqliteOwnerData implements AuthStore {
  // One process owns the SQLite file, so its memory is the whole picture.
  private failureWindow = 0
  private failureCount = 0

  constructor(private readonly db: DatabaseSync) {}

  /** Creates the tables of the owner, its sessions, the installation and the assistant keys in `db`. */
  static prepare(db: DatabaseSync): SqliteOwnerData {
    db.exec(`
      CREATE TABLE IF NOT EXISTS instance_owner (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        email TEXT NOT NULL, salt TEXT NOT NULL, password_hash TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS owner_sessions (
        token_hash TEXT PRIMARY KEY, expires_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS owner_sessions_expiry ON owner_sessions(expires_at);
      CREATE TABLE IF NOT EXISTS observer_installation (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        installation_id TEXT UNIQUE NOT NULL, activation_key TEXT
      );
      CREATE TABLE IF NOT EXISTS mcp_keys (
        id TEXT PRIMARY KEY, label TEXT NOT NULL, project TEXT NOT NULL,
        token_hash TEXT NOT NULL UNIQUE, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL
      );
    `)
    db.prepare('INSERT OR IGNORE INTO observer_installation (id, installation_id) VALUES (1, ?)').run(randomUUID())
    return new SqliteOwnerData(db)
  }

  async listKeys(): Promise<McpKeyView[]> {
    return this.db.prepare(`SELECT id, label, project, created_at AS createdAt, expires_at AS expiresAt
      FROM mcp_keys ORDER BY created_at DESC, rowid DESC`).all() as McpKeyView[]
  }

  async keyProject(tokenHash: string, now: number) {
    const row = this.db.prepare('SELECT project FROM mcp_keys WHERE token_hash = ? AND expires_at > ?').get(tokenHash, now)
    return typeof row?.project === 'string' ? row.project : undefined
  }

  async addKey(key: McpKeyRow, now: number, limit: number) {
    return this.transaction(() => {
      this.db.prepare('DELETE FROM mcp_keys WHERE expires_at <= ?').run(now)
      if (Number(this.db.prepare('SELECT count(*) AS count FROM mcp_keys').get()?.count) >= limit) return false
      this.db.prepare('INSERT INTO mcp_keys (id, label, project, token_hash, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)')
        .run(key.id, key.label, key.project, key.tokenHash, key.createdAt, key.expiresAt)
      return true
    })
  }

  async deleteKey(id: string) {
    return Boolean(this.db.prepare('DELETE FROM mcp_keys WHERE id = ?').run(id).changes)
  }

  async failures(now: number, windowMs: number) {
    return now - this.failureWindow < windowMs ? this.failureCount : 0
  }

  async addFailure(now: number, windowMs: number) {
    if (now - this.failureWindow >= windowMs) {
      this.failureWindow = now
      this.failureCount = 0
    }
    this.failureCount++
  }

  async clearFailures() { this.failureCount = 0 }

  ownerRow(): OwnerRow | undefined {
    return this.db.prepare('SELECT email, salt, password_hash FROM instance_owner WHERE id = 1').get() as OwnerRow | undefined
  }

  async owner() { return this.ownerRow() }

  async installation(): Promise<Installation> {
    return this.db.prepare('SELECT installation_id AS id, activation_key AS activationKey FROM observer_installation WHERE id = 1')
      .get() as Installation
  }

  async activateInstallation(key: string) {
    this.db.prepare('UPDATE observer_installation SET activation_key = ? WHERE id = 1').run(key)
  }

  async hasSession(tokenHash: string, now: number) {
    return Boolean(this.db.prepare('SELECT 1 FROM owner_sessions WHERE token_hash = ? AND expires_at > ?').get(tokenHash, now))
  }

  async createOwner(owner: OwnerRow, session: NewSession) {
    return this.transaction(() => {
      const { changes } = this.db.prepare('INSERT OR IGNORE INTO instance_owner (id, email, salt, password_hash) VALUES (1, ?, ?, ?)')
        .run(owner.email, owner.salt, owner.password_hash)
      if (!changes) return false
      this.insertSession(session)
      return true
    })
  }

  async startSession(passwordHash: string, session: NewSession) {
    return this.transaction(() => {
      if (this.ownerRow()?.password_hash !== passwordHash) return false
      this.insertSession(session)
      return true
    })
  }

  async resetPassword(salt: string, passwordHash: string) {
    this.transaction(() => {
      this.db.prepare('UPDATE instance_owner SET salt = ?, password_hash = ? WHERE id = 1').run(salt, passwordHash)
      this.db.exec('DELETE FROM owner_sessions')
    })
  }

  async endSession(tokenHash: string) {
    this.db.prepare('DELETE FROM owner_sessions WHERE token_hash = ?').run(tokenHash)
  }

  /** The database is the store's own; OwnerAuthStore closes it. */
  async close() {}

  private insertSession({ tokenHash, expiresAt, now, replaceHash }: NewSession) {
    if (replaceHash) this.db.prepare('DELETE FROM owner_sessions WHERE token_hash = ?').run(replaceHash)
    this.db.prepare('DELETE FROM owner_sessions WHERE expires_at <= ?').run(now)
    this.db.prepare('INSERT INTO owner_sessions (token_hash, expires_at) VALUES (?, ?)').run(tokenHash, expiresAt)
  }

  private transaction<T>(change: () => T): T {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const result = change()
      this.db.exec('COMMIT')
      return result
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }
}

function passwordHash(password: string, salt: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, Buffer.from(salt, 'hex'), 32, { N: 32_768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 },
      (error, key) => error ? reject(error) : resolve(key))
  })
}

function validEmail(value: unknown): string {
  const email = normalizedOwnerEmail(value)
  if (!email) throw new OwnerAuthError(400, 'Enter a valid email address.')
  return email
}

function validPassword(value: unknown): string {
  if (typeof value !== 'string' || !value.length || Buffer.byteLength(value) > OWNER_PASSWORD_MAX_BYTES) {
    throw new OwnerAuthError(400, 'Enter a password.')
  }
  return value
}

function validNewPassword(value: unknown): string {
  if (typeof value !== 'string' || ownerPasswordRequirements(value).some((rule) => !rule.met)) {
    throw new OwnerAuthError(400, `Enter at least ${OWNER_PASSWORD_MIN_LENGTH} password characters, including an uppercase letter and a number, and no more than ${OWNER_PASSWORD_MAX_BYTES} bytes.`)
  }
  return value
}

export class OwnerAuthStore {
  private readonly db: DatabaseSync
  private readonly data: AuthStore
  private bootstrap?: string
  private working = false

  telegramAlerts() { return new TelegramAlerts(this.db) }

  mcpKeys() { return new McpKeys(this.data, this.now) }

  n8nSettings() { return new N8nSettings(this.db) }

  mqttSettings() { return new MqttSettings(this.db) }

  aiSettings(env: Env): AiSettings { return new AiSettings(this.db, env) }

  telemetrySettings(env: Env, traceDb?: string, retentionDays?: number) {
    return TelemetrySettings.open(this.db, env, traceDb, retentionDays)
  }

  /** With `postgresUrl` the owner, its sessions and the installation live in PostgreSQL; the settings stay at `path`. */
  static async open(path: string, { postgresUrl, now = Date.now }: { postgresUrl?: string; now?: () => number } = {}): Promise<OwnerAuthStore> {
    if (!postgresUrl) return new OwnerAuthStore(path, now)
    const { PostgresOwnerData } = await import('./postgres-owner-data.js')
    const data = await PostgresOwnerData.connect(postgresUrl)
    let store: OwnerAuthStore | undefined
    try {
      store = new OwnerAuthStore(path, now, data)
      if (!await data.owner()) store.bootstrap = randomBytes(32).toString('base64url')
      return store
    } catch (error) {
      await (store ? store.close() : data.close())
      throw error
    }
  }

  constructor(path: string, private readonly now: () => number = Date.now, data?: AuthStore) {
    if (path !== ':memory:') {
      try { closeSync(openSync(path, 'wx', 0o600)) } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
      }
    }
    this.db = new DatabaseSync(path)
    try {
      this.db.exec(`
        PRAGMA journal_mode = WAL;
        PRAGMA busy_timeout = 2000;
      `)
      const sqlite = SqliteOwnerData.prepare(this.db)
      if (data) this.data = data
      else {
        this.data = sqlite
        if (!sqlite.ownerRow()) this.bootstrap = randomBytes(32).toString('base64url')
      }
    } catch (error) {
      this.db.close()
      throw error
    }
  }

  async ownerEmail(): Promise<string | undefined> { return (await this.data.owner())?.email }

  installation(): Promise<Installation> { return this.data.installation() }

  activateInstallation(key: string): Promise<void> { return this.data.activateInstallation(key) }

  get setupCode(): string | undefined { return this.bootstrap }

  close(): Promise<void> {
    this.db.close()
    return this.data.close()
  }

  async status(token?: string): Promise<{ setupRequired: boolean; email?: string }> {
    const owner = await this.data.owner()
    if (!owner) return { setupRequired: true }
    const session = token && TOKEN.test(token) && await this.data.hasSession(hashToken(token), this.now())
    return session ? { setupRequired: false, email: owner.email } : { setupRequired: false }
  }

  /** One attempt at a time in this process; the failure count comes from OwnerData, shared when the database is. */
  private async beginAttempt(): Promise<void> {
    if (this.working) throw new OwnerAuthError(429, 'Too many sign-in attempts. Try again shortly.')
    this.working = true
    try {
      if (await this.data.failures(this.now(), LOGIN_WINDOW_MS) >= MAX_ATTEMPTS) {
        throw new OwnerAuthError(429, 'Too many sign-in attempts. Try again shortly.')
      }
    } catch (error) {
      this.working = false
      throw error
    }
  }

  /** A new session token; the session itself is written by OwnerData, together with the change it belongs to. */
  private newSession(replace?: string): { token: string; session: NewSession } {
    const token = randomBytes(32).toString('base64url')
    const now = this.now()
    const replaceHash = replace && TOKEN.test(replace) ? hashToken(replace) : undefined
    return { token, session: { tokenHash: hashToken(token), expiresAt: now + SESSION_MS, now, ...(replaceHash ? { replaceHash } : {}) } }
  }

  async setup(code: unknown, emailInput: unknown, passwordInput: unknown, replace?: string): Promise<string> {
    if (await this.data.owner()) {
      // Another instance on a shared database may have created the owner since this one started.
      this.bootstrap = undefined
      throw new OwnerAuthError(409, 'The instance owner already exists.')
    }
    const email = validEmail(emailInput)
    const password = validNewPassword(passwordInput)
    await this.beginAttempt()
    try {
      if (!this.bootstrap || typeof code !== 'string' || !TOKEN.test(code) ||
        !timingSafeEqual(Buffer.from(hashToken(code), 'hex'), Buffer.from(hashToken(this.bootstrap), 'hex'))) {
        await this.data.addFailure(this.now(), LOGIN_WINDOW_MS)
        throw new OwnerAuthError(401, 'The setup code does not match the current Observer console.')
      }
      const salt = randomBytes(16).toString('hex')
      const key = await passwordHash(password, salt)
      const { token, session } = this.newSession(replace)
      if (!await this.data.createOwner({ email, salt, password_hash: key.toString('hex') }, session)) {
        this.bootstrap = undefined
        throw new OwnerAuthError(409, 'The instance owner already exists.')
      }
      this.bootstrap = undefined
      await this.data.clearFailures()
      return token
    } finally { this.working = false }
  }

  async signIn(emailInput: unknown, passwordInput: unknown, replace?: string): Promise<string> {
    const owner = await this.data.owner()
    if (!owner) throw new OwnerAuthError(409, 'Create the instance owner first.')
    const email = validEmail(emailInput)
    const password = validPassword(passwordInput)
    await this.beginAttempt()
    try {
      const key = await passwordHash(password, owner.salt)
      if (!timingSafeEqual(key, Buffer.from(owner.password_hash, 'hex')) || owner.email !== email) {
        await this.data.addFailure(this.now(), LOGIN_WINDOW_MS)
        throw new OwnerAuthError(401, 'Email or password is incorrect.')
      }
      const { token, session } = this.newSession(replace)
      if (!await this.data.startSession(owner.password_hash, session)) {
        throw new OwnerAuthError(401, 'Email or password is incorrect.')
      }
      await this.data.clearFailures()
      return token
    } finally { this.working = false }
  }

  async resetPassword(passwordInput: unknown): Promise<void> {
    if (!await this.data.owner()) throw new OwnerAuthError(409, 'Create the instance owner first.')
    const password = validNewPassword(passwordInput)
    const salt = randomBytes(16).toString('hex')
    const key = await passwordHash(password, salt)
    await this.data.resetPassword(salt, key.toString('hex'))
  }

  async signOut(token?: string): Promise<void> {
    if (token && TOKEN.test(token)) await this.data.endSession(hashToken(token))
  }
}
