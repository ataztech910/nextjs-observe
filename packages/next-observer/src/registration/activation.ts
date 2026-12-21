import { importPKCS8, importSPKI, jwtVerify, SignJWT } from 'jose'
import { RegistrationError } from './protocol.js'

const AUDIENCE = 'next-observer-registration'
const ALG = 'EdDSA'
const TYPE = 'observer-activation+jwt'

export async function activationSigner(privateKeyPem: string, issuer: string) {
  const key = await importPKCS8(privateKeyPem, ALG)
  return (installation: string, email: string, confirmedAt: number) => new SignJWT({ edition: 'free', email })
    .setProtectedHeader({ alg: ALG, typ: TYPE })
    .setIssuer(issuer)
    .setAudience(AUDIENCE)
    .setSubject(installation)
    .setIssuedAt(Math.floor(confirmedAt / 1000))
    .sign(key)
}

export async function activationVerifier(publicKeyPem: string, issuer: string) {
  const key = await importSPKI(publicKeyPem, ALG)
  return async (token: string, installation: string, email: string): Promise<void> => {
    try {
      const { payload } = await jwtVerify(token, key, {
        issuer, audience: AUDIENCE, subject: installation, algorithms: [ALG], typ: TYPE, requiredClaims: ['iat'],
      })
      if (payload.edition !== 'free' || payload.email !== email) throw new Error('Registration claims do not match')
    } catch {
      throw new RegistrationError(400, 'This activation key does not match the installation and owner.')
    }
  }
}
