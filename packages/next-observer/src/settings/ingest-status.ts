import type { CollectionSchema, RecordStore } from '../storage/record-store.js'

export type RejectionReason = 'missing' | 'wrong'
export interface IngestRejection { at: number; reason: RejectionReason }

const schema: CollectionSchema = { key: ['id'], fields: { id: 'text', at: 'integer', reason: 'text' } }
type Stored = { id: string; at: number; reason: RejectionReason }
const rejections = (store: RecordStore) => store.collection<Stored>('ingest_rejections', schema)

/** How often one instance writes the same reason: refused traffic must not become a database write per request. */
const WRITE_EVERY_MS = 60_000

/** The last telemetry request refused for its ingest key, kept in the chosen database so every instance sees it. */
export class IngestRejections {
  private readonly written = new Map<RejectionReason, number>()

  constructor(private store: RecordStore, private readonly now: () => number = Date.now) {}

  setStrategy(store: RecordStore): void {
    this.store = store
    this.written.clear()
  }

  /** Never throws: a refused request is answered 401 whether or not it could be noted. */
  async record(reason: RejectionReason): Promise<void> {
    const at = this.now()
    const previous = this.written.get(reason)
    if (previous !== undefined && at - previous < WRITE_EVERY_MS) return
    this.written.set(reason, at)
    try {
      await (await rejections(this.store)).put({ id: 'last', at, reason })
    } catch (error) {
      console.error('[next-observer ingest]', error)
    }
  }

  async last(): Promise<IngestRejection | null> {
    const row = await (await rejections(this.store)).get({ id: 'last' })
    return row ? { at: row.at, reason: row.reason } : null
  }
}
