import { expect, it, vi } from 'vitest'
import { TelegramAlerts } from '../src/alerts/telegram.js'
import { OwnerAuthStore } from '../src/auth/owner-store.js'
import { startCollector } from '../src/collector/server.js'
import type { CollectionSchema, RecordStore } from '../src/storage/record-store.js'
import { MemoryRecordStore } from './contract/memory-record-store.js'

const botToken = ['123456', 'test-token-for-alerts-only'].join(':')
const settings = { enabled: true, incidents: false, external: true, chatId: '-100123', botToken }
const message = { id: 'demo-1', title: 'Registration goal missed', body: 'Three registrations from fifteen attempts.', traceId: 'aa'.repeat(16) }

it('keeps Telegram secrets private and deduplicates concurrent and replayed external deliveries', async () => {
  let finish: (response: Response) => void = () => {}
  const transport = vi.fn<typeof fetch>(() => new Promise(resolve => { finish = resolve }))
  const records = MemoryRecordStore.open()
  const alerts = new TelegramAlerts(records, transport)
  try {
    expect(await alerts.save(settings, true)).toEqual({ enabled: true, incidents: false, external: true, chatId: '-100123', externalAvailable: true, hasBotToken: true })
    const pending = alerts.external(message, 'https://observer.example')
    await vi.waitFor(() => expect(transport).toHaveBeenCalledTimes(1))
    expect((await alerts.history())[0].status).toBe('sending')
    expect((await alerts.external(message, 'https://observer.example')).status).toBe('sending')
    expect(transport).toHaveBeenCalledTimes(1)
    const [, options] = transport.mock.calls[0]
    expect(JSON.parse(String(options?.body))).toMatchObject({
      chat_id: '-100123',
      text: expect.stringContaining(`https://observer.example/traces/${message.traceId}`),
    })
    finish(Response.json({ ok: true, result: { message_id: 17 } }))
    expect(await pending).toMatchObject({ status: 'sent', messageId: 17 })
    const restarted = new TelegramAlerts(records, transport)
    expect(await restarted.external(message, 'https://observer.example')).toMatchObject({ status: 'sent', messageId: 17 })
    expect(transport).toHaveBeenCalledTimes(1)
    await restarted.close()
  } finally { await alerts.close() }
})

it('records provider errors without retaining secrets or ambiguous deliveries as sent', async () => {
  const transport = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ ok: false, error_code: 403, description: botToken }, { status: 403 }))
    .mockRejectedValueOnce(new Error(botToken))
  const alerts = new TelegramAlerts(MemoryRecordStore.open(), transport)
  try {
    await alerts.save(settings, true)
    expect(await alerts.test('https://observer.example')).toMatchObject({ status: 'failed' })
    expect(await alerts.test('https://observer.example')).toMatchObject({ status: 'unconfirmed' })
    expect(JSON.stringify(await alerts.history())).not.toContain(botToken)
    await alerts.save({ ...settings, botToken: undefined, enabled: false }, true)
    expect(await alerts.external(message, 'https://observer.example')).toMatchObject({ status: 'skipped' })
    expect(transport).toHaveBeenCalledTimes(2)
  } finally { await alerts.close() }
})

it('allows an ingest key to submit enabled external alerts while management requires an owner', async () => {
  const ownerAuth = new OwnerAuthStore(':memory:')
  const transport = vi.fn<typeof fetch>().mockImplementation(async () => Response.json({ ok: true, result: { message_id: 17 } }))
  const alerts = new TelegramAlerts(MemoryRecordStore.open(), transport)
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
  } finally { await collector.close(); ownerAuth.close() }
})

it('routes external events by application and records paused rules as skipped', async () => {
  const transport = vi.fn<typeof fetch>().mockImplementation(async () => Response.json({ ok: true, result: { message_id: 17 } }))
  const alerts = new TelegramAlerts(MemoryRecordStore.open(), transport)
  try {
    await alerts.save({ enabled: true, chatId: settings.chatId, botToken }, true)
    const [rule] = await alerts.changeRules({ action: 'create', rule: {
      name: 'Registration demo', enabled: true, cooldownMinutes: 10, condition: { kind: 'external', app: 'registration-demo' },
    } }, () => {})
    expect(await alerts.external({ ...message, app: 'another-app' }, 'https://observer.example')).toMatchObject({ status: 'skipped' })
    expect(await alerts.external({ ...message, app: 'registration-demo' }, 'https://observer.example')).toMatchObject({ status: 'sent', rule: rule.name })
    expect(await alerts.external({ ...message, id: 'later', app: 'registration-demo' }, 'https://observer.example')).toMatchObject({ status: 'skipped', detail: 'Alert rule is in cooldown.' })
    await alerts.changeRules({ action: 'setEnabled', id: rule.id, enabled: false }, () => {})
    expect(await alerts.external({ ...message, id: 'paused', app: 'registration-demo' }, 'https://observer.example'))
      .toMatchObject({ status: 'skipped', detail: 'No active alert rule matched this event.' })
    expect(transport).toHaveBeenCalledTimes(1)
  } finally { await alerts.close() }
})

