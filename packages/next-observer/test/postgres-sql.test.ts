import { describe, expect, it } from 'vitest'

import {
  decodeRow,
  encode,
  orderSql,
  pageSql,
  queriedColumn,
  quoted,
  tableSql,
  whereSql,
} from '../src/storage/postgres-sql.js'
import type { CollectionSchema } from '../src/storage/record-store.js'

const schema: CollectionSchema = {
  key: ['app', 'id'],
  fields: { app: 'text', id: 'text', n: 'integer', price: 'real', active: 'boolean', data: 'json' },
  unique: [['app', 'n']],
  indexes: [['price']],
}

describe('the SQL of the PostgreSQL RecordStore', () => {
  it('quotes only plain names', () => {
    expect(quoted('board_versions')).toBe('"board_versions"')
    for (const name of ['a"b', '1x', 'a b', 'a;--', '']) expect(() => quoted(name)).toThrow()
  })

  it('creates the schema, the table with its key, unique sets and indexes', () => {
    expect(tableSql('items', schema)).toEqual([
      'CREATE SCHEMA IF NOT EXISTS observer_records',
      'CREATE TABLE IF NOT EXISTS observer_records."items" ("app" text NOT NULL, "id" text NOT NULL, "n" bigint, ' +
        '"price" double precision, "active" boolean, "data" jsonb, PRIMARY KEY ("app", "id"))',
      'CREATE UNIQUE INDEX IF NOT EXISTS "items_unique_0" ON observer_records."items" ("app", "n")',
      'CREATE INDEX IF NOT EXISTS "items_index_0" ON observer_records."items" ("price")',
    ])
  })

  it('turns every condition into numbered, bound SQL', () => {
    const params: unknown[] = ['already bound']
    const where = whereSql(
      schema,
      {
        app: 'shop',
        id: { ne: 'x', in: ['a', 'b', null] },
        n: { gt: 1, lte: 5 },
        active: true,
        price: { eq: null, ne: null, isNull: false },
      },
      params,
    )
    expect(where).toBe(
      ' WHERE ("app" = $2) AND ("id" IS DISTINCT FROM $3 AND ("id" = ANY($4) OR "id" IS NULL))' +
        ' AND ("n" > $5 AND "n" <= $6) AND ("active" = $7) AND ("price" IS NULL AND "price" IS NOT NULL AND "price" IS NOT NULL)',
    )
    expect(params).toEqual(['already bound', 'shop', 'x', ['a', 'b'], 1, 5, true])
  })

  it('finds text literally and case-insensitively, and refuses unknown or json fields', () => {
    const params: unknown[] = []
    expect(whereSql(schema, { id: { contains: '5_%' } }, params)).toBe(' WHERE (strpos(lower("id"), lower($1)) > 0)')
    expect(params).toEqual(['5_%'])
    expect(whereSql(schema, { id: { in: [] } }, [])).toBe(' WHERE (false)')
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
    const params: unknown[] = []
    expect(pageSql({ limit: 10 }, params)).toBe(' LIMIT $1 OFFSET $2')
    expect(pageSql({ offset: 5 }, params)).toBe(' LIMIT ALL OFFSET $3')
    expect(params).toEqual([10, 0, 5])
    expect(pageSql({}, [])).toBe('')
  })

  it('sends json as text and reads bigint integers back as numbers', () => {
    const record = { app: 'shop', id: 'a', n: 3, price: 1.5, active: false, data: { list: [1, 'x'] } }
    const sent = Object.fromEntries(Object.entries(record).map(([field, value]) => [field, encode(schema, field, value)]))
    expect(sent).toEqual({ ...record, data: '{"list":[1,"x"]}' })
    expect(decodeRow(schema, { ...record, n: '3' })).toEqual(record)
    expect(decodeRow(schema, { app: 'shop', id: 'b' })).toEqual({ app: 'shop', id: 'b', n: null, price: null, active: null, data: null })
  })
})
