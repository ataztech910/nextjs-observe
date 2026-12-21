import { DatabaseSync } from 'node:sqlite'
import type { ClickHouseStorageOptions } from './clickhouse-storage.js'
import type { NormalizedSpan } from './types.js'

interface MigrationTarget {
  insertSpansOnce(spans: NormalizedSpan[]): Promise<NormalizedSpan[]>
  close(): Promise<void>
}

export async function migrateSqliteTraces(path: string, options: ClickHouseStorageOptions): Promise<{ read: number; copied: number }> {
  const { ClickHouseStorage } = await import('./clickhouse-storage.js')
  return migrateSqliteTracesTo(path, options.retentionDays, () => ClickHouseStorage.connect(options))
}

export async function migrateSqliteTracesTo(path: string, retentionDays: number | undefined, connect: () => Promise<MigrationTarget>): Promise<{ read: number; copied: number }> {
  const db = new DatabaseSync(path, { readOnly: true })
  let target: MigrationTarget | undefined
  try {
    const { last, oldest } = db.prepare('SELECT coalesce(max(seq), 0) AS last, min(start_ms) AS oldest FROM spans').get()!
    if (oldest !== null && Number(oldest) < Date.now() - (retentionDays ?? 14) * 86_400_000) {
      throw new Error('Part of the SQLite history exceeds the destination retention. Set OBSERVE_TRACE_RETENTION_DAYS high enough before creating the target tables.')
    }
    target = await connect()
    let cursor = 0
    let read = 0
    let copied = 0
    const select = db.prepare('SELECT seq, body FROM spans WHERE seq > ? AND seq <= ? ORDER BY seq LIMIT 400')
    for (;;) {
      const batch = select.all(cursor, Number(last))
      if (batch.length === 0) break
      const accepted = await target.insertSpansOnce(batch.map(({ body }) => JSON.parse(body as string) as NormalizedSpan))
      cursor = Number(batch.at(-1)!.seq)
      read += batch.length
      copied += accepted.length
    }
    return { read, copied }
  } finally {
    db.close()
    await target?.close()
  }
}