it('sends one goal alert per breach and rearms after recovery', async () => {
  const transport = vi.fn<typeof fetch>().mockImplementation(async () => Response.json({ ok: true, result: { message_id: 17 } }))
  const alerts = new TelegramAlerts(MemoryRecordStore.open(), transport)
  try {
    await alerts.save({ enabled: true, chatId: settings.chatId, botToken }, true)
    const goalId = 'c'.repeat(16)
    await alerts.changeRules({ action: 'create', rule: {
      name: 'Daily registrations', enabled: true, cooldownMinutes: 0,
      condition: { kind: 'goal', goalId, metric: 'converted', window: '24h', below: 10, minVisits: 5 },
    } }, () => {})
    const apply = (converted: number, sessions: number) => alerts.evaluateGoals('https://observer.example', () => ({ name: 'Registrations', converted, sessions }))
    await apply(0, 3)
    expect(transport).toHaveBeenCalledTimes(0)
    await apply(3, 15)
    await apply(4, 16)
    expect(transport).toHaveBeenCalledTimes(1)
    await apply(12, 16)
    await apply(3, 15)
    expect(transport).toHaveBeenCalledTimes(2)
    const body = JSON.parse(String(transport.mock.calls[0][1]?.body))
    expect(body.text).toContain('3 conversions over the last 24h')
    expect(body.text).toContain('https://observer.example/goals/' + goalId)
    await alerts.close()
    expect((await alerts.history()).map(delivery => delivery.status)).toEqual(['sent', 'sent'])
  } finally { await alerts.close() }
})

it('shares the bot, the rules, their cooldown and a goal breach between two observers on one store', async () => {
  const records = MemoryRecordStore.open()
  const transport = vi.fn<typeof fetch>(async () => Response.json({ ok: true, result: { message_id: 31 } }))
  const a = new TelegramAlerts(records, transport)
  const b = new TelegramAlerts(records, transport)
  const origin = 'https://observer.example'
  const connectionId = '00000000-0000-4000-8000-000000000002'
  try {
    await a.save({ enabled: true, chatId: settings.chatId, botToken }, false)
    expect(await b.view(false)).toMatchObject({ enabled: true, chatId: settings.chatId, hasBotToken: true })
    expect(await b.test(origin)).toMatchObject({ status: 'sent' })
    expect(String(transport.mock.calls[0][0])).toContain(`/bot${botToken}/`)
    const [created] = await a.changeRules({ action: 'create', rule: {
      name: 'Gateway', enabled: true, cooldownMinutes: 10, condition: { kind: 'heartbeat', connectionId },
    } }, () => {})
    expect((await b.rules.list()).map(rule => rule.id)).toEqual([created.id])
    // Both read the rule before either fired it: the store decides who sends.
    const miss = (topic: string) => [{ connectionId, project: 'shop', topic, liveAt: null, expectedSeconds: 60 as const }]
    await Promise.all([a.heartbeatMisses(miss('gate/a'), origin), b.heartbeatMisses(miss('gate/b'), origin)])
    expect((await b.history()).filter(delivery => delivery.source === 'heartbeat').map(delivery => delivery.status === 'skipped').sort()).toEqual([false, true])

    await a.changeRules({ action: 'create', rule: {
      name: 'Sales', enabled: true, cooldownMinutes: 0,
      condition: { kind: 'goal', goalId: 'd'.repeat(16), metric: 'converted', window: '24h', below: 10, minVisits: 0 },
    } }, () => {})
    const low = () => ({ name: 'Sales', converted: 1, sessions: 5 })
    await Promise.all([a.evaluateGoals(origin, low), b.evaluateGoals(origin, low)])
    await a.close()
    await b.close()
    expect(transport).toHaveBeenCalledTimes(3)

    await a.changeRules({ action: 'delete', id: created.id }, () => {})
    expect((await b.rules.list()).map(rule => rule.name)).toEqual(['Sales'])
  } finally { await a.close(); await b.close() }
})

