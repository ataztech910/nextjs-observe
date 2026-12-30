import { generateKeyPairSync } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { OwnerAuthStore } from '../src/auth/owner-store.js'
import { startCollector, type Collector } from '../src/collector/server.js'
import { activationSigner } from '../src/registration/activation.js'
import { InstallationRegistration } from '../src/registration/client.js'
import { startRegistrationIssuer } from '../src/registration/issuer.js'

async function localOrigin(): Promise<{ origin: string; port: number }> {
  const socket = createServer()
  await new Promise<void>((ready, reject) => socket.once('error', reject).listen(0, '127.0.0.1', ready))
  const address = socket.address()
  if (!address || typeof address === 'string') throw new Error('test server has no port')
  await new Promise<void>((resolve) => socket.close(() => resolve()))
  return { origin: `http://127.0.0.1:${address.port}`, port: address.port }
}

it('emails the activation key to the owner, binds it to the installation and works offline after restart', async () => {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519', {
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  })
  const { origin, port } = await localOrigin()
  const directory = await mkdtemp(join(tmpdir(), 'observe-registration-'))
  const database = join(directory, 'owner.sqlite')
  const mail: { email: string; key: string }[] = []
  let clock = Date.now()
  let issuer: Awaited<ReturnType<typeof startRegistrationIssuer>> | undefined
  let collector: Collector | undefined
  let owner: OwnerAuthStore | undefined
  let another: OwnerAuthStore | undefined

  try {
    issuer = await startRegistrationIssuer({
      database: ':memory:', issuer: origin, privateKey, port,
      mail: async (email, key) => { mail.push({ email, key }) }, now: () => clock,
    })
    owner = new OwnerAuthStore(database)
    const email = 'owner@büro.example'
    const session = await owner.setup(owner.setupCode, email, 'A long fixture password 7')
    const cookie = 'observer_session=' + session
    const registration = await InstallationRegistration.connect(owner, origin, publicKey)
    collector = await startCollector({ port: 0, ownerAuth: owner, registration, apiKey: 'ingest' })
    const api = (path: string, method = 'GET', body?: unknown, authenticated = true, base = collector!.url) =>
      fetch(collector!.url + path, { method, redirect: 'manual', headers: {
        ...(authenticated ? { cookie } : {}),
        ...(body !== undefined ? { 'content-type': 'application/json', origin: base } : {}),
      }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) })

    expect((await api('/checks')).headers.get('location')).toBe('/activation?returnTo=%2Fchecks')
    expect((await api('/api/checks')).status).toBe(403)
    expect(await (await api('/api/auth/status')).json()).toMatchObject({ email, registrationRequired: true })
    expect((await api('/api/registration/request', 'POST', {}, false)).status).toBe(401)
    expect((await api('/api/registration/request', 'POST', {}, true, 'https://other.example.test')).status).toBe(403)
    const sent = await api('/api/registration/request', 'POST', { email: 'wrong@example.test' })
    expect(sent.status).toBe(202)
    expect(await sent.json()).toEqual({ sent: true })
    expect(mail).toHaveLength(1)
    expect(mail[0].email).toBe(email)
    expect(mail[0].key.split('.')).toHaveLength(3)
    const conflict = await fetch(origin + '/v1/registrations', { method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ installationId: registration.id, email: 'other@example.test' }) })
    expect(conflict.status).toBe(409)
    expect((await api('/api/registration/request', 'POST', {})).status).toBe(429)
    clock += 61_000
    expect((await api('/api/registration/request', 'POST', {})).status).toBe(202)
    expect(mail[1].key).toBe(mail[0].key)

    another = new OwnerAuthStore(':memory:')
    const cloned = await InstallationRegistration.connect(another, origin, publicKey)
    await expect(cloned.apply(mail[0].key, email)).rejects.toThrow('does not match')
    expect(cloned.id).not.toBe(registration.id)

    const received = await fetch(collector.url + '/v1/traces', { method: 'POST',
      headers: { 'x-api-key': 'ingest', 'content-type': 'application/json' }, body: '{}' })
    expect(received.status).toBe(200)
    await issuer.close()
    issuer = undefined
    expect((await api('/api/registration/activate', 'POST', { key: 'invalid' })).status).toBe(400)
    const activated = await api('/api/registration/activate', 'POST', { key: mail[0].key, returnTo: '/checks' })
    expect(await activated.json()).toEqual({ destination: '/checks' })
    expect((await api('/api/checks')).status).toBe(200)

    await collector.close()
    collector = undefined
    owner.close()
    owner = new OwnerAuthStore(database)
    const reopened = await InstallationRegistration.connect(owner, origin, publicKey)
    expect(await reopened.required()).toBe(false)
    expect(reopened.id).toBe(registration.id)
    const changedIssuer = await InstallationRegistration.connect(owner, 'https://registration.example.test', publicKey)
    expect(await changedIssuer.required()).toBe(true)
    const changedKey = generateKeyPairSync('ed25519', { publicKeyEncoding: { type: 'spki', format: 'pem' } }).publicKey
    const rotated = await InstallationRegistration.connect(owner, origin, changedKey)
    expect(await rotated.required()).toBe(true)
    collector = await startCollector({ port: 0, ownerAuth: owner, registration: reopened })
    expect((await api('/api/checks')).status).toBe(200)
    expect((await api('/activation')).headers.get('location')).toBe('/')
  } finally {
    await collector?.close()
    await issuer?.close()
    owner?.close()
    another?.close()
    await rm(directory, { recursive: true, force: true })
  }
})

it('counts a key applied on one observer for every observer on the same owner database', async () => {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519', {
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  })
  const issuer = 'http://127.0.0.1:9'
  const directory = await mkdtemp(join(tmpdir(), 'observe-registration-'))
  const a = new OwnerAuthStore(join(directory, 'owner.sqlite'))
  const b = new OwnerAuthStore(join(directory, 'owner.sqlite'))
  try {
    await a.setup(a.setupCode, 'owner@example.test', 'A long fixture password 8')
    const first = await InstallationRegistration.connect(a, issuer, publicKey)
    const second = await InstallationRegistration.connect(b, issuer, publicKey)
    expect([await first.required(), await second.required()]).toEqual([true, true])
    await first.apply(await (await activationSigner(privateKey, issuer))(first.id, 'owner@example.test', Date.now()), 'owner@example.test')
    expect(await second.required()).toBe(false)
  } finally {
    await a.close()
    await b.close()
    await rm(directory, { recursive: true, force: true })
  }
})
