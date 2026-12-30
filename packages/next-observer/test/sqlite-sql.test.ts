import type { SQLInputValue } from 'node:sqlite'
import { describe, expect, it } from 'vitest'

import type { CollectionSchema } from '../src/storage/record-store.js'
import {
  contains,
  decodeRow,
  encode,
  orderSql,
  pageSql,
  queriedColumn,
  quoted,
  tableSql,
  whereSql,
} from '../src/storage/sqlite-sql.js'

const schema: CollectionSchema = {
  key: ['app', 'id'],
  fields: { app: 'text', id: 'text', n: 'integer', price: 'real', active: 'boolean', data: 'json' },
  unique: [['app', 'n']],
  indexes: [['price']],
}

describe('the SQL of the SQLite RecordStore', () => {
  it('quotes only plain names', () => {
    expect(quoted('board_versions')).toBe('"board_versions"')
    for (const name of ['a"b', '1x', 'a b', 'a;--', '']) expect(() => quoted(name)).toThrow()
  })

  it('creates the table with its key, unique sets and indexes', () => {
    expect(tableSql('items', schema)).toEqual([
      'CREATE TABLE IF NOT EXISTS "items" ("app" TEXT NOT NULL, "id" TEXT NOT NULL, "n" INTEGER, "price" REAL, ' +
        '"active" INTEGER, "data" TEXT, PRIMARY KEY ("app", "id"))',
      'CREATE UNIQUE INDEX IF NOT EXISTS "items_unique_0" ON "items" ("app", "n")',
      'CREATE INDEX IF NOT EXISTS "items_index_0" ON "items" ("price")',
    ])
  })

  it('turns every condition into bound SQL', () => {
    const params: SQLInputValue[] = []
    const where = whereSql(
      schema,
      {
        app: 'shop',
        id: { ne: 'x', in: ['a', null] },
        n: { gt: 1, lte: 5 },
        active: true,
        price: { isNull: false },
      },
      params,
    )
    expect(where).toBe(
      ' WHERE ("app" IS ?) AND ("id" IS NOT ? AND ("id" IN (?) OR "id" IS NULL)) AND ("n" > ? AND "n" <= ?)' +
        ' AND ("active" IS ?) AND ("price" IS NOT NULL)',
    )
    expect(params).toEqual(['shop', 'x', 'a', 1, 5, 1])
  })

  it('finds text literally and case-insensitively, and refuses unknown or json fields', () => {
    const params: SQLInputValue[] = []
    expect(whereSql(schema, { id: { contains: '5_%' } }, params)).toBe(' WHERE (record_contains("id", ?))')
    expect(params).toEqual(['5_%'])
    expect([contains('Покажи БИТКОИН', 'биткоин'), contains('a5_%b', '5_%'), contains('a5xxb', '5_%'), contains(null, 'a'), contains(1, '1')]).toEqual([1, 1, 0, 0, 0])
    expect(whereSql(schema, { id: { in: [] } }, [])).toBe(' WHERE (0)')
    expect(whereSql(schema, {}, [])).toBe('')
    expect(() => whereSql(schema, { nope: 1 }, [])).toThrow()
    expect(() => queriedColumn(schema, 'data')).toThrow()
  })

  it('orders nulls first ascending and last descending, and pages with bound numbers', () => {
    const column = (name: string) => queriedColumn(schema, name)
    expect(orderSql({ orderBy: [['n', 'asc'], ['price', 'desc']] }, column)).toBe(
      ' ORDER BY "n" ASC NULLS FIRST, "price" DESC NULLS LAST',
    )
    expect(() => orderSql({ orderBy: [['n', 'sideways' as 'asc']] }, column)).toThrow()
    expect(orderSql({}, column)).toBe('')
    const params: SQLInputValue[] = []
    expect(pageSql({ limit: 10 }, params)).toBe(' LIMIT ? OFFSET ?')
    expect(pageSql({ offset: 5 }, params)).toBe(' LIMIT ? OFFSET ?')
    expect(params).toEqual([10, 0, -1, 5])
    expect(pageSql({}, [])).toBe('')
  })

  it('stores booleans as 0/1 and json as text, and reads them back', () => {
    const record = { app: 'shop', id: 'a', n: 3, price: 1.5, active: false, data: { list: [1, 'x'] } }
    const stored = Object.fromEntries(Object.entries(record).map(([field, value]) => [field, encode(schema, field, value)]))
    expect(stored).toEqual({ app: 'shop', id: 'a', n: 3, price: 1.5, active: 0, data: '{"list":[1,"x"]}' })
    expect(decodeRow(schema, stored)).toEqual(record)
    expect(decodeRow(schema, { app: 'shop', id: 'b' })).toEqual({ app: 'shop', id: 'b', n: null, price: null, active: null, data: null })
  })
})
