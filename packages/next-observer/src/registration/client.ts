import type { OwnerBackend } from '../auth/owner-backend.js'
import { activationVerifier } from './activation.js'
import { MAX_ACTIVATION_KEY, RegistrationError, registrationOrigin } from './protocol.js'

type Verify = Awaited<ReturnType<typeof activationVerifier>>

export class InstallationRegistration {
  private activated = false
  private readonly origin: string
  readonly id: string

  private constructor(private readonly auth: OwnerBackend, private readonly verify: Verify, origin: string, installationId: string) {
    this.origin = origin
    this.id = installationId
  }

  static async connect(auth: OwnerBackend, url: string, publicKey: string): Promise<InstallationRegistration> {
    const origin = registrationOrigin(url)
    const verify = await activationVerifier(publicKey, origin)
    const [{ id, activationKey }, email] = await Promise.all([auth.installation(), auth.ownerEmail])
    const registration = new InstallationRegistration(auth, verify, origin, id)
    if (activationKey && email) {
      try {
        await verify(activationKey, registration.id, email)
        registration.activated = true
      } catch (error) {
        if (!(error instanceof RegistrationError)) throw error
      }
    }
    return registration
  }

  get required(): boolean { return !this.activated }

  private async request(body: object): Promise<void> {
    let response: Response
    try {
      response = await fetch(`${this.origin}/v1/registrations`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(10_000),
      })
    } catch {
      throw new RegistrationError(502, 'The registration service is unavailable. Try again shortly.')
    }
    if (response.status === 429) throw new RegistrationError(429, 'A recent registration request is still active. Wait a minute before trying again.')
    if (response.status === 400 || response.status === 409) throw new RegistrationError(400, 'The registration details could not be accepted.')
    if (!response.ok) throw new RegistrationError(502, 'The registration service could not complete the request. Try again shortly.')
    try {
      const result: { sent?: unknown } | null = await response.json()
      if (response.status === 202 && result?.sent === true) return
    } catch {
      // The response must confirm that the email was accepted for delivery.
    }
    throw new RegistrationError(502, 'The registration service returned an invalid response.')
  }

  async sendKey(email: string): Promise<void> {
    if (!this.required) return
    await this.request({ installationId: this.id, email })
  }

  async apply(value: unknown, email: string): Promise<void> {
    if (!this.required) return
    if (typeof value !== 'string' || value.length > MAX_ACTIVATION_KEY || !value.trim()) {
      throw new RegistrationError(400, 'Enter the activation key from your email.')
    }
    const key = value.trim()
    await this.verify(key, this.id, email)
    await this.auth.activateInstallation(key)
    this.activated = true
  }
}
