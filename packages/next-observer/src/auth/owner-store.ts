import { McpKeys } from '../mcp/keys.js'
import { TelegramAlerts } from '../alerts/telegram.js'
import { TelemetrySettings } from '../settings/telemetry.js'
import { N8nSettings } from '../settings/n8n.js'
import { MqttSettings } from '../settings/mqtt.js'
import { AiSettings } from '../settings/ai.js'
import type { Env } from '../agents/model.js'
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

type OwnerRow = { email: string; salt: string; password_hash: string }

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
  private bootstrap?: string
  private working = false
  private failureWindow = 0
  private failures = 0

  telegramAlerts() { return new TelegramAlerts(this.db) }

  mcpKeys() { return new McpKeys(this.db, this.now) }

  n8nSettings() { return new N8nSettings(this.db) }

  mqttSettings() { return new MqttSettings(this.db) }

  aiSettings(env: Env): AiSettings { return new AiSettings(this.db, env) }

  telemetrySettings(env: Env, traceDb?: string, retentionDays?: number) {
    return TelemetrySettings.open(this.db, env, traceDb, retentionDays)
  }

  constructor(path: string, private readonly now: () => number = Date.now) {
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
      `)
      this.db.prepare('INSERT OR IGNORE INTO observer_installation (id, installation_id) VALUES (1, ?)').run(randomUUID())
      if (!this.owner()) this.bootstrap = randomBytes(32).toString('base64url')
    } catch (error) {
      this.db.close()
      throw error
    }
  }

  get ownerEmail(): string | undefined { return this.owner()?.email }

  installation(): { id: string; activationKey: string | null } {
    return this.db.prepare('SELECT installation_id AS id, activation_key AS activationKey FROM observer_installation WHERE id = 1')
      .get() as { id: string; activationKey: string | null }
  }

  activateInstallation(key: string): void {
    this.db.prepare('UPDATE observer_installation SET activation_key = ? WHERE id = 1').run(key)
  }

  get setupCode(): string | undefined { return this.bootstrap }

  close(): void { this.db.close() }

  private owner(): OwnerRow | undefined {
    return this.db.prepare('SELECT email, salt, password_hash FROM instance_owner WHERE id = 1').get() as OwnerRow | undefined
  }

  status(token?: string): { setupRequired: boolean; email?: string } {
    const owner = this.owner()
    if (!owner) return { setupRequired: true }
    const session = token && TOKEN.test(token) && this.db.prepare('SELECT 1 FROM owner_sessions WHERE token_hash = ? AND expires_at > ?')
      .get(hashToken(token), this.now())
    return session ? { setupRequired: false, email: owner.email } : { setupRequired: false }
  }

  private beginAttempt(): void {
    const now = this.now()
    if (now - this.failureWindow >= LOGIN_WINDOW_MS) {
      this.failureWindow = now
      this.failures = 0
    }
    if (this.working || this.failures >= MAX_ATTEMPTS) throw new OwnerAuthError(429, 'Too many sign-in attempts. Try again shortly.')
    this.working = true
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

  private newSession(replace?: string): string {
    if (replace) this.signOut(replace)
    const token = randomBytes(32).toString('base64url')
    const now = this.now()
    this.db.prepare('DELETE FROM owner_sessions WHERE expires_at <= ?').run(now)
    this.db.prepare('INSERT INTO owner_sessions (token_hash, expires_at) VALUES (?, ?)').run(hashToken(token), now + SESSION_MS)
    return token
  }

  async setup(code: unknown, emailInput: unknown, passwordInput: unknown, replace?: string): Promise<string> {
    if (this.owner()) throw new OwnerAuthError(409, 'The instance owner already exists.')
    const email = validEmail(emailInput)
    const password = validNewPassword(passwordInput)
    this.beginAttempt()
    try {
      if (!this.bootstrap || typeof code !== 'string' || !TOKEN.test(code) ||
        !timingSafeEqual(Buffer.from(hashToken(code), 'hex'), Buffer.from(hashToken(this.bootstrap), 'hex'))) {
        this.failures++
        throw new OwnerAuthError(401, 'The setup code does not match the current Observer console.')
      }
      const salt = randomBytes(16).toString('hex')
      const key = await passwordHash(password, salt)
      const token = this.transaction(() => {
        const { changes } = this.db.prepare('INSERT OR IGNORE INTO instance_owner (id, email, salt, password_hash) VALUES (1, ?, ?, ?)')
          .run(email, salt, key.toString('hex'))
        if (!changes) throw new OwnerAuthError(409, 'The instance owner already exists.')
        return this.newSession(replace)
      })
      this.bootstrap = undefined
      this.failures = 0
      return token
    } finally { this.working = false }
  }

  async signIn(emailInput: unknown, passwordInput: unknown, replace?: string): Promise<string> {
    const owner = this.owner()
    if (!owner) throw new OwnerAuthError(409, 'Create the instance owner first.')
    const email = validEmail(emailInput)
    const password = validPassword(passwordInput)
    this.beginAttempt()
    try {
      const key = await passwordHash(password, owner.salt)
      if (!timingSafeEqual(key, Buffer.from(owner.password_hash, 'hex')) || owner.email !== email) {
        this.failures++
        throw new OwnerAuthError(401, 'Email or password is incorrect.')
      }
      return this.transaction(() => {
        if (this.owner()?.password_hash !== owner.password_hash) {
          throw new OwnerAuthError(401, 'Email or password is incorrect.')
        }
        this.failures = 0
        return this.newSession(replace)
      })
    } finally { this.working = false }
  }

  async resetPassword(passwordInput: unknown): Promise<void> {
    if (!this.owner()) throw new OwnerAuthError(409, 'Create the instance owner first.')
    const password = validNewPassword(passwordInput)
    const salt = randomBytes(16).toString('hex')
    const key = await passwordHash(password, salt)
    this.transaction(() => {
      this.db.prepare('UPDATE instance_owner SET salt = ?, password_hash = ? WHERE id = 1').run(salt, key.toString('hex'))
      this.db.exec('DELETE FROM owner_sessions')
    })
  }

  signOut(token?: string): void {
    if (token && TOKEN.test(token)) this.db.prepare('DELETE FROM owner_sessions WHERE token_hash = ?').run(hashToken(token))
  }
}
