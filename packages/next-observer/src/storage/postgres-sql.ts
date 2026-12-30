import type { CollectionSchema, Condition, FieldType, Filter, Query, Value, Where } from './record-store.js'

// The SQL of the PostgreSQL Concrete Strategy of `RecordStore` (docs/STORAGE_ARCHITECTURE.md), as pure functions.
// Tables live in the schema `observer_records`. Names are checked and quoted; values are always bound parameters,
// pushed to `params` in the order of the SQL text and numbered `$1, $2, …` from its length.

export const SCHEMA = 'observer_records'
const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/
const COLUMN: Record<FieldType, string> = {
  text: 'text',
  integer: 'bigint',
  real: 'double precision',
  boolean: 'boolean',
  json: 'jsonb',
}

export function quoted(name: string): string {
  if (!NAME.test(name)) throw new Error(`invalid name ${JSON.stringify(name)}`)
  return `"${name}"`
}

export const tableName = (name: string) => `${SCHEMA}.${quoted(name)}`
const list = (fields: string[]) => fields.map(quoted).join(', ')

/** The statements that create the schema, the table of a collection and its indexes. */
export function tableSql(name: string, schema: CollectionSchema): string[] {
  const table = tableName(name)
  const columns = Object.entries(schema.fields).map(
    ([field, type]) => `${quoted(field)} ${COLUMN[type]}${schema.key.includes(field) ? ' NOT NULL' : ''}`,
  )
  return [
    `CREATE SCHEMA IF NOT EXISTS ${SCHEMA}`,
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

/** Pushes `value` and returns its placeholder. */
export function bound(params: unknown[], value: unknown): string {
  params.push(value)
  return `$${params.length}`
}

export function whereSql(schema: CollectionSchema, where: Where = {}, params: unknown[], or?: Where[]): string {
  const condition = filterSql(schema, { where, or }, params)
  return condition ? ` WHERE ${condition}` : ''
}

/** The condition of a `Filter`; '' when it has none. */
export function filterSql(schema: CollectionSchema, { where = {}, or }: Filter, params: unknown[]): string {
  const parts = Object.entries(where).map(([field, condition]) => conditionSql(schema, field, condition, params))
  if (or) {
    const any = or.map((item) => `(${filterSql(schema, { where: item }, params) || 'true'})`)
    parts.push(any.length ? `(${any.join(' OR ')})` : 'false')
  }
  return parts.join(' AND ')
}

function conditionSql(schema: CollectionSchema, field: string, condition: Condition, params: unknown[]): string {
  const column = queriedColumn(schema, field)
  const value = (v: unknown) => bound(params, encode(schema, field, v))
  const eq = (v: Value) => (v === null ? `${column} IS NULL` : `${column} = ${value(v)}`)
  const parts: string[] = []
  if (condition === null || typeof condition !== 'object') parts.push(eq(condition))
  else {
    const c = condition
    if (c.eq !== undefined) parts.push(eq(c.eq))
    if (c.ne !== undefined) parts.push(c.ne === null ? `${column} IS NOT NULL` : `${column} IS DISTINCT FROM ${value(c.ne)}`)
    if (c.gt !== undefined) parts.push(`${column} > ${value(c.gt)}`)
    if (c.gte !== undefined) parts.push(`${column} >= ${value(c.gte)}`)
    if (c.lt !== undefined) parts.push(`${column} < ${value(c.lt)}`)
    if (c.lte !== undefined) parts.push(`${column} <= ${value(c.lte)}`)
    if (c.in !== undefined) {
      const values = c.in.filter((v) => v !== null).map((v) => encode(schema, field, v))
      const inList = values.length ? `${column} = ANY(${bound(params, values)})` : 'false'
      parts.push(c.in.includes(null) ? `(${inList} OR ${column} IS NULL)` : inList)
    }
    if (c.isNull !== undefined) parts.push(`${column} IS ${c.isNull ? '' : 'NOT '}NULL`)
    if (c.contains !== undefined) parts.push(`strpos(lower(${column}), lower(${bound(params, c.contains)})) > 0`)
  }
  return parts.length ? `(${parts.join(' AND ')})` : 'true'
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

export function pageSql(query: Query, params: unknown[]): string {
  if (query.limit === undefined && query.offset === undefined) return ''
  const limit = query.limit === undefined ? 'ALL' : bound(params, query.limit)
  return ` LIMIT ${limit} OFFSET ${bound(params, query.offset ?? 0)}`
}

export function encode(schema: CollectionSchema, field: string, value: unknown): unknown {
  if (value === undefined || value === null) return null
  return knownField(schema, field) === 'json' ? JSON.stringify(value) : value
}

export function decodeValue(schema: CollectionSchema, field: string, value: unknown): unknown {
  if (value === null || value === undefined) return null
  return schema.fields[field] === 'integer' ? Number(value) : value
}

/** Every field of the schema, decoded; a field the row lacks is null. */
export function decodeRow(schema: CollectionSchema, row: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.keys(schema.fields).map((field) => [field, decodeValue(schema, field, row[field])]))
}
