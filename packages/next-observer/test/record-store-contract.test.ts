import { MemoryRecordStore } from './contract/memory-record-store.js'
import { recordStoreContract } from './contract/records.js'

recordStoreContract('in memory', async () => MemoryRecordStore.open())
