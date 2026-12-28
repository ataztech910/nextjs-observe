import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'

import { SqliteRecordStore } from '../src/storage/sqlite-record-store.js'
import { recordStoreContract } from './contract/records.js'

// The SQLite Concrete Strategy of `RecordStore` against its contract; each test gets its own in-memory database.
recordStoreContract('SQLite', async () => SqliteRecordStore.open(':memory:'))
recordStoreContract('SQLite over an open connection', async () => SqliteRecordStore.over(new DatabaseSync(':memory:')))

describe('a SQLite RecordStore over an open connection', () => {
  it('keeps its collections in that database, visible to SQL run on the connection', async () => {
    const db = new DatabaseSync(':memory:')
    const notes = await SqliteRecordStore.over(db).collection<{ id: string; text: string | null }>('notes', { key: ['id'], fields: { id: 'text', text: 'text' } })
    await notes.put({ id: 'a', text: 'from the store' })
    expect(db.prepare('SELECT text FROM notes WHERE id = ?').get('a')).toEqual({ text: 'from the store' })
    db.prepare('INSERT INTO notes (id, text) VALUES (?, ?)').run('b', 'from SQL')
    expect(await notes.get({ id: 'b' })).toEqual({ id: 'b', text: 'from SQL' })
    db.close()
  })
})