it('sends one heartbeat alert when two observers see the same miss on a rule without cooldown', async () => {
  const records = MemoryRecordStore.open()
  const transport = vi.fn<typeof fetch>(async () => Response.json({ ok: true, result: { message_id: 41 } }))
  const [a, b] = [new TelegramAlerts(records, transport), new TelegramAlerts(records, transport)]
  const connectionId = '00000000-0000-4000-8000-000000000003'
  const miss = [{ connectionId, project: 'shop', topic: 'gate/c', liveAt: null, expectedSeconds: 60 as const }]
  await a.save({ enabled: true, chatId: settings.chatId, botToken }, false)
  await a.changeRules({ action: 'create', rule: { name: 'Gate', enabled: true, cooldownMinutes: 0, condition: { kind: 'heartbeat', connectionId } } }, () => {})
  // Both fire the rule; the delivery ID both insert decides who sends.
  await Promise.all([a.heartbeatMisses(miss, 'https://observer.example'), b.heartbeatMisses(miss, 'https://observer.example')])
  await a.close(); await b.close()
  expect(transport).toHaveBeenCalledOnce()
  for (const alerts of [a, b]) expect(await alerts.history()).toMatchObject([{ source: 'heartbeat', status: 'sent', rule: 'Gate' }])
})

/** `records` with one method of one collection run through `wrap`. */
function around(records: RecordStore, name: string, method: string, wrap: (call: () => Promise<unknown>) => Promise<unknown>): RecordStore {
  return {
    async collection<T extends object>(collectionName: string, schema: CollectionSchema) {
      const collection = await records.collection<T>(collectionName, schema)
      return collectionName !== name ? collection : new Proxy(collection, {
        get(target, key) {
          const value = Reflect.get(target, key) as unknown
          if (typeof value !== 'function') return value
          return key === method ? (...args: unknown[]) => wrap(() => value.apply(target, args)) : value.bind(target)
        },
      })
    },
    transaction: work => records.transaction(work),
    close: () => records.close(),
  }
}

it('sends one heartbeat alert when the observer that reached a cooldown rule first records the miss last', async () => {
  const records = MemoryRecordStore.open()
  const transport = vi.fn<typeof fetch>(async () => Response.json({ ok: true, result: { message_id: 42 } }))
  let arrived = () => {}
  let pass = () => {}
  const [atInsert, passed] = [new Promise<void>(resolve => { arrived = resolve }), new Promise<void>(resolve => { pass = resolve })]
  // A's delivery insert waits until B has recorded the same miss.
  const slow = around(records, 'alert_deliveries', 'insert', async (call) => { arrived(); await passed; return call() })
  const [a, b] = [new TelegramAlerts(slow, transport), new TelegramAlerts(records, transport)]
  const connectionId = '00000000-0000-4000-8000-000000000004'
  const miss = [{ connectionId, project: 'shop', topic: 'gate/d', liveAt: null, expectedSeconds: 60 as const }]
  await a.save({ enabled: true, chatId: settings.chatId, botToken }, false)
  await a.changeRules({ action: 'create', rule: { name: 'Gate', enabled: true, cooldownMinutes: 10, condition: { kind: 'heartbeat', connectionId } } }, () => {})
  const first = a.heartbeatMisses(miss, 'https://observer.example')
  await atInsert
  await b.heartbeatMisses(miss, 'https://observer.example')
  pass()
  await first
  await a.close(); await b.close()
  expect(transport).toHaveBeenCalledOnce()
  for (const alerts of [a, b]) expect(await alerts.history()).toMatchObject([{ source: 'heartbeat', status: 'sent', rule: 'Gate' }])
})

it('retries a heartbeat alert whose rule could not be claimed', async () => {
  const transport = vi.fn<typeof fetch>(async () => Response.json({ ok: true, result: { message_id: 43 } }))
  let failing = true
  const flaky = around(MemoryRecordStore.open(), 'alert_rules', 'update', async (call) => { if (failing) throw new Error('database down'); return call() })
  const alerts = new TelegramAlerts(flaky, transport)
  const connectionId = '00000000-0000-4000-8000-000000000005'
  const miss = [{ connectionId, project: 'shop', topic: 'gate/e', liveAt: null, expectedSeconds: 60 as const }]
  await alerts.save({ enabled: true, chatId: settings.chatId, botToken }, false)
  await alerts.changeRules({ action: 'create', rule: { name: 'Gate', enabled: true, cooldownMinutes: 10, condition: { kind: 'heartbeat', connectionId } } }, () => {})
  await alerts.heartbeatMisses(miss, 'https://observer.example')
  expect(await alerts.history()).toEqual([])
  failing = false
  await alerts.heartbeatMisses(miss, 'https://observer.example')
  await alerts.close()
  expect(transport).toHaveBeenCalledOnce()
  expect(await alerts.history()).toMatchObject([{ source: 'heartbeat', status: 'sent' }])
})

