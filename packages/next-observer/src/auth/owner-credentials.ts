import { createHash, scrypt } from 'node:crypto'
import { OWNER_PASSWORD_MAX_BYTES, OWNER_PASSWORD_MIN_LENGTH, ownerPasswordRequirements } from './password-policy.js'
import { normalizedOwnerEmail, OwnerAuthError, SESSION_SECONDS } from './protocol.js'

export const SESSION_MS = SESSION_SECONDS * 1000
export const TOKEN = /^[A-Za-z0-9_-]{43}$/
export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex')

export function passwordHash(password: string, salt: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, Buffer.from(salt, 'hex'), 32, { N: 32_768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 },
      (error, key) => error ? reject(error) : resolve(key))
  })
}

export function validEmail(value: unknown): string {
  const email = normalizedOwnerEmail(value)
  if (!email) throw new OwnerAuthError(400, 'Enter a valid email address.')
  return email
}

export function validPassword(value: unknown): string {
  if (typeof value !== 'string' || !value.length || Buffer.byteLength(value) > OWNER_PASSWORD_MAX_BYTES) {
    throw new OwnerAuthError(400, 'Enter a password.')
  }
  return value
}

export function validNewPassword(value: unknown): string {
  if (typeof value !== 'string' || ownerPasswordRequirements(value).some((rule) => !rule.met)) {
    throw new OwnerAuthError(400, `Enter at least ${OWNER_PASSWORD_MIN_LENGTH} password characters, including an uppercase letter and a number, and no more than ${OWNER_PASSWORD_MAX_BYTES} bytes.`)
  }
  return value
}
