import { createHash, randomBytes, randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'
import { SettingsError } from '../settings/ai.js'
import type { McpKeyView } from './types.js'

const tokenPattern = /^Bearer (obs_mcp_[A-Za-z0-9_-]{43})$/i
const lifetime = 30 * 86_400_000
const fields = 'id, label, project, created_at AS createdAt, expires_at AS expiresAt'
const command = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('create'), label: z.string().trim().min(1).max(80),
    project: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/),
  }),
  z.strictObject({ action: z.literal('revoke'), id: z.uuid() }),
])
const digest = (token: string) => createHash('sha256').update(token).digest('hex')

export class McpKeys {
  constructor(private readonly db: DatabaseSync, private readonly now = Date.now) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS mcp_keys (
        id TEXT PRIMARY KEY, label TEXT NOT NULL, project TEXT NOT NULL,
        token_hash TEXT NOT NULL UNIQUE, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL
      );
    `)
  }

  list(): McpKeyView[] {
    return this.db.prepare(`SELECT ${fields} FROM mcp_keys ORDER BY created_at DESC, rowid DESC`).all() as McpKeyView[]
  }

  authenticate(header: string | undefined): string | undefined {
    const token = tokenPattern.exec(header ?? '')?.[1]
    if (!token) return
    const row = this.db.prepare('SELECT project FROM mcp_keys WHERE token_hash = ? AND expires_at > ?')
      .get(digest(token), this.now())
    return typeof row?.project === 'string' ? row.project : undefined
  }

  change(raw: unknown, projects: ReadonlySet<string>): string | undefined {
    const input = command.safeParse(raw)
    if (!input.success) throw new SettingsError(400, 'Enter a key label and choose a monitored project.')
    const entry = input.data
    if (entry.action === 'revoke') {
      if (!this.db.prepare('DELETE FROM mcp_keys WHERE id = ?').run(entry.id).changes) {
        throw new SettingsError(404, 'The assistant key no longer exists.')
      }
      return
    }
    if (!projects.has(entry.project)) throw new SettingsError(400, 'Choose a monitored project.')
    const at = this.now()
    this.db.prepare('DELETE FROM mcp_keys WHERE expires_at <= ?').run(at)
    const active = this.db.prepare('SELECT count(*) AS count FROM mcp_keys').get()
    if (Number(active?.count) >= 20) throw new SettingsError(409, 'Revoke an assistant key before creating another.')
    const token = 'obs_mcp_' + randomBytes(32).toString('base64url')
    this.db.prepare('INSERT INTO mcp_keys VALUES (?, ?, ?, ?, ?, ?)')
      .run(randomUUID(), entry.label, entry.project, digest(token), at, at + lifetime)
    return token
  }
}
