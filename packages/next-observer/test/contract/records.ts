import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import type { Collection, CollectionSchema, RecordStore, Where } from '../../src/storage/record-store.js'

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

    beforeEach(async () => {
      store = await open()
      c = await store.collection<Item>('items', items)
    })
    afterEach(() => store.close())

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

  })
}
