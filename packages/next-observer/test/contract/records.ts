import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import type { Aggregation, Collection, CollectionSchema, RecordStore, Where } from '../../src/storage/record-store.js'

// The contract every `RecordStore` Concrete Strategy must pass. `open` returns a store over an empty database.

interface Item {
  id: string
  name: string | null
  n: number | null
  price: number | null
  active: boolean | null
  data: unknown
  tag: string | null
}

const items: CollectionSchema = {
  key: ['id'],
  fields: { id: 'text', name: 'text', n: 'integer', price: 'real', active: 'boolean', data: 'json', tag: 'text' },
  unique: [['tag']],
  indexes: [['n']],
}

const rows: Item[] = [
  { id: 'a', name: 'Alpha', n: 1, price: 1.5, active: true, data: null, tag: 't1' },
  { id: 'b', name: 'beta 50%', n: 2, price: null, active: false, data: null, tag: 't2' },
  { id: 'c', name: null, n: 3, price: 2.5, active: true, data: null, tag: null },
  { id: 'd', name: 'ALPHA two', n: null, price: 0.5, active: null, data: null, tag: null },
]

export function recordStoreContract(name: string, open: () => Promise<RecordStore>): void {
  describe(`RecordStore contract: ${name}`, () => {
    let store: RecordStore
    let c: Collection<Item>
    let closed: boolean

    beforeEach(async () => {
      store = await open()
      closed = false
      c = await store.collection<Item>('items', items)
    })
    afterEach(async () => {
      if (!closed) await store.close()
    })

    const seed = async () => {
      for (const row of rows) await c.put(row)
    }
    const ids = async (where: Where) => (await c.find({ where, orderBy: [['id', 'asc']] })).map((row) => row.id)

    it('returns the field types as written, unset fields as null, and copies', async () => {
      await c.put({ id: 'a', name: 'Alpha', n: 3, price: 1.5, active: true, data: { list: [1, 'x'] } } as Item)
      const got = await c.get({ id: 'a' })
      expect(got).toEqual({ id: 'a', name: 'Alpha', n: 3, price: 1.5, active: true, data: { list: [1, 'x'] }, tag: null })
      ;(got!.data as { list: unknown[] }).list.push(2)
      expect((await c.get({ id: 'a' }))!.data).toEqual({ list: [1, 'x'] })
      expect(await c.get({ id: 'missing' })).toBeUndefined()
    })

    it('finds with every condition operator', async () => {
      await seed()
      expect(await ids({ n: 2 })).toEqual(['b'])
      expect(await ids({ n: { eq: 2 } })).toEqual(['b'])
      expect(await ids({ name: null })).toEqual(['c'])
      expect(await ids({ name: { ne: 'Alpha' } })).toEqual(['b', 'c', 'd'])
      expect(await ids({ n: { gt: 1 } })).toEqual(['b', 'c'])
      expect(await ids({ n: { gte: 2, lt: 3 } })).toEqual(['b'])
      expect(await ids({ price: { lte: 1.5 } })).toEqual(['a', 'd'])
      expect(await ids({ id: { in: ['a', 'c', 'x'] } })).toEqual(['a', 'c'])
      expect(await ids({ name: { isNull: true } })).toEqual(['c'])
      expect(await ids({ n: { isNull: false }, active: true })).toEqual(['a', 'c'])
      expect(await ids({ name: { contains: 'alpha' } })).toEqual(['a', 'd'])
      expect(await ids({ name: { contains: '0%' } })).toEqual(['b'])
      expect(await ids({ name: { contains: '_' } })).toEqual([])
    })

    it('finds text of any alphabet in any case', async () => {
      await c.put({ id: 'r', name: 'Покажи БИТКОИН', n: null, price: null, active: null, data: null, tag: null })
      await c.put({ id: 's', name: 'ÉCOLE Ñandú', n: null, price: null, active: null, data: null, tag: null })
      expect(await ids({ name: { contains: 'биткоин' } })).toEqual(['r'])
      expect(await ids({ name: { contains: 'ПОКАЖИ' } })).toEqual(['r'])
      expect(await ids({ name: { contains: 'école ñ' } })).toEqual(['s'])
      expect(await ids({ name: { contains: 'ecole' } })).toEqual([])
    })

    it('orders by several fields, nulls first ascending and last descending, then pages', async () => {
      await seed()
      const order = async (orderBy: [string, 'asc' | 'desc'][], limit?: number, offset?: number) =>
        (await c.find({ orderBy, limit, offset })).map((row) => row.id)
      expect(await order([['n', 'asc']])).toEqual(['d', 'a', 'b', 'c'])
      expect(await order([['n', 'desc']])).toEqual(['c', 'b', 'a', 'd'])
      expect(await order([['active', 'desc'], ['id', 'desc']])).toEqual(['c', 'a', 'b', 'd'])
      expect(await order([['id', 'asc']], 2, 1)).toEqual(['b', 'c'])
    })

    it('refuses unknown fields, and json fields in queries', async () => {
      await expect(c.put({ id: 'x', nope: 1 } as unknown as Item)).rejects.toThrow()
      await expect(c.find({ where: { nope: 1 } })).rejects.toThrow()
      await expect(c.find({ where: { data: null } })).rejects.toThrow()
    })

    it('aggregates with and without groups', async () => {
      await seed()
      const all = { rows: { count: true }, total: { sum: 'n' }, low: { min: 'price' }, high: { max: 'n' } } as const
      expect(await c.aggregate({ aggregate: { ...all, kinds: { countDistinct: 'active' } } })).toEqual([
        { rows: 4, total: 6, low: 0.5, high: 3, kinds: 2 },
      ])
      expect(
        await c.aggregate({
          where: { active: { isNull: false } },
          groupBy: ['active'],
          aggregate: { rows: { count: true }, total: { sum: 'price' } },
          orderBy: [['rows', 'desc']],
        }),
      ).toEqual([
        { active: true, rows: 2, total: 4 },
        { active: false, rows: 1, total: null },
      ])
      const none = { where: { id: 'none' } }
      expect(await c.aggregate({ ...none, aggregate: { ...all, kinds: { countDistinct: 'n' } } })).toEqual([
        { rows: 0, total: null, low: null, high: null, kinds: 0 },
      ])
      expect(await c.aggregate({ ...none, groupBy: ['active'], aggregate: { rows: { count: true } } })).toEqual([])
    })

    it('counts by time bucket, the end of the window in the last bucket, nulls and records outside left out', async () => {
      await seed()
      const rowsOf = { rows: { count: true } } as const
      // n = 1, 2, 3 and null: 1 in bucket 0, 2 in bucket 1, 3 on the end of the window, so in bucket 1 too.
      expect(await c.aggregate({ bucket: { field: 'n', fromMs: 1, sizeMs: 1, count: 2 }, aggregate: rowsOf, orderBy: [['bucket', 'asc']] })).toEqual([
        { bucket: 0, rows: 1 },
        { bucket: 1, rows: 2 },
      ])
      // A fractional size, with a group field: buckets [0, 1.5) and [1.5, 3].
      expect(
        await c.aggregate({
          bucket: { field: 'n', fromMs: 0, sizeMs: 1.5, count: 2 },
          groupBy: ['active'],
          aggregate: { ...rowsOf, total: { sum: 'price' } },
          orderBy: [['bucket', 'asc'], ['active', 'asc']],
        }),
      ).toEqual([
        { active: true, bucket: 0, rows: 1, total: 1.5 },
        { active: false, bucket: 1, rows: 1, total: null },
        { active: true, bucket: 1, rows: 1, total: 2.5 },
      ])
      const late = { field: 'n', fromMs: 2, sizeMs: 10, count: 1 }
      expect(await c.aggregate({ bucket: late, aggregate: rowsOf })).toEqual([{ bucket: 0, rows: 2 }])
      expect(await c.aggregate({ bucket: late, where: { active: true }, aggregate: rowsOf })).toEqual([{ bucket: 0, rows: 1 }])
      expect(await c.aggregate({ bucket: { ...late, fromMs: 10 }, aggregate: rowsOf })).toEqual([])
    })

    it('refuses a bucket on a field that is not a number, an empty window, or a collection with a bucket field', async () => {
      const bad = (bucket: { field: string; fromMs: number; sizeMs: number; count: number }) => expect(c.aggregate({ bucket, aggregate: { rows: { count: true } } })).rejects.toThrow()
      const window = { fromMs: 0, sizeMs: 1, count: 2 }
      await bad({ ...window, field: 'name' })
      await bad({ ...window, field: 'active' })
      await bad({ ...window, field: 'data' })
      await bad({ ...window, field: 'n', sizeMs: 0 })
      await bad({ ...window, field: 'n', count: 0 })
      await bad({ ...window, field: 'n', count: 1.5 })
      const own = await store.collection<{ id: string; bucket: number | null }>('bucketed', { key: ['id'], fields: { id: 'text', bucket: 'integer' } })
      await expect(own.aggregate({ bucket: { ...window, field: 'bucket' }, aggregate: { rows: { count: true } } })).rejects.toThrow('field named bucket')
    })

    it('finds and aggregates records that match where and one of or; an empty or matches nothing', async () => {
      await seed()
      const found = async (query: { where?: Where; or: Where[] }) => (await c.find({ ...query, orderBy: [['id', 'asc']] })).map((row) => row.id)
      expect(await found({ or: [{ name: { contains: 'beta' } }, { n: 3 }] })).toEqual(['b', 'c'])
      expect(await found({ where: { active: true }, or: [{ name: { contains: 'alpha' } }, { n: 3 }] })).toEqual(['a', 'c'])
      expect(await found({ or: [{ n: { gte: 2 }, active: true }, { id: 'a' }] })).toEqual(['a', 'c'])
      expect(await found({ or: [{}] })).toEqual(['a', 'b', 'c', 'd'])
      expect(await found({ or: [] })).toEqual([])
      expect(await c.aggregate({ or: [{ active: false }, { active: null }], aggregate: { rows: { count: true } } })).toEqual([{ rows: 2 }])
    })

    it('counts only the records of a group that match the count filter', async () => {
      await seed()
      expect(
        await c.aggregate({
          groupBy: ['active'],
          aggregate: { rows: { count: true }, alpha: { count: true, where: { name: { contains: 'alpha' } } }, either: { count: true, or: [{ n: 1 }, { n: 3 }] } },
          orderBy: [['active', 'asc']],
        }),
      ).toEqual([
        { active: null, rows: 1, alpha: 1, either: 0 },
        { active: false, rows: 1, alpha: 0, either: 0 },
        { active: true, rows: 2, alpha: 1, either: 2 },
      ])
      expect(await c.aggregate({ where: { id: 'none' }, aggregate: { matched: { count: true, where: { n: 1 } } } })).toEqual([{ matched: 0 }])
      expect(await c.aggregate({ aggregate: { matched: { count: true, or: [] } } })).toEqual([{ matched: 0 }])
    })

    it('keeps the result rows whose aggregates match having, before the order and the page', async () => {
      await seed()
      const byActive: Aggregation = { groupBy: ['active'], aggregate: { rows: { count: true }, high: { max: 'n' } } }
      expect(await c.aggregate({ ...byActive, having: { rows: { gte: 1 }, high: { gt: 1 } }, orderBy: [['high', 'desc']] })).toEqual([
        { active: true, rows: 2, high: 3 },
        { active: false, rows: 1, high: 2 },
      ])
      expect(await c.aggregate({ ...byActive, having: { rows: 2 } })).toEqual([{ active: true, rows: 2, high: 3 }])
      expect(await c.aggregate({ ...byActive, having: { high: { isNull: true } } })).toEqual([{ active: null, rows: 1, high: null }])
      expect(await c.aggregate({ ...byActive, having: { high: { ne: 3 } }, orderBy: [['active', 'asc']] })).toEqual([
        { active: null, rows: 1, high: null },
        { active: false, rows: 1, high: 2 },
      ])
      expect(await c.aggregate({ ...byActive, having: { high: { lte: 3 } }, orderBy: [['high', 'desc']], limit: 1, offset: 1 })).toEqual([
        { active: false, rows: 1, high: 2 },
      ])
      const alpha = { alpha: { count: true, where: { name: { contains: 'alpha' } } } } as const
      expect(await c.aggregate({ groupBy: ['active'], aggregate: alpha, having: { alpha: { gt: 0 } }, orderBy: [['active', 'asc']] })).toEqual([
        { active: null, alpha: 1 },
        { active: true, alpha: 1 },
      ])
      expect(await c.aggregate({ aggregate: { rows: { count: true } }, having: { rows: { gt: 10 } } })).toEqual([])
      // With a bucket and a filtered count, so the parameters of all three are in the right order.
      expect(
        await c.aggregate({
          bucket: { field: 'n', fromMs: 1, sizeMs: 1, count: 2 },
          aggregate: { rows: { count: true }, on: { count: true, where: { active: true } } },
          having: { on: { gte: 1 }, rows: { gt: 1 } },
        }),
      ).toEqual([{ bucket: 1, rows: 2, on: 1 }])
    })

    it('refuses a having on an unknown name or with another operator, and json fields in or and count filters', async () => {
      const rowsOf = { rows: { count: true } } as const
      await expect(c.aggregate({ aggregate: rowsOf, having: { nope: 1 } })).rejects.toThrow()
      await expect(c.aggregate({ aggregate: rowsOf, having: { rows: { in: [1] } } as never })).rejects.toThrow()
      await expect(c.find({ or: [{ data: null }] })).rejects.toThrow()
      await expect(c.aggregate({ aggregate: { rows: { count: true, where: { data: null } } } })).rejects.toThrow()
    })

    it('puts by key and inserts only without a key or unique conflict', async () => {
      await seed()
      await c.put({ ...rows[0], name: 'Again' })
      expect((await c.get({ id: 'a' }))!.name).toBe('Again')
      await expect(c.put({ ...rows[2], id: 'e', tag: 't1' })).rejects.toThrow()
      expect(await c.insert({ ...rows[0], tag: 'new' })).toBe(false)
      expect(await c.insert({ ...rows[2], id: 'e', tag: 't2' })).toBe(false)
      expect(await c.insert({ ...rows[2], id: 'e', tag: 't3' })).toBe(true)
      expect(await c.find()).toHaveLength(5)
      expect((await c.get({ id: 'a' }))!.tag).toBe('t1')
    })

    it('updates, increments and deletes, returning how many records matched', async () => {
      await seed()
      expect(await c.update({ active: true }, { tag: null, name: 'on' })).toBe(2)
      expect(await ids({ name: 'on' })).toEqual(['a', 'c'])
      expect(await c.update({ id: 'zzz' }, { name: 'x' })).toBe(0)
      await expect(c.update({ id: 'a' }, { id: 'z' })).rejects.toThrow()
      await expect(c.update({ active: true }, { tag: 'same' })).rejects.toThrow()
      expect(await ids({ tag: 'same' })).toEqual([])
      expect(await c.increment({ id: { in: ['a', 'd'] } }, { n: 5, price: 0.25 })).toBe(2)
      expect(await c.get({ id: 'a' })).toMatchObject({ n: 6, price: 1.75 })
      expect(await c.get({ id: 'd' })).toMatchObject({ n: 5, price: 0.75 })
      expect(await c.delete({ active: false })).toBe(1)
      expect(await c.delete({})).toBe(3)
    })

    it('keeps single writes atomic under concurrency', async () => {
      const inserted = await Promise.all([c.insert(rows[0]), c.insert({ ...rows[0], name: 'other' })])
      expect(inserted.filter(Boolean)).toHaveLength(1)
      const updated = await Promise.all([c.update({ id: 'a', n: 1 }, { n: 2 }), c.update({ id: 'a', n: 1 }, { n: 3 })])
      expect(updated[0] + updated[1]).toBe(1)
      await Promise.all(Array.from({ length: 20 }, () => c.increment({ id: 'a' }, { price: 1 })))
      expect((await c.get({ id: 'a' }))!.price).toBe(21.5)
    })

    it('commits a transaction whole and rolls all of it back on a throw', async () => {
      expect(await store.transaction(async () => 7)).toBe(7)
      await store.transaction(async (tx) => {
        const t = await tx.collection<Item>('items', items)
        await t.put(rows[0])
        await t.put(rows[1])
      })
      expect(await c.find()).toHaveLength(2)
      const failed = store.transaction(async (tx) => {
        const t = await tx.collection<Item>('items', items)
        await t.put(rows[2])
        await t.update({ id: 'a' }, { name: 'changed' })
        await t.delete({ id: 'b' })
        throw new Error('stop')
      })
      await expect(failed).rejects.toThrow('stop')
      expect((await c.find({ orderBy: [['id', 'asc']] })).map((row) => [row.id, row.name])).toEqual([
        ['a', 'Alpha'],
        ['b', 'beta 50%'],
      ])
    })

    it('serializes concurrent read-then-write transactions', async () => {
      await c.put({ ...rows[0], n: 0 })
      const bump = () =>
        store.transaction(async (tx) => {
          const t = await tx.collection<Item>('items', items)
          const n = (await t.get({ id: 'a' }))!.n!
          await new Promise((resolve) => setTimeout(resolve, 20))
          await t.update({ id: 'a' }, { n: n + 1 })
        })
      await Promise.all([bump(), bump()])
      expect((await c.get({ id: 'a' }))!.n).toBe(2)
    })

    it('refuses every call after close', async () => {
      await store.close()
      closed = true
      await expect(c.find()).rejects.toThrow()
      await expect(store.collection<Item>('items', items)).rejects.toThrow()
      await expect(store.transaction(async () => 1)).rejects.toThrow()
    })
  })
}