it('sends a heartbeat alert when the history trim fails', async () => {
  const transport = vi.fn<typeof fetch>(async () => Response.json({ ok: true, result: { message_id: 44 } }))
  let failing = false
  const flaky = around(MemoryRecordStore.open(), 'alert_deliveries', 'find', async (call) => { if (failing) throw new Error('database down'); return call() })
  const alerts = new TelegramAlerts(flaky, transport)
  const connectionId = '00000000-0000-4000-8000-000000000006'
  await alerts.save({ enabled: true, chatId: settings.chatId, botToken }, false)
  await alerts.changeRules({ action: 'create', rule: { name: 'Gate', enabled: true, cooldownMinutes: 0, condition: { kind: 'heartbeat', connectionId } } }, () => {})
  failing = true
  await alerts.heartbeatMisses([{ connectionId, project: 'shop', topic: 'gate/f', liveAt: null, expectedSeconds: 60 as const }], 'https://observer.example')
  await alerts.close()
  failing = false
  expect(transport).toHaveBeenCalledOnce()
  expect(await alerts.history()).toMatchObject([{ source: 'heartbeat', status: 'sent' }])
})

it('keeps the newest 1000 deliveries', async () => {
  const records = MemoryRecordStore.open()
  const alerts = new TelegramAlerts(records, vi.fn<typeof fetch>())
  const ids: string[] = []
  for (let i = 0; i <= 1000; i++) ids.push((await alerts.test('https://observer.example')).id)
  // The memory store keeps the schema it was first opened with.
  const stored = await (await records.collection<{ id: string }>('alert_deliveries', { key: ['id'], fields: { id: 'text' } })).find()
  expect(stored).toHaveLength(1000)
  expect(stored.some(delivery => delivery.id === ids[0])).toBe(false)
  expect((await alerts.history())[0].id).toBe(ids[1000])
})

it('moves the settings, deliveries and rules to another store with setStrategy', async () => {
  const rule = (name: string) => ({ action: 'create', rule: { name, enabled: true, cooldownMinutes: 0, condition: { kind: 'external' } } })
  const [first, other] = [MemoryRecordStore.open(), MemoryRecordStore.open()]
  const alerts = new TelegramAlerts(first, vi.fn<typeof fetch>())
  await alerts.save({ enabled: false, chatId: '-100111' }, false)
  await alerts.changeRules(rule('First'), () => {})
  await alerts.test('https://observer.example')
  alerts.setStrategy(other)
  expect(await alerts.view(false)).toMatchObject({ chatId: '' })
  expect(await alerts.rules.list()).toEqual([])
  expect(await alerts.history()).toEqual([])
  await alerts.save({ enabled: false, chatId: '-100222' }, false)
  await alerts.changeRules(rule('Second'), () => {})
  await alerts.test('https://observer.example')
  const moved = new TelegramAlerts(other)
  expect(await moved.view(false)).toMatchObject({ chatId: '-100222' })
  expect((await moved.rules.list()).map(item => item.name)).toEqual(['Second'])
  expect(await moved.history()).toHaveLength(1)
  expect(await new TelegramAlerts(first).view(false)).toMatchObject({ chatId: '-100111' })
  expect(await new TelegramAlerts(first).history()).toHaveLength(1)
})

it('matches only newly failed n8n runs and keeps cooldown and deduplication across concurrent deliveries', async () => {
  const transport = vi.fn<typeof fetch>(async () => Response.json({ ok: true, result: { message_id: 23 } }))
  const alerts = new TelegramAlerts(MemoryRecordStore.open(), transport)
  const sourceId = '00000000-0000-4000-8000-000000000001'
  try {
    await alerts.save({ enabled: true, chatId: settings.chatId, botToken }, false)
    await alerts.changeRules({ action: 'create', rule: {
      name: 'Checkout flow', enabled: true, cooldownMinutes: 10, condition: { kind: 'flow', sourceId, workflowId: 'checkout' },
    } }, () => {})
    const failure = { sourceId, url: 'https://n8n.example', project: 'shop', workflowId: 'checkout', name: 'Checkout', runId: '11', failedAt: Date.now() }
    await alerts.flowFailure({ ...failure, failedAt: failure.failedAt - 60_000 }, 'https://observer.example')
    await alerts.flowFailure({ ...failure, workflowId: 'other' }, 'https://observer.example')
    expect(await alerts.history()).toEqual([])
    await Promise.all([
      alerts.flowFailure(failure, 'https://observer.example'),
      alerts.flowFailure({ ...failure, runId: '12' }, 'https://observer.example'),
      alerts.flowFailure(failure, 'https://observer.example'),
    ])
    expect(transport).toHaveBeenCalledOnce()
    const [, options] = transport.mock.calls[0]
    expect(JSON.parse(String(options?.body)).text).toContain(`https://observer.example/flows/${sourceId}/runs/11`)
    expect(await alerts.history()).toEqual(expect.arrayContaining([
      expect.objectContaining({ source: 'flow', status: 'sent', rule: 'Checkout flow' }),
      expect.objectContaining({ source: 'flow', status: 'skipped', detail: 'Alert rule is in cooldown.' }),
    ]))
    expect(await alerts.history()).toHaveLength(2)
  } finally { await alerts.close() }
})
