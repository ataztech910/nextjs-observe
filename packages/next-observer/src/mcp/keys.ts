import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { z } from 'zod'
import { SettingsError } from '../settings/ai.js'
import type { AuthStore } from '../storage/auth-store.js'
import type { McpKeyView } from './types.js'

const tokenPattern = /^Bearer (obs_mcp_[A-Za-z0-9_-]{43})$/i
const lifetime = 30 * 86_400_000
const limit = 20
const command = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('create'), label: z.string().trim().min(1).max(80),
    project: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/),
  }),
  z.strictObject({ action: z.literal('revoke'), id: z.uuid() }),
])
const digest = (token: string) => createHash('sha256').update(token).digest('hex')

/** A Context of the `AuthStore` Strategy: it works with the keys only through that interface. */
export class McpKeys {
  constructor(private store: AuthStore, private readonly now = Date.now) {}

  setStrategy(store: AuthStore): void { this.store = store }

  list(): Promise<McpKeyView[]> {
    return this.store.listKeys()
  }

  async authenticate(header: string | undefined): Promise<string | undefined> {
    const token = tokenPattern.exec(header ?? '')?.[1]
    if (!token) return
    return this.store.keyProject(digest(token), this.now())
  }

  async change(raw: unknown, projects: ReadonlySet<string>): Promise<string | undefined> {
    const input = command.safeParse(raw)
    if (!input.success) throw new SettingsError(400, 'Enter a key label and choose a monitored project.')
    const entry = input.data
    if (entry.action === 'revoke') {
      if (!await this.store.deleteKey(entry.id)) throw new SettingsError(404, 'The assistant key no longer exists.')
      return
    }
    if (!projects.has(entry.project)) throw new SettingsError(400, 'Choose a monitored project.')
    const at = this.now()
    const token = 'obs_mcp_' + randomBytes(32).toString('base64url')
    const key = { id: randomUUID(), label: entry.label, project: entry.project, tokenHash: digest(token), createdAt: at, expiresAt: at + lifetime }
    if (!await this.store.addKey(key, at, limit)) throw new SettingsError(409, 'Revoke an assistant key before creating another.')
    return token
  }
}
