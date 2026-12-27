import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { N8nSettings } from '../src/settings/n8n.js'
import type { RecordStore } from '../src/storage/record-store.js'
import { SqliteRecordStore } from '../src/storage/sqlite-record-store.js'
import { MemoryRecordStore } from './contract/memory-record-store.js'

const first = { id: 'one', name: 'Webhook', active: true }
const second = { id: 'two', name: 'Manual', active: false }
const target = { url: 'https://workflows.example.test/n8n/api/v1/', key: 'secret-key' }
const dbs: DatabaseSync[] = []
const stores: RecordStore[] = []

function fixture() {
  const request = vi.fn<typeof fetch>(async (input, init) => {
    const url = new URL(String(input))
    expect(url.origin).toBe('https://workflows.example.test')
    expect(new Headers(init?.headers).get('x-n8n-api-key')).toBe('secret-key')
    expect(init?.redirect).toBe('manual')
    if (url.pathname === '/n8n/api/v1/workflows') {
      return Response.json(url.searchParams.get('cursor')
        ? { data: [second], nextCursor: null }
        : { data: [first], nextCursor: 'page +/2' })
    }
    if (url.pathname.endsWith('/workflows/one')) return Response.json(first)
    if (url.pathname.endsWith('/executions')) return Response.json({ data: [{ id: '123' }] })
    if (url.pathname.endsWith('/executions/123')) return Response.json({ id: '123' })
    throw new Error('Unexpected request')
  })
  const db = new DatabaseSync(':memory:')
  dbs.push(db)
  const store = SqliteRecordStore.open(':memory:')
  stores.push(store)
  return { settings: new N8nSettings(store, db, request), request, db, store }
}

afterEach(async () => {
  for (const db of dbs.splice(0)) db.close()
  for (const store of stores.splice(0)) await store.close()
  vi.restoreAllMocks()
})

describe('n8n integration settings', () => {
  it('pages and checks read access, then stores only the selected workflows in the public view', async () => {
    const { settings, db, request, store } = fixture()
    expect(await settings.test(target)).toMatchObject({ workflows: [first, second], catalogPartial: false })
    expect(request.mock.calls.map(([url]) => String(url))).toContain('https://workflows.example.test/n8n/api/v1/workflows?limit=100&cursor=page+%2B%2F2')
    const saved = await settings.save({ ...target, project: 'demo', workflowIds: ['two'] })
    expect(saved).toMatchObject({ project: 'demo', url: 'https://workflows.example.test/n8n', workflows: [second] })
    expect(await new N8nSettings(store, db).list()).toEqual([saved])
    expect(JSON.stringify(saved)).not.toContain('secret-key')
    expect(JSON.stringify(await settings.list())).not.toContain('secret-key')
  })

  it('never sends a saved key to a changed instance URL', async () => {
    const { settings, request } = fixture()
    const { id, url } = await settings.save({ ...target, project: 'demo', workflowIds: ['one'] })
    request.mockClear()
    await expect(settings.test({ id, url: 'https://changed.example.test' })).rejects.toMatchObject({ status: 400 })
    expect(request).not.toHaveBeenCalled()
    await expect(settings.test({ id, url })).resolves.toMatchObject({ workflows: [first, second] })
  })

  it('does not follow a redirect or publish remote errors or secrets', async () => {
    const { request, settings } = fixture()
    request.mockResolvedValueOnce(Response.redirect('https://other.example.test/other'))
    await expect(settings.test(target)).rejects.toMatchObject({ status: 422, message: expect.stringContaining('redirected') })
    expect(request).toHaveBeenCalledTimes(1)
    request.mockResolvedValueOnce(Response.json({ message: 'do not reflect secret-key' }, { status: 403 }))
    await expect(settings.test(target)).rejects.toMatchObject({ status: 422, message: expect.not.stringContaining('secret-key') })
  })

  it('rejects duplicate connections and unavailable workflow selections', async () => {
    const { settings } = fixture()
    const input = { ...target, project: 'demo', workflowIds: ['one'] }
    const saved = await settings.save(input)
    await expect(settings.save(input)).rejects.toMatchObject({ status: 409 })
    await expect(settings.save({ ...input, id: saved.id, workflowIds: ['unknown'] })).rejects.toMatchObject({ status: 422 })
    expect(await settings.list()).toEqual([saved])
  })

  it('saves a stale connection only once when two saves race', async () => {
    const { settings } = fixture()
    const clock = vi.spyOn(Date, 'now').mockReturnValue(1_000)
    const input = { ...target, project: 'demo', workflowIds: ['one'] }
    const { id } = await settings.save(input)
    clock.mockReturnValue(2_000)
    const results = await Promise.allSettled([settings.save({ ...input, id, workflowIds: ['two'] }), settings.save({ ...input, id })])
    expect(results.map(result => result.status).sort()).toEqual(['fulfilled', 'rejected'])
    expect(results.find(result => result.status === 'rejected')).toMatchObject({ reason: { status: 409 } })
    expect(await settings.list()).toHaveLength(1)
  })

  it('keeps connections in the strategy it holds and switches with setStrategy', async () => {
    const { settings, db } = fixture()
    const saved = await settings.save({ ...target, project: 'demo', workflowIds: ['two', 'one'] })
    expect((await settings.list()).map(item => item.workflows)).toEqual([saved.workflows])
    const other = MemoryRecordStore.open()
    settings.setStrategy(other)
    expect(await settings.list()).toEqual([])
    await settings.save({ ...target, project: 'other', workflowIds: ['one'] })
    expect((await new N8nSettings(other, db).list()).map(item => item.project)).toEqual(['other'])
  })
})
