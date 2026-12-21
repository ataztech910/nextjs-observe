import { DatabaseSync } from 'node:sqlite'
import { expect, it, vi } from 'vitest'
import { TelegramAlerts } from '../src/alerts/telegram.js'
import { OwnerAuthStore } from '../src/auth/owner-store.js'
import { startCollector } from '../src/collector/server.js'

const botToken = ['123456', 'test-token-for-alerts-only'].join(':')
const settings = { enabled: true, incidents: false, external: true, chatId: '-100123', botToken }
const message = { id: 'demo-1', title: 'Registration goal missed', body: 'Three registrations from fifteen attempts.', traceId: 'aa'.repeat(16) }

it('keeps Telegram secrets private and deduplicates concurrent and replayed external deliveries', async () => {
  const db = new DatabaseSync(':memory:')
  let finish: (response: Response) => void = () => {}
  const transport = vi.fn<typeof fetch>(() => new Promise(resolve => { finish = resolve }))
  const alerts = new TelegramAlerts(db, transport)
  try {
    expect(alerts.save(settings, true)).toEqual({ enabled: true, incidents: false, external: true, chatId: '-100123', externalAvailable: true, hasBotToken: true })
    const pending = alerts.external(message, 'https://observer.example')
    expect(alerts.history()[0].status).toBe('sending')
    expect((await alerts.external(message, 'https://observer.example')).status).toBe('sending')
    expect(transport).toHaveBeenCalledTimes(1)
    const [, options] = transport.mock.calls[0]
    expect(JSON.parse(String(options?.body))).toMatchObject({
      chat_id: '-100123',
      text: expect.stringContaining(`https://observer.example/traces/${message.traceId}`),
    })
    finish(Response.json({ ok: true, result: { message_id: 17 } }))
    expect(await pending).toMatchObject({ status: 'sent', messageId: 17 })
    const restarted = new TelegramAlerts(db, transport)
    expect(await restarted.external(message, 'https://observer.example')).toMatchObject({ status: 'sent', messageId: 17 })
    expect(transport).toHaveBeenCalledTimes(1)
    await restarted.close()
  } finally { await alerts.close(); db.close() }
})

it('records provider errors without retaining secrets or ambiguous deliveries as sent', async () => {
  const db = new DatabaseSync(':memory:')
  const transport = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ ok: false, error_code: 403, description: botToken }, { status: 403 }))
    .mockRejectedValueOnce(new Error(botToken))
  const alerts = new TelegramAlerts(db, transport)
  try {
    alerts.save(settings, true)
    expect(await alerts.test('https://observer.example')).toMatchObject({ status: 'failed' })
    expect(await alerts.test('https://observer.example')).toMatchObject({ status: 'unconfirmed' })
    expect(JSON.stringify(alerts.history())).not.toContain(botToken)
    alerts.save({ ...settings, botToken: undefined, enabled: false }, true)
    expect(await alerts.external(message, 'https://observer.example')).toMatchObject({ status: 'skipped' })
    expect(transport).toHaveBeenCalledTimes(2)
  } finally { await alerts.close(); db.close() }
})

it('allows an ingest key to submit enabled external alerts while management requires an owner', async () => {
  const ownerAuth = new OwnerAuthStore(':memory:')
  const db = new DatabaseSync(':memory:')
  const transport = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ ok: true, result: { message_id: 17 } }))
  const alerts = new TelegramAlerts(db, transport)
  const collector = await startCollector({ port: 0, ownerAuth, alerts, apiKey: 'test-ingest', uiDir: false })
  async function request(path: string, body?: unknown, headers: Record<string, string> = {}) {
    return fetch(collector.url + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'content-type': 'application/json', origin: collector.url, ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  }
  try {
    const ingest = { 'x-api-key': 'test-ingest' }
    expect((await request('/api/alerts', undefined, ingest)).status).toBe(401)
    expect((await request('/api/alerts/events', message)).status).toBe(401)
    expect((await request('/api/alerts/events', message, ingest)).status).toBe(403)
    const owner = await request('/api/auth/setup', { email: 'owner@example.test', password: 'Local test password 48', code: ownerAuth.setupCode })
    expect(owner.status).toBe(200)
    const headers = { cookie: owner.headers.get('set-cookie')!.split(';')[0] }
    expect((await request('/api/alerts/settings', settings, { ...headers, origin: 'https://other.example' })).status).toBe(403)
    const saved = await request('/api/alerts/settings', settings, headers)
    expect(await saved.json()).toMatchObject({ hasBotToken: true })
    const sent = await request('/api/alerts/events', message, ingest)
    expect(await sent.json()).toMatchObject({ source: 'external', status: 'sent' })
    const history = await request('/api/alerts', undefined, headers)
    expect(history.status).toBe(200)
    expect(await history.text()).not.toContain(botToken)
  } finally { await collector.close(); db.close(); ownerAuth.close() }
})
