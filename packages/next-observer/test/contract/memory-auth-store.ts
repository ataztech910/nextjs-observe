import { randomUUID } from 'node:crypto'

import type { Installation, NewSession, OwnerRow } from '../../src/auth/owner-store.js'
import type { McpKeyView } from '../../src/mcp/types.js'
import type { AuthStore, McpKeyRow } from '../../src/storage/auth-store.js'

// The in-memory Concrete Strategy of `AuthStore`. It exists to prove the contract suite and is not offered to users.
// Every method body runs without awaiting, so each call is atomic in one process.

export class MemoryAuthStore implements AuthStore {
  private ownerRow?: OwnerRow
  private readonly sessions = new Map<string, number>()
  private readonly install: Installation = { id: randomUUID(), activationKey: null }
  private failureWindow = 0
  private failureCount = 0
  private keys: McpKeyRow[] = []

  async owner() {
    return this.ownerRow && { ...this.ownerRow }
  }

  async installation() {
    return { ...this.install }
  }

  async activateInstallation(key: string) {
    this.install.activationKey = key
  }

  async hasSession(tokenHash: string, now: number) {
    return (this.sessions.get(tokenHash) ?? 0) > now
  }

  async createOwner(owner: OwnerRow, session: NewSession) {
    if (this.ownerRow) return false
    this.ownerRow = { ...owner }
    this.addSession(session)
    return true
  }

  async startSession(passwordHash: string, session: NewSession) {
    if (this.ownerRow?.password_hash !== passwordHash) return false
    this.addSession(session)
    return true
  }

  async resetPassword(salt: string, passwordHash: string) {
    if (this.ownerRow) this.ownerRow = { ...this.ownerRow, salt, password_hash: passwordHash }
    this.sessions.clear()
  }

  async endSession(tokenHash: string) {
    this.sessions.delete(tokenHash)
  }

  async failures(now: number, windowMs: number) {
    return now - this.failureWindow < windowMs ? this.failureCount : 0
  }

  async addFailure(now: number, windowMs: number) {
    if (now - this.failureWindow >= windowMs) {
      this.failureWindow = now
      this.failureCount = 0
    }
    this.failureCount++
  }

  async clearFailures() {
    this.failureCount = 0
  }

  async listKeys(): Promise<McpKeyView[]> {
    return [...this.keys]
      .reverse()
      .sort((a, b) => b.createdAt - a.createdAt)
      .map(({ id, label, project, createdAt, expiresAt }) => ({ id, label, project, createdAt, expiresAt }))
  }

  async keyProject(tokenHash: string, now: number) {
    return this.keys.find((key) => key.tokenHash === tokenHash && key.expiresAt > now)?.project
  }

  async addKey(key: McpKeyRow, now: number, limit: number) {
    this.keys = this.keys.filter((stored) => stored.expiresAt > now)
    if (this.keys.length >= limit) return false
    this.keys.push({ ...key })
    return true
  }

  async deleteKey(id: string) {
    const before = this.keys.length
    this.keys = this.keys.filter((key) => key.id !== id)
    return this.keys.length < before
  }

  async close() {}

  private addSession({ tokenHash, expiresAt, now, replaceHash }: NewSession) {
    if (replaceHash) this.sessions.delete(replaceHash)
    for (const [hash, expires] of this.sessions) if (expires <= now) this.sessions.delete(hash)
    this.sessions.set(tokenHash, expiresAt)
  }
}
