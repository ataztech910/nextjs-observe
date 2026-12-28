import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import { MAX_GOALS, SemanticGoals } from '../src/collector/semantic-goals.js'
import { SqliteRecordStore } from '../src/storage/sqlite-record-store.js'
import { MemoryRecordStore } from './contract/memory-record-store.js'

// Goal definitions on each Concrete Strategy: what two requests at the same time leave behind. The sessions are not
// read here, so they get an empty database.
const depth = (name: string, depth = 2) => ({ app: 'shop', kind: 'depth', name, depth })

describe.each([
  ['in memory', () => MemoryRecordStore.open()],
  ['in SQLite', () => SqliteRecordStore.open(':memory:')],
])('goal definitions %s', (_, open) => {
  const goals = () => new SemanticGoals(open(), new DatabaseSync(':memory:'))

  it('keeps both an update and an archive made at the same time', async () => {
    const store = goals()
    const goal = await store.create(depth('Deep'))
    await Promise.all([store.update(goal.id, depth('Deeper', 4)), store.archive(goal.id, true)])
    expect(await store.get(goal.id)).toMatchObject({ name: 'Deeper', depth: 4, version: 2, archived: true })
  })

  it('gives two board turns asking for one definition at the same time one goal', async () => {
    const store = goals()
    const [a, b] = await Promise.all([store.findOrCreate(depth('First', 3)), store.findOrCreate(depth('Second', 3))])
    expect(a.goal.id).toBe(b.goal.id)
    expect([a.created, b.created].filter(Boolean)).toHaveLength(1)
    expect(await store.list('shop')).toHaveLength(1)
  })

  it('never holds more than the limit, even with two creates at the same time', async () => {
    const store = goals()
    for (let i = 1; i < MAX_GOALS; i++) await store.create(depth(`g${i}`))
    const results = await Promise.allSettled([store.create(depth('one')), store.create(depth('two'))])
    expect(results.filter((result) => result.status === 'rejected')).not.toHaveLength(0)
    expect((await store.list('shop', true)).length).toBeLessThanOrEqual(MAX_GOALS)
  })

  it('deletes a goal once: a second delete at the same time finds nothing', async () => {
    const store = goals()
    const goal = await store.create(depth('Gone'))
    const results = await Promise.allSettled([store.remove(goal.id), store.remove(goal.id)])
    expect(results.map((result) => result.status).sort()).toEqual(['fulfilled', 'rejected'])
    expect(results.find((result) => result.status === 'rejected')).toMatchObject({ reason: { status: 404 } })
    await expect(store.get(goal.id)).rejects.toMatchObject({ status: 404 })
  })
})
