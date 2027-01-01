import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { CollectionSchema, RecordStore } from '../storage/record-store.js'
import { SettingsError } from './ai.js'

export interface IngestKeyView { id: string; label: string; createdAt: number }

const schema: CollectionSchema = { key: ['id'], fields: { id: 'text', label: 'text', tokenHash: 'text', createdAt: 'integer' }, unique: [['tokenHash']] }
type Stored = IngestKeyView & { tokenHash: string }
const keys = (store: RecordStore) => store.collection<Stored>('ingest_keys', schema)

const LIMIT = 20
/** How long an instance trusts its copy of the key hashes; another instance's change shows up within this time. */
const CACHE_MS = 30_000
const command = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('create'), label: z.string().trim().min(1).max(80) }),
  z.strictObject({ action: z.literal('revoke'), id: z.uuid() }),
])
const digest = (token: string) => createHash('sha256').update(token).digest('hex')

/**
 * The ingest keys the owner creates in Settings, kept in the chosen database as SHA-256 hashes; an app sends one as
 * `x-api-key`, like `OBSERVE_API_KEY`. A Context of the `RecordStore` Strategy, like `IngestRejections`.
 */
export class IngestKeys {
  private hashes?: { at: number; set: Promise<Set<string>> }

  constructor(private store: RecordStore, private readonly now: () => number = Date.now) {}

  setStrategy(store: RecordStore): void {
    this.store = store
    this.hashes = undefined
  }

  async list(): Promise<IngestKeyView[]> {
    const rows = await (await keys(this.store)).find({ orderBy: [['createdAt', 'asc']] })
    return rows.map(({ id, label, createdAt }) => ({ id, label, createdAt }))
  }

  /** The new key's token for `create` (shown once, never stored); nothing for `revoke`. */
  async change(raw: unknown): Promise<string | undefined> {
    const input = command.safeParse(raw)
    if (!input.success) throw new SettingsError(400, 'Enter a key label of at most 80 characters.')
    const entry = input.data
    try {
      if (entry.action === 'revoke') {
        if (!await (await keys(this.store)).delete({ id: entry.id })) throw new SettingsError(404, 'The ingest key no longer exists.')
        return
      }
      const token = 'obs_ingest_' + randomBytes(32).toString('base64url')
      const added = await this.store.transaction(async (store) => {
        const collection = await keys(store)
        if ((await collection.find()).length >= LIMIT) return false
        return collection.insert({ id: randomUUID(), label: entry.label, tokenHash: digest(token), createdAt: this.now() })
      })
      if (!added) throw new SettingsError(409, `Revoke an ingest key before creating another: at most ${LIMIT}.`)
      return token
    } finally {
      this.hashes = undefined
    }
  }

  /** Whether any created key exists, so that ingest needs a key. */
  async required(): Promise<boolean> {
    return (await this.current()).size > 0
  }

  async accepts(token: string | string[] | undefined): Promise<boolean> {
    return typeof token === 'string' && (await this.current()).has(digest(token))
  }

  private current(): Promise<Set<string>> {
    const at = this.now()
    if (!this.hashes || at - this.hashes.at >= CACHE_MS) {
      const set = keys(this.store).then((collection) => collection.find()).then((rows) => new Set(rows.map((row) => row.tokenHash)))
      // A failed read is not kept: the next request tries the database again.
      set.catch(() => { if (this.hashes?.set === set) this.hashes = undefined })
      this.hashes = { at, set }
    }
    return this.hashes.set
  }
}
