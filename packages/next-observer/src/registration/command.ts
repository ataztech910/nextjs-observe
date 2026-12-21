import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import nodemailer from 'nodemailer'
import { startRegistrationIssuer } from './issuer.js'

export async function runRegistrationIssuer(env: NodeJS.ProcessEnv, cwd: string, log: (line: string) => void, shutdown: Promise<string>): Promise<number> {
  const { OBSERVE_REGISTRATION_URL: issuer, OBSERVE_REGISTRATION_DB: db, OBSERVE_REGISTRATION_PRIVATE_KEY_FILE: keyFile,
    OBSERVE_REGISTRATION_SMTP_URL: smtp, OBSERVE_REGISTRATION_FROM: from } = env
  if (!issuer || !db || !keyFile || !smtp || !from) {
    throw new Error('Set OBSERVE_REGISTRATION_URL, OBSERVE_REGISTRATION_DB, OBSERVE_REGISTRATION_PRIVATE_KEY_FILE, OBSERVE_REGISTRATION_SMTP_URL and OBSERVE_REGISTRATION_FROM.')
  }
  const port = Number(env.OBSERVE_REGISTRATION_PORT ?? '4320')
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid OBSERVE_REGISTRATION_PORT.')
  let endpoint: URL
  try { endpoint = new URL(smtp) } catch { throw new Error('OBSERVE_REGISTRATION_SMTP_URL must be an SMTP(S) URL.') }
  if (!['smtp:', 'smtps:'].includes(endpoint.protocol) || endpoint.search || endpoint.hash) {
    throw new Error('OBSERVE_REGISTRATION_SMTP_URL must be an SMTP(S) URL.')
  }
  const local = ['127.0.0.1', 'localhost', '[::1]'].includes(endpoint.hostname)
  const transport = nodemailer.createTransport({
    host: endpoint.hostname.replace(/^\[|\]$/g, ''),
    port: endpoint.port ? Number(endpoint.port) : endpoint.protocol === 'smtps:' ? 465 : 587,
    secure: endpoint.protocol === 'smtps:', requireTLS: !local && endpoint.protocol === 'smtp:',
    ...(endpoint.username ? { auth: { user: decodeURIComponent(endpoint.username), pass: decodeURIComponent(endpoint.password) } } : {}),
    connectionTimeout: 7000, greetingTimeout: 7000, socketTimeout: 8000,
  })
  const instance = await startRegistrationIssuer({
    issuer, database: resolve(cwd, db), privateKey: await readFile(resolve(cwd, keyFile), 'utf8'),
    host: env.OBSERVE_REGISTRATION_HOST, port,
    mail: async (email, key) => {
      await transport.sendMail({
        from, to: { address: email, name: '' }, subject: 'Your free Next Observer activation key',
        text: `Your free activation key\n\n${key}\n\nOpen Observer, paste this key into Activation, then select Activate.\n`,
      })
    },
  })
  try {
    log(`Observer registration service listening on ${instance.url}`)
    await shutdown
    return 0
  } finally {
    await instance.close()
    transport.close()
  }
}
