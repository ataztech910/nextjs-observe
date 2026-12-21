import { closeSync, openSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { DatabaseSync } from 'node:sqlite'
import { normalizedOwnerEmail } from '../auth/protocol.js'
import { activationSigner } from './activation.js'
import { installationId, RegistrationError, registrationOrigin } from './protocol.js'

export interface RegistrationIssuerOptions {
  database: string
  issuer: string
  privateKey: string
  host?: string
  port?: number
  mail: (email: string, key: string) => Promise<void>
  now?: () => number
}

const RETRY_MS = 60_000
const BODY_LIMIT = 4096

async function requestDetails(req: IncomingMessage): Promise<{ id: string; email: string }> {
  if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] ?? '')) {
    throw new RegistrationError(415, 'Expected application/json.')
  }
  let size = 0
  const chunks: Buffer[] = []
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length
    if (size <= BODY_LIMIT) chunks.push(chunk)
  }
  if (size > BODY_LIMIT) throw new RegistrationError(413, 'Registration request is too large.')
  let body: { installationId?: unknown; email?: unknown } | null
  try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')) } catch {
    throw new RegistrationError(400, 'Invalid registration request.')
  }
  const id = installationId(body?.installationId)
  const email = normalizedOwnerEmail(body?.email)
  if (!email) throw new RegistrationError(400, 'Enter a valid email address.')
  return { id, email }
}

export async function startRegistrationIssuer(options: RegistrationIssuerOptions): Promise<{ url: string; close(): Promise<void> }> {
  const sign = await activationSigner(options.privateKey, registrationOrigin(options.issuer))
  const now = options.now ?? Date.now
  if (options.database !== ':memory:') {
    try { closeSync(openSync(options.database, 'wx', 0o600)) } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    }
  }
  const db = new DatabaseSync(options.database)
  let currentWindow = -1
  let requests = 0
  const peers = new Map<string, number>()

  function send(res: ServerResponse, status: number, body: object): void {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store',
      ...(status === 429 ? { 'Retry-After': '60' } : {}),
    }).end(JSON.stringify(body))
  }

  function allow(ip: string): void {
    const window = Math.floor(now() / RETRY_MS)
    if (window !== currentWindow) {
      currentWindow = window
      requests = 0
      peers.clear()
    }
    const count = peers.get(ip) ?? 0
    if (requests >= 120 || count >= 30) throw new RegistrationError(429, 'Try again in one minute.')
    requests++
    peers.set(ip, count + 1)
  }

  function reserve(id: string, email: string): { issued: number; requested: number } {
    db.exec('BEGIN IMMEDIATE')
    try {
      const current = db.prepare('SELECT email, issued_at, requested_at FROM registrations WHERE installation_id = ?')
        .get(id) as { email: string; issued_at: number; requested_at: number | null } | undefined
      if (current && current.email !== email) throw new RegistrationError(409, 'This installation already has a registered email.')
      const requested = now()
      const recent = db.prepare('SELECT 1 FROM registrations WHERE email = ? AND requested_at > ? LIMIT 1')
        .get(email, requested - RETRY_MS)
      if (recent) throw new RegistrationError(429, 'Try again in one minute.')
      db.prepare(`INSERT INTO registrations (installation_id, email, issued_at, requested_at)
        VALUES (?, ?, ?, ?) ON CONFLICT(installation_id) DO UPDATE SET requested_at = excluded.requested_at`)
        .run(id, email, requested, requested)
      db.exec('COMMIT')
      return { issued: current?.issued_at ?? requested, requested }
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }

  async function route(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (req.method === 'GET' && req.url === '/health') return send(res, 200, { status: 'ok' })
    if (req.method !== 'POST' || req.url !== '/v1/registrations') throw new RegistrationError(404, 'Not found.')
    allow(req.socket.remoteAddress ?? '')
    const { id, email } = await requestDetails(req)
    const { issued, requested } = reserve(id, email)
    try {
      const key = await sign(id, email, issued)
      await options.mail(email, key)
    } catch {
      // Preserve the installation's identity while allowing delivery to be retried.
      db.prepare('UPDATE registrations SET requested_at = NULL WHERE installation_id = ? AND requested_at = ?').run(id, requested)
      throw new RegistrationError(502, 'The activation email could not be sent.')
    }
    send(res, 202, { sent: true })
  }

  try {
    db.exec(`PRAGMA journal_mode = WAL;
      PRAGMA busy_timeout = 2000;
      CREATE TABLE IF NOT EXISTS registrations (
        installation_id TEXT PRIMARY KEY, email TEXT NOT NULL, issued_at INTEGER NOT NULL, requested_at INTEGER
      );
      CREATE INDEX IF NOT EXISTS registration_email_requests ON registrations(email, requested_at);`)
    const server = createServer({ requestTimeout: 15_000, headersTimeout: 10_000 }, (req, res) => {
      route(req, res).catch((error: unknown) => {
        if (error instanceof RegistrationError) send(res, error.status, { error: error.message })
        else send(res, 500, { error: 'Could not process the registration.' })
      })
    })
    const host = options.host ?? '127.0.0.1'
    await new Promise<void>((ready, reject) => {
      server.once('error', reject)
      server.listen(options.port ?? 4320, host, ready)
    })
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('Registration listener has no TCP address.')
    return {
      url: `http://${address.family === 'IPv6' ? `[${address.address}]` : address.address}:${address.port}`,
      close: () => new Promise((resolve, reject) => server.close((error) => {
        db.close()
        if (error) reject(error)
        else resolve()
      })),
    }
  } catch (error) {
    db.close()
    throw error
  }
}
