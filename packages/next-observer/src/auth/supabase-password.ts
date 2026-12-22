import { z } from 'zod'
import { OwnerAuthError, loopbackHost, normalizedOwnerEmail } from './protocol.js'
import { validEmail, validPassword } from './owner-credentials.js'

const passwordResponse = z.object({
  expires_in: z.number().int().positive(),
  user: z.object({
    id: z.uuid(),
    email: z.string(),
    email_confirmed_at: z.string().datetime({ offset: true }).nullish(),
    factors: z.array(z.object({ status: z.string() })).optional(),
  }),
})

export class SupabasePassword {
  private readonly endpoint: URL

  constructor(url: string, private readonly key: string, private readonly transport = fetch) {
    const origin = new URL(url)
    if ((!loopbackHost(origin.host) && origin.protocol !== 'https:') || !['http:', 'https:'].includes(origin.protocol)
      || origin.username || origin.password || origin.pathname !== '/' || origin.search || origin.hash || !key.trim()) {
      throw new Error('Supabase Auth requires a project origin and a publishable API key.')
    }
    this.endpoint = new URL('/auth/v1/token?grant_type=password', origin)
  }

  async signIn(emailInput: unknown, passwordInput: unknown): Promise<{ id: string; email: string; expiresIn: number }> {
    const email = validEmail(emailInput)
    const password = validPassword(passwordInput)
    const response = await this.transport(this.endpoint, {
      method: 'POST',
      headers: { apikey: this.key, 'content-type': 'application/json' },
      body: JSON.stringify({ email, password }),
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
    }).catch(() => { throw new OwnerAuthError(503, 'Supabase Auth is temporarily unavailable.') })
    if (response.status === 429) throw new OwnerAuthError(429, 'Too many sign-in attempts. Try again shortly.')
    if (response.status >= 500) throw new OwnerAuthError(503, 'Supabase Auth is temporarily unavailable.')
    if (!response.ok) throw new OwnerAuthError(401, 'Email or password is incorrect.')
    const result = passwordResponse.safeParse(await response.json().catch(() => null))
    if (!result.success) throw new OwnerAuthError(503, 'Supabase Auth returned an invalid sign-in response.')
    const { user, expires_in } = result.data
    if (!user.email_confirmed_at || normalizedOwnerEmail(user.email) !== email) {
      throw new OwnerAuthError(401, 'Confirm the email address in Supabase before signing in.')
    }
    if (user.factors?.some(factor => factor.status === 'verified')) {
      throw new OwnerAuthError(403, 'This Supabase owner requires a second factor. Complete sign-in through a supported Supabase MFA flow.')
    }
    return { id: user.id, email, expiresIn: expires_in }
  }
}
