import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import type { NewSession, OwnerRow } from '../../src/auth/owner-store.js'
import type { AuthStore, McpKeyRow } from '../../src/storage/auth-store.js'

// The contract every `AuthStore` Concrete Strategy must pass. `open` returns a store over an empty database.

const owner: OwnerRow = { email: 'owner@example.com', salt: 's1', password_hash: 'h1' }
const other: OwnerRow = { email: 'other@example.com', salt: 's9', password_hash: 'h9' }

const session = (tokenHash: string, now = 1_000, expiresAt = now + 60_000, replaceHash?: string): NewSession => ({
  tokenHash,
  now,
  expiresAt,
  ...(replaceHash ? { replaceHash } : {}),
})

const key = (id: string, createdAt: number, expiresAt = createdAt + 60_000): McpKeyRow => ({
  id,
  label: `key ${id}`,
  project: 'shop',
  createdAt,
  expiresAt,
  tokenHash: `hash-${id}`,
})

export function authStoreContract(name: string, open: () => Promise<AuthStore>): void {
  describe(`AuthStore contract: ${name}`, () => {
    let store: AuthStore

    beforeEach(async () => {
      store = await open()
    })
    afterEach(() => store.close())

    it('creates the owner once, with its first session', async () => {
      expect(await store.owner()).toBeUndefined()
      expect(await store.createOwner(owner, session('t1'))).toBe(true)
      expect(await store.createOwner(other, session('t2'))).toBe(false)
      expect(await store.owner()).toEqual(owner)
      expect(await store.hasSession('t1', 1_000)).toBe(true)
      expect(await store.hasSession('t2', 1_000)).toBe(false)
    })

    it('keeps a session until it expires, is replaced or ends', async () => {
      await store.createOwner(owner, session('t1', 1_000, 5_000))
      expect(await store.hasSession('t1', 4_999)).toBe(true)
      expect(await store.hasSession('t1', 5_000)).toBe(false)
      expect(await store.startSession('h1', session('t2'))).toBe(true)
      expect(await store.startSession('h1', session('t3', 1_000, 61_000, 't2'))).toBe(true)
      expect(await store.hasSession('t2', 1_000)).toBe(false)
      expect(await store.hasSession('t3', 1_000)).toBe(true)
      await store.endSession('t3')
      expect(await store.hasSession('t3', 1_000)).toBe(false)
    })

    it('starts a session only with the current password, and a reset ends every session', async () => {
      await store.createOwner(owner, session('t1'))
      expect(await store.startSession('h1', session('t2'))).toBe(true)
      await store.resetPassword('s2', 'h2')
      expect(await store.owner()).toEqual({ ...owner, salt: 's2', password_hash: 'h2' })
      expect(await store.hasSession('t1', 1_000)).toBe(false)
      expect(await store.hasSession('t2', 1_000)).toBe(false)
      expect(await store.startSession('h1', session('t3'))).toBe(false)
      expect(await store.hasSession('t3', 1_000)).toBe(false)
      expect(await store.startSession('h2', session('t4'))).toBe(true)
    })

    it('keeps one installation id and stores the activation key', async () => {
      const first = await store.installation()
      expect(first).toEqual({ id: expect.any(String), activationKey: null })
      expect(first.id).not.toBe('')
      await store.activateInstallation('key-1')
      expect(await store.installation()).toEqual({ id: first.id, activationKey: 'key-1' })
    })

    it('counts failures in the window that started at the first one', async () => {
      const window = 60_000
      const at = 1_700_000_000_000 // a real clock: the first failure always starts a window
      expect(await store.failures(at, window)).toBe(0)
      await store.addFailure(at, window)
      await store.addFailure(at + 30_000, window)
      expect(await store.failures(at + 59_999, window)).toBe(2)
      expect(await store.failures(at + 60_000, window)).toBe(0)
      await store.addFailure(at + 60_000, window)
      expect(await store.failures(at + 60_000, window)).toBe(1)
      await store.clearFailures()
      expect(await store.failures(at + 60_000, window)).toBe(0)
    })

    it('lists keys newest first and finds the project of a live key', async () => {
      expect(await store.addKey(key('a', 1_000), 1_000, 20)).toBe(true)
      expect(await store.addKey(key('b', 2_000, 3_000), 2_000, 20)).toBe(true)
      expect((await store.listKeys()).map((k) => k.id)).toEqual(['b', 'a'])
      expect((await store.listKeys())[0]).toEqual({ id: 'b', label: 'key b', project: 'shop', createdAt: 2_000, expiresAt: 3_000 })
      expect(await store.keyProject('hash-a', 2_000)).toBe('shop')
      expect(await store.keyProject('hash-b', 3_000)).toBeUndefined()
      expect(await store.keyProject('hash-x', 2_000)).toBeUndefined()
      expect(await store.deleteKey('a')).toBe(true)
      expect(await store.deleteKey('a')).toBe(false)
      expect(await store.keyProject('hash-a', 2_000)).toBeUndefined()
    })

    it('refuses a key at the limit until an expired key frees its slot', async () => {
      await store.addKey(key('a', 1_000, 2_000), 1_000, 2)
      await store.addKey(key('b', 1_000), 1_000, 2)
      expect(await store.addKey(key('c', 1_500), 1_500, 2)).toBe(false)
      expect(await store.addKey(key('c', 2_000), 2_000, 2)).toBe(true)
      expect((await store.listKeys()).map((k) => k.id).sort()).toEqual(['b', 'c'])
    })

    it('keeps the owner, the failure count and the key limit atomic under concurrency', async () => {
      const created = await Promise.all([store.createOwner(owner, session('t1')), store.createOwner(other, session('t2'))])
      expect(created.filter(Boolean)).toHaveLength(1)
      const at = 1_700_000_000_000
      await Promise.all(Array.from({ length: 10 }, () => store.addFailure(at, 60_000)))
      expect(await store.failures(at, 60_000)).toBe(10)
      const added = await Promise.all(Array.from({ length: 7 }, (_, i) => store.addKey(key(`k${i}`, 1_000), 1_000, 2)))
      expect(added.filter(Boolean)).toHaveLength(2)
      expect(await store.listKeys()).toHaveLength(2)
    })
  })
}
