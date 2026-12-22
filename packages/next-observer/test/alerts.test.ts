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
  const transport = vi.fn<typeof fetch>().mockImplementation(async () => Response.json({ ok: true, result: { message_id: 17 } }))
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

it('routes external events by application and records paused rules as skipped', async () => {
  const db = new DatabaseSync(':memory:')
  const transport = vi.fn<typeof fetch>().mockImplementation(async () => Response.json({ ok: true, result: { message_id: 17 } }))
  const alerts = new TelegramAlerts(db, transport)
  try {
    alerts.save({ enabled: true, chatId: settings.chatId, botToken }, true)
    const [rule] = alerts.changeRules({ action: 'create', rule: {
      name: 'Registration demo', enabled: true, cooldownMinutes: 10, condition: { kind: 'external', app: 'registration-demo' },
    } }, () => {})
    expect(await alerts.external({ ...message, app: 'another-app' }, 'https://observer.example')).toMatchObject({ status: 'skipped' })
    expect(await alerts.external({ ...message, app: 'registration-demo' }, 'https://observer.example')).toMatchObject({ status: 'sent', rule: rule.name })
    expect(await alerts.external({ ...message, id: 'later', app: 'registration-demo' }, 'https://observer.example')).toMatchObject({ status: 'skipped', detail: 'Alert rule is in cooldown.' })
    alerts.changeRules({ action: 'setEnabled', id: rule.id, enabled: false }, () => {})
    expect(await alerts.external({ ...message, id: 'paused', app: 'registration-demo' }, 'https://observer.example'))
      .toMatchObject({ status: 'skipped', detail: 'No active alert rule matched this event.' })
    expect(transport).toHaveBeenCalledTimes(1)
  } finally { await alerts.close(); db.close() }
})

it('sends one goal alert per breach and rearms after recovery', async () => {
  const db = new DatabaseSync(':memory:')
  const transport = vi.fn<typeof fetch>().mockImplementation(async () => Response.json({ ok: true, result: { message_id: 17 } }))
  const alerts = new TelegramAlerts(db, transport)
  try {
    alerts.save({ enabled: true, chatId: settings.chatId, botToken }, true)
    const goalId = 'c'.repeat(16)
    alerts.changeRules({ action: 'create', rule: {
      name: 'Daily registrations', enabled: true, cooldownMinutes: 0,
      condition: { kind: 'goal', goalId, metric: 'converted', window: '24h', below: 10, minVisits: 5 },
    } }, () => {})
    const apply = (converted: number, sessions: number) => alerts.evaluateGoals('https://observer.example', () => ({ name: 'Registrations', converted, sessions }))
    apply(0, 3)
    expect(transport).toHaveBeenCalledTimes(0)
    apply(3, 15)
    apply(4, 16)
    expect(transport).toHaveBeenCalledTimes(1)
    apply(12, 16)
    apply(3, 15)
    expect(transport).toHaveBeenCalledTimes(2)
    const body = JSON.parse(String(transport.mock.calls[0][1]?.body))
    expect(body.text).toContain('3 conversions over the last 24h')
    expect(body.text).toContain('https://observer.example/goals/' + goalId)
    await alerts.close()
    expect(alerts.history().map(delivery => delivery.status)).toEqual(['sent', 'sent'])
  } finally { await alerts.close(); db.close() }
})

it('keeps existing channel selections as editable rules on upgrade', async () => {
  const db = new DatabaseSync(':memory:')
  db.exec('CREATE TABLE alert_settings (id INTEGER PRIMARY KEY, value TEXT NOT NULL)')
  db.prepare('INSERT INTO alert_settings VALUES (1, ?)').run(JSON.stringify({ ...settings, incidents: true }))
  const first = new TelegramAlerts(db)
  expect(first.rules.list().map(rule => rule.condition.kind)).toEqual(['incident', 'external'])
  first.changeRules({ action: 'delete', id: 'legacy-external' }, () => {})
  const second = new TelegramAlerts(db)
  expect(second.rules.list().map(rule => rule.condition.kind)).toEqual(['incident'])
  await first.close()
  await second.close()
  db.close()
})

it('matches only newly failed n8n runs and keeps cooldown and deduplication across concurrent deliveries', async () => {
  const db = new DatabaseSync(':memory:')
  const transport = vi.fn<typeof fetch>(async () => Response.json({ ok: true, result: { message_id: 23 } }))
  const alerts = new TelegramAlerts(db, transport)
  const sourceId = '00000000-0000-4000-8000-000000000001'
  try {
    alerts.save({ enabled: true, chatId: settings.chatId, botToken }, false)
    alerts.changeRules({ action: 'create', rule: {
      name: 'Checkout flow', enabled: true, cooldownMinutes: 10, condition: { kind: 'flow', sourceId, workflowId: 'checkout' },
    } }, () => {})
    const failure = { sourceId, url: 'https://n8n.example', project: 'shop', workflowId: 'checkout', name: 'Checkout', runId: '11', failedAt: Date.now() }
    await alerts.flowFailure({ ...failure, failedAt: failure.failedAt - 60_000 }, 'https://observer.example')
    await alerts.flowFailure({ ...failure, workflowId: 'other' }, 'https://observer.example')
    expect(alerts.history()).toEqual([])
    await Promise.all([
      alerts.flowFailure(failure, 'https://observer.example'),
      alerts.flowFailure({ ...failure, runId: '12' }, 'https://observer.example'),
      alerts.flowFailure(failure, 'https://observer.example'),
    ])
    expect(transport).toHaveBeenCalledOnce()
    const [, options] = transport.mock.calls[0]
    expect(JSON.parse(String(options?.body)).text).toContain(`https://observer.example/flows/${sourceId}/runs/11`)
    expect(alerts.history()).toEqual(expect.arrayContaining([
      expect.objectContaining({ source: 'flow', status: 'sent', rule: 'Checkout flow' }),
      expect.objectContaining({ source: 'flow', status: 'skipped', detail: 'Alert rule is in cooldown.' }),
    ]))
    expect(alerts.history()).toHaveLength(2)
  } finally { await alerts.close(); db.close() }
})
