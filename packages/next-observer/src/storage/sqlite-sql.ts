import type { SQLInputValue } from 'node:sqlite'

import type { CollectionSchema, Condition, FieldType, Filter, Query, Where } from './record-store.js'

// The SQL of the SQLite Concrete Strategy of `RecordStore` (docs/STORAGE_ARCHITECTURE.md), as pure functions. Names
// are checked and quoted; values are always bound parameters, pushed to `params` in the order of the SQL text.

const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/
const COLUMN: Record<FieldType, string> = { text: 'TEXT', integer: 'INTEGER', real: 'REAL', boolean: 'INTEGER', json: 'TEXT' }

/**
 * The SQL function of `contains`, on every connection of the store: SQLite's own `lower()` changes ASCII letters only.
 * 1 when both are text and `value` includes `part`, ignoring case in every alphabet; a literal substring.
 */
export const CONTAINS = 'record_contains'
export function contains(value: unknown, part: unknown): number {
  return typeof value === 'string' && typeof part === 'string' && value.toLowerCase().includes(part.toLowerCase()) ? 1 : 0
}

export function quoted(name: string): string {
  if (!NAME.test(name)) throw new Error(`invalid name ${JSON.stringify(name)}`)
  return `"${name}"`
}

const list = (fields: string[]) => fields.map(quoted).join(', ')

/** The statements that create the table of a collection and its indexes. */
export function tableSql(name: string, schema: CollectionSchema): string[] {
  const table = quoted(name)
  const columns = Object.entries(schema.fields).map(
    ([field, type]) => `${quoted(field)} ${COLUMN[type]}${schema.key.includes(field) ? ' NOT NULL' : ''}`,
  )
  return [
    `CREATE TABLE IF NOT EXISTS ${table} (${columns.join(', ')}, PRIMARY KEY (${list(schema.key)}))`,
    ...(schema.unique ?? []).map(
      (fields, i) => `CREATE UNIQUE INDEX IF NOT EXISTS ${quoted(`${name}_unique_${i}`)} ON ${table} (${list(fields)})`,
    ),
    ...(schema.indexes ?? []).map(
      (fields, i) => `CREATE INDEX IF NOT EXISTS ${quoted(`${name}_index_${i}`)} ON ${table} (${list(fields)})`,
    ),
  ]
}

export function knownField(schema: CollectionSchema, field: string): FieldType {
  const type = schema.fields[field]
  if (!type) throw new Error(`unknown field ${field}`)
  return type
}

/** The quoted column of a field that may be filtered, sorted or grouped on: known and not `json`. */
export function queriedColumn(schema: CollectionSchema, field: string): string {
  if (knownField(schema, field) === 'json') throw new Error(`json field ${field} cannot be queried`)
  return quoted(field)
}

export function whereSql(schema: CollectionSchema, where: Where = {}, params: SQLInputValue[], or?: Where[]): string {
  const condition = filterSql(schema, { where, or }, params)
  return condition ? ` WHERE ${condition}` : ''
}

/** The condition of a `Filter`; '' when it has none. */
export function filterSql(schema: CollectionSchema, { where = {}, or }: Filter, params: SQLInputValue[]): string {
  const parts = Object.entries(where).map(([field, condition]) => conditionSql(schema, field, condition, params))
  if (or) {
    const any = or.map((item) => `(${filterSql(schema, { where: item }, params) || '1'})`)
    parts.push(any.length ? `(${any.join(' OR ')})` : '0')
  }
  return parts.join(' AND ')
}

function conditionSql(schema: CollectionSchema, field: string, condition: Condition, params: SQLInputValue[]): string {
  const column = queriedColumn(schema, field)
  const parts: string[] = []
  const bind = (sql: string, value: unknown) => {
    params.push(encode(schema, field, value))
    parts.push(sql)
  }
  if (condition === null || typeof condition !== 'object') bind(`${column} IS ?`, condition)
  else {
    const c = condition
    if (c.eq !== undefined) bind(`${column} IS ?`, c.eq)
    if (c.ne !== undefined) bind(`${column} IS NOT ?`, c.ne)
    if (c.gt !== undefined) bind(`${column} > ?`, c.gt)
    if (c.gte !== undefined) bind(`${column} >= ?`, c.gte)
    if (c.lt !== undefined) bind(`${column} < ?`, c.lt)
    if (c.lte !== undefined) bind(`${column} <= ?`, c.lte)
    if (c.in !== undefined) {
      const values = c.in.filter((value) => value !== null)
      params.push(...values.map((value) => encode(schema, field, value)))
      const inList = values.length ? `${column} IN (${values.map(() => '?').join(', ')})` : '0'
      parts.push(c.in.includes(null) ? `(${inList} OR ${column} IS NULL)` : inList)
    }
    if (c.isNull !== undefined) parts.push(`${column} IS ${c.isNull ? '' : 'NOT '}NULL`)
    if (c.contains !== undefined) {
      params.push(c.contains)
      parts.push(`${CONTAINS}(${column}, ?)`)
    }
  }
  return parts.length ? `(${parts.join(' AND ')})` : '1'
}

/** `column` checks a name and returns its quoted column. */
export function orderSql(query: Query, column: (name: string) => string): string {
  if (!query.orderBy?.length) return ''
  const terms = query.orderBy.map(([name, direction]) => {
    if (direction !== 'asc' && direction !== 'desc') throw new Error(`invalid direction ${direction}`)
    return `${column(name)} ${direction === 'asc' ? 'ASC NULLS FIRST' : 'DESC NULLS LAST'}`
  })
  return ` ORDER BY ${terms.join(', ')}`
}

export function pageSql(query: Query, params: SQLInputValue[]): string {
  if (query.limit === undefined && query.offset === undefined) return ''
  params.push(query.limit ?? -1, query.offset ?? 0)
  return ' LIMIT ? OFFSET ?'
}

export function encode(schema: CollectionSchema, field: string, value: unknown): SQLInputValue {
  if (value === undefined || value === null) return null
  const type = knownField(schema, field)
  if (type === 'boolean') return value ? 1 : 0
  if (type === 'json') return JSON.stringify(value)
  return value as SQLInputValue
}

export function decodeValue(schema: CollectionSchema, field: string, value: unknown): unknown {
  if (value === null || value === undefined) return null
  const type = schema.fields[field]
  if (type === 'boolean') return Number(value) !== 0
  if (type === 'json') return JSON.parse(String(value))
  return value
}

/** Every field of the schema, decoded; a field the row lacks is null. */
export function decodeRow(schema: CollectionSchema, row: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.keys(schema.fields).map((field) => [field, decodeValue(schema, field, row[field])]))
}
