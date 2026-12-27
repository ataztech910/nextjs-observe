import type { OwnerData } from '../auth/owner-store.js'
import type { McpKeyView } from '../mcp/types.js'

// The `AuthStore` Strategy (docs/STORAGE_ARCHITECTURE.md): the owner account, its sessions, the sign-in limit, the
// installation and the assistant keys. Contexts call it only through this interface; each database is one Concrete
// Strategy, and every Concrete Strategy passes the same contract suite (test/contract/auth.ts).

export type McpKeyRow = McpKeyView & { tokenHash: string }

export interface AuthStore extends OwnerData {
  /** Every stored key, newest first; expired keys stay until `addKey` removes them. */
  listKeys(): Promise<McpKeyView[]>
  /** The project of the key with this hash while it has not expired (`expiresAt > now`). */
  keyProject(tokenHash: string, now: number): Promise<string | undefined>
  /** Removes expired keys, then adds `key` unless `limit` keys remain, atomically; false at the limit. */
  addKey(key: McpKeyRow, now: number, limit: number): Promise<boolean>
  /** False when no key has this id. */
  deleteKey(id: string): Promise<boolean>
}
