export const SESSION_SECONDS = 7 * 24 * 60 * 60

export class OwnerAuthError extends Error {
  constructor(readonly status: number, message: string) { super(message) }
}

export function ownerCookieName(secure: boolean): string {
  return secure ? '__Host-observer_session' : 'observer_session'
}

export function ownerCookie(token: string | undefined, secure: boolean): string {
  return `${ownerCookieName(secure)}=${token ?? ''}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${token ? SESSION_SECONDS : 0}${secure ? '; Secure' : ''}`
}

export function ownerToken(cookies: string | undefined, secure: boolean): string | undefined {
  const name = ownerCookieName(secure) + '='
  return cookies?.split(';').map((cookie) => cookie.trim()).find((cookie) => cookie.startsWith(name))?.slice(name.length)
}

export function loopbackHost(host: string | undefined): boolean {
  return /^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d{1,5})?$/.test(host ?? '')
}

export function publicOwnerOrigin(value: string | undefined): string | undefined {
  if (!value) return undefined
  let url: URL
  try { url = new URL(value) } catch { throw new Error('OBSERVE_PUBLIC_URL must be an HTTPS origin or a loopback HTTP origin.') }
  if ((url.protocol !== 'https:' && !(url.protocol === 'http:' && loopbackHost(url.host)))
    || url.pathname !== '/' || url.search || url.hash || url.username || url.password) {
    throw new Error('OBSERVE_PUBLIC_URL must be an HTTPS origin or a loopback HTTP origin.')
  }
  return url.origin
}

export function ownerTransport(host: string, value: string | undefined, apiKey: string | undefined): string | undefined {
  const origin = publicOwnerOrigin(value)
  const https = origin?.startsWith('https://') ?? false
  if ((!['127.0.0.1', '::1'].includes(host) || https) && !(https && apiKey)) {
    throw new Error('A public owner-authenticated Observer requires an HTTPS OBSERVE_PUBLIC_URL and an ingest API key.')
  }
  return origin
}

export function safeReturnTo(raw: unknown): string {
  if (typeof raw !== 'string' || raw.length > 2000 || !raw.startsWith('/') || /^\/[/\\]/.test(raw)
    || /[\\\u0000-\u0020\u007f]/.test(raw)) return '/'
  const url = new URL(raw, 'https://observer.invalid')
  if (url.origin !== 'https://observer.invalid' || url.pathname.startsWith('//') || /^\/(?:login|setup|activation|api|v1)(?:\/|$)/.test(url.pathname)) return '/'
  return url.pathname + url.search + url.hash
}

export function normalizedOwnerEmail(value: unknown): string | undefined {
  const email = typeof value === 'string' ? value.trim().toLowerCase() : ''
  if (email.length <= 254 && /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/.test(email)) return email
}
