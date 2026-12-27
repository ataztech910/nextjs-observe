import { DatabaseSync } from 'node:sqlite'

import { SqliteOwnerData } from '../src/auth/owner-store.js'
import { authStoreContract } from './contract/auth.js'

// The SQLite Concrete Strategy of `AuthStore` against its contract; each test gets its own in-memory database.
authStoreContract('SQLite', async () => SqliteOwnerData.prepare(new DatabaseSync(':memory:')))
