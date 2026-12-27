import { SqliteRecordStore } from '../src/storage/sqlite-record-store.js'
import { recordStoreContract } from './contract/records.js'

// The SQLite Concrete Strategy of `RecordStore` against its contract; each test gets its own in-memory database.
recordStoreContract('SQLite', async () => SqliteRecordStore.open(':memory:'))
