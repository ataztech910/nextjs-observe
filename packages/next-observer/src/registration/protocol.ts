import { loopbackHost } from '../auth/protocol.js'

export const INSTALLATION_ID = /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/
export const MAX_ACTIVATION_KEY = 2048

export class RegistrationError extends Error {
  constructor(readonly status: number, message: string) { super(message) }
}

export function registrationOrigin(value: string): string {
  let url: URL
  try { url = new URL(value) } catch { throw new Error('OBSERVE_REGISTRATION_URL must be an HTTPS origin or a loopback HTTP origin.') }
  if ((url.protocol !== 'https:' && !(url.protocol === 'http:' && loopbackHost(url.host)))
    || url.pathname !== '/' || url.search || url.hash || url.username || url.password) {
    throw new Error('OBSERVE_REGISTRATION_URL must be an HTTPS origin or a loopback HTTP origin.')
  }
  return url.origin
}

export function installationId(value: unknown): string {
  if (typeof value !== 'string' || !INSTALLATION_ID.test(value)) throw new RegistrationError(400, 'Invalid Observer installation ID.')
  return value
}
