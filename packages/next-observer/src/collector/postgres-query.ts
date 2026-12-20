import type { Pool, PoolClient } from 'pg'

export class PgParameters {
  readonly values: unknown[] = []

  add(value: unknown): string {
    return '$' + this.values.push(value)
  }
}

export async function postgresTransaction<T>(pool: Pool, action: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect()
  let broken = false
  try {
    await client.query('BEGIN')
    try {
      const result = await action(client)
      await client.query('COMMIT')
      return result
    } catch (error) {
      try { await client.query('ROLLBACK') } catch { broken = true }
      throw error
    }
  } finally {
    client.release(broken)
  }
}
