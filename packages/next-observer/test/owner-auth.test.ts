import { mkdtemp, rm, stat } from 'node:fs/promises'
import { request as httpRequest } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { OwnerAuthStore } from '../src/auth/owner-store.js'
import { ownerCookie, safeReturnTo } from '../src/auth/protocol.js'
import { startCollector, type Collector } from '../src/collector/server.js'
import { SemanticStore } from '../src/collector/semantic.js'

const credentials = { email: 'owner@example.test', password: 'A local test password 7' }
const stores: OwnerAuthStore[] = []
const semanticStores: SemanticStore[] = []
const collectors: Collector[] = []
const directories: string[] = []

function store(path = ':memory:', now?: () => number) {
  const instance = new OwnerAuthStore(path, now)
  stores.push(instance)
  return instance
}

afterEach(async () => {
  for (const collector of collectors.splice(0)) await collector.close()
  for (const semantic of semanticStores.splice(0)) semantic.close()
  for (const instance of stores.splice(0)) instance.close()
  for (const directory of directories.splice(0)) await rm(directory, { recursive: true, force: true })
})

describe('Observer instance owner', () => {
  it('uses the setup code once, saves the account and expires sessions after a restart', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'observe-owners-'))
    directories.push(directory)
    const file = join(directory, 'auth.sqlite')
    let now = Date.now()
    const first = store(file, () => now)
    expect(await first.status()).toEqual({ setupRequired: true })
    await expect(first.setup('wrong', credentials.email, credentials.password)).rejects.toMatchObject({ status: 401 })
    const code = first.setupCode
    await expect(first.setup(code, credentials.email, 'all lower case password')).rejects.toMatchObject({ status: 400 })
    expect(await first.status()).toEqual({ setupRequired: true })
    const parallel = await Promise.allSettled([
      first.setup(code, credentials.email, credentials.password),
      first.setup(code, 'another@example.test', credentials.password),
    ])
    expect(parallel[0].status).toBe('fulfilled')
    expect(parallel[1].status).toBe('rejected')
    if (parallel[0].status !== 'fulfilled') throw parallel[0].reason
    const old = parallel[0].value
    expect((await stat(file)).mode & 0o777).toBe(0o600)
    expect(first.setupCode).toBeUndefined()
    const reopened = store(file, () => now)
    expect(reopened.setupCode).toBeUndefined()
    expect(await reopened.status(old)).toMatchObject({ email: credentials.email })
    await expect(reopened.setup(code, credentials.email, credentials.password)).rejects.toMatchObject({ status: 409 })
    await expect(reopened.signIn(credentials.email, 'wrong password')).rejects.toMatchObject({ status: 401 })
    const session = await reopened.signIn(credentials.email.toUpperCase(), credentials.password, old)
    expect(await reopened.status(old)).toEqual({ setupRequired: false })
    expect((await reopened.status(session)).email).toBe(credentials.email)
    now += 7 * 24 * 60 * 60 * 1000
    expect(await reopened.status(session)).toEqual({ setupRequired: false })
    const another = await reopened.signIn(credentials.email, credentials.password)
    const replacement = 'A different local test password 48'
    await first.resetPassword(replacement)
    expect(await reopened.status(another)).toEqual({ setupRequired: false })
    await expect(reopened.signIn(credentials.email, credentials.password)).rejects.toMatchObject({ status: 401 })
    const fresh = await reopened.signIn(credentials.email, replacement)
    expect((await reopened.status(fresh)).email).toBe(credentials.email)
  })

  it('answers 429 after 12 failed sign-ins within a minute until it is over; a success clears the count', async () => {
    let now = Date.parse('2026-12-27T10:00:00Z')
    const owner = store(':memory:', () => now)
    await owner.setup(owner.setupCode, credentials.email, credentials.password)
    const fail = async (times: number) => {
      for (let i = 0; i < times; i++) await expect(owner.signIn(credentials.email, 'wrong password')).rejects.toMatchObject({ status: 401 })
    }
    await fail(11)
    await owner.signIn(credentials.email, credentials.password)
    await fail(11)
    await owner.signIn(credentials.email, credentials.password)
    await fail(12)
    await expect(owner.signIn(credentials.email, credentials.password)).rejects.toMatchObject({ status: 429 })
    now += 60_000
    expect((await owner.status(await owner.signIn(credentials.email, credentials.password))).email).toBe(credentials.email)
  })

  it('restricts browser writes to the configured origin while leaving ingest and authorized task workers available', async () => {
    const ownerAuth = store()
    const semantic = new SemanticStore(':memory:')
    semanticStores.push(semantic)
    const taskWorkflow = { app: 'demo', workerKey: 'local-worker-key-used-in-test' }
    const collector = await startCollector({ port: 0, ownerAuth, uiPassword: 'legacy', apiKey: 'ingest', semantic, taskWorkflow, uiDir: false })
    collectors.push(collector)
    const origin = collector.url
    const request = (path: string, method = 'GET', body?: unknown, cookie?: string, site = origin) => fetch(origin + path, {
      method, redirect: 'manual', headers: {
        ...(body !== undefined ? { 'content-type': 'application/json', origin: site } : {}),
        ...(cookie ? { cookie } : {}),
      }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    })
    expect((await request('/goals?app=demo')).headers.get('location')).toBe('/setup?returnTo=%2Fgoals%3Fapp%3Ddemo')
    expect((await request('/api/boards')).status).toBe(401)
    const basic = 'Basic ' + Buffer.from('observer:legacy').toString('base64')
    expect((await fetch(origin + '/api/boards', { headers: { authorization: basic } })).status).toBe(401)
    expect((await request('/health')).status).toBe(200)
    expect((await request('/v1/traces', 'POST', {})).status).toBe(401)
    expect((await fetch(origin + '/v1/traces', { method: 'POST',
      headers: { 'x-api-key': 'ingest', 'content-type': 'application/json' }, body: '{}' })).status).toBe(200)
    expect((await fetch(origin + '/api/semantic/worker/claim', { method: 'POST',
      headers: { 'x-observe-worker-key': taskWorkflow.workerKey, 'content-type': 'application/json' },
      body: JSON.stringify({ app: taskWorkflow.app }) })).status).toBe(200)

    const setup = { ...credentials, code: ownerAuth.setupCode, returnTo: '/goals?app=demo' }
    expect((await request('/api/auth/setup', 'POST', setup, undefined, 'https://elsewhere.test')).status).toBe(403)
    const signedIn = await request('/api/auth/setup', 'POST', setup)
    expect(signedIn.status).toBe(200)
    expect(await signedIn.json()).toEqual({ destination: '/goals?app=demo' })
    expect(signedIn.headers.get('cache-control')).toBe('no-store')
    const setCookie = signedIn.headers.get('set-cookie')!
    expect(setCookie).toMatch(/observer_session=.+; Path=\/; HttpOnly; SameSite=Lax;/)
    const cookie = setCookie.split(';')[0]
    expect((await request('/api/boards', 'GET', undefined, cookie)).status).toBe(200)
    expect((await request('/api/boards', 'POST', { title: 'Forbidden' }, cookie, 'https://elsewhere.test')).status).toBe(403)
    expect((await request('/api/boards', 'POST', { title: 'Owner board' }, cookie)).status).toBe(201)
    expect((await request('/api/auth/setup', 'POST', setup)).status).toBe(409)
    expect((await request('/api/auth/logout', 'POST', {}, cookie)).status).toBe(200)
    expect((await request('/api/boards', 'GET', undefined, cookie)).status).toBe(401)
    expect((await request('/goals?app=demo')).headers.get('location')).toBe('/login?returnTo=%2Fgoals%3Fapp%3Ddemo')
  })

  it('allows the first public setup through the local HTTPS proxy without a timeout and only until the owner exists', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'observe-setup-window-'))
    directories.push(directory)
    const file = join(directory, 'auth.sqlite')
    let now = Date.now()
    const auth = store(file, () => now)
    const site = 'https://observer.example.test'
    const collector = await startCollector({ port: 0, ownerAuth: auth, apiKey: 'ingest', publicUrl: site, standaloneOwnerSetup: true })
    collectors.push(collector)
    const proxyHeaders = { host: 'observer.example.test', 'x-forwarded-proto': 'https' }
    const proxyRequest = (path: string, body?: object, headers?: Record<string, string>) =>
      new Promise<{ status: number; cookie: string; body: string }>((resolve, reject) => {
        const input = body && JSON.stringify(body)
        const req = httpRequest(collector.url + path, { method: input ? 'POST' : 'GET', headers: {
          ...(input ? { origin: site, 'content-type': 'application/json', 'content-length': Buffer.byteLength(input) } : {}),
          ...headers,
        } }, async (res) => {
          try {
            const chunks = []
            for await (const chunk of res) chunks.push(chunk as Buffer)
            resolve({ status: res.statusCode ?? 0, cookie: res.headers['set-cookie']?.[0] ?? '', body: Buffer.concat(chunks).toString() })
          } catch (error) { reject(error) }
        })
        req.on('error', reject).end(input)
      })
    expect(JSON.parse((await proxyRequest('/api/auth/status')).body)).not.toHaveProperty('setupWithoutCode')
    expect(JSON.parse((await proxyRequest('/api/auth/status', undefined, proxyHeaders)).body)).toMatchObject({ setupWithoutCode: true })
    expect((await proxyRequest('/api/auth/setup', credentials)).status).toBe(401)
    now += 60 * 60_000
    expect(JSON.parse((await proxyRequest('/api/auth/status', undefined, proxyHeaders)).body)).toMatchObject({ setupWithoutCode: true })
    const accepted = await proxyRequest('/api/auth/setup', credentials, proxyHeaders)
    expect(accepted.status).toBe(200)
    expect(accepted.cookie).toContain('Secure')
    expect((await proxyRequest('/api/auth/setup', credentials, proxyHeaders)).status).toBe(409)

    const reopened = store(file, () => now)
    expect(await reopened.status()).toEqual({ setupRequired: false })
    expect(reopened.setupCode).toBeUndefined()
  })

  it('requires HTTPS and an ingest key for public owner sessions and keeps redirects local', async () => {
    const ownerAuth = store()
    await expect(startCollector({ host: '0.0.0.0', ownerAuth })).rejects.toThrow('HTTPS OBSERVE_PUBLIC_URL')
    await expect(startCollector({ host: '127.0.0.1', publicUrl: 'https://observer.example.test', ownerAuth })).rejects.toThrow('ingest API key')
    expect(safeReturnTo('/.//other.test')).toBe('/')
    expect(safeReturnTo('//other.test')).toBe('/')
    expect(safeReturnTo('/\\other.test')).toBe('/')
    expect(safeReturnTo('/traces?service=shop')).toBe('/traces?service=shop')
    expect(ownerCookie('token', true)).toMatch(/^__Host-observer_session=token;.+; Secure$/)
  })
})
