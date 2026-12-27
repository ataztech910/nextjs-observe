import { authStoreContract } from './contract/auth.js'
import { MemoryAuthStore } from './contract/memory-auth-store.js'

authStoreContract('in memory', async () => new MemoryAuthStore())
