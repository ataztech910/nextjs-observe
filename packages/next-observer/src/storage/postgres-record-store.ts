import { Pool, type PoolClient, type QueryResult, type QueryResultRow } from 'pg'

import { postgresTransaction } from '../collector/postgres-query.js'
import {
  bound,
  decodeRow,
  decodeValue,
  encode,
  filterSql,
  knownField,
  orderSql,
  pageSql,
  queriedColumn,
  quoted,
  tableName,
  tableSql,
  whereSql,
} from './postgres-sql.js'
import { checkBucket, havingConditions, type AggregateOp, type Aggregation, type Collection, type CollectionSchema, type Query, type RecordStore, type Value, type Where } from './record-store.js'

// The PostgreSQL Concrete Strategy of `RecordStore` (docs/STORAGE_ARCHITECTURE.md); its SQL comes from
// `postgres-sql.ts`. Advisory lock keys: (1280195315, 4) creating collections, (1280195315, 5) every transaction.

type Row = Record<string, unknown>
type Run = <R extends QueryResultRow>(sql: string, params: unknown[]) => Promise<QueryResult<R>>

export class PostgresRecordStore implements RecordStore {
  private closed = false
  /** The last statement sent on this store's transaction client; the next one starts after it. */
  private last: Promise<unknown> = Promise.resolve()

  private constructor(
    private readonly pool: Pool,
    private readonly client?: PoolClient,
  ) {}

  static async connect(url: string): Promise<PostgresRecordStore> {
    let endpoint: URL
    try { endpoint = new URL(url) } catch { throw new Error('The records database must be a PostgreSQL connection URL.') }
    if (!['postgres:', 'postgresql:'].includes(endpoint.protocol)) throw new Error('The records database must be a PostgreSQL connection URL.')
    const pool = new Pool({ connectionString: endpoint.toString(), max: 4, connectionTimeoutMillis: 10_000, statement_timeout: 10_000 })
    pool.on('error', () => console.warn('[next-observer] PostgreSQL closed an idle records store connection.'))
    return new PostgresRecordStore(pool)
  }

  /** A statement on this store's transaction, or on the pool outside one. */
  private readonly run: Run = (sql, params) => {
    if (this.closed) return Promise.reject(new Error('RecordStore is closed'))
    return this.client ? this.inTurn((client) => client.query(sql, params)) : this.pool.query(sql, params)
  }

  /**
   * Work on the transaction's client after the statements sent before it. A caller may start several at once
   * (`Promise.all` over collections); pg runs one at a time on a client, and pg 9 drops its own queue for that.
   */
  private inTurn<R>(work: (client: PoolClient) => Promise<R>): Promise<R> {
    const turn = this.last.then(() => work(this.client!))
    this.last = turn.catch(() => {})
    return turn
  }

  async collection<T extends object>(name: string, schema: CollectionSchema): Promise<Collection<T>> {
    if (this.closed) throw new Error('RecordStore is closed')
    const statements = tableSql(name, schema)
    if (this.client) await this.inTurn(async (client) => { for (const sql of statements) await client.query(sql) })
    else {
      await postgresTransaction(this.pool, async (client) => {
        await client.query('SELECT pg_advisory_xact_lock(1280195315, 4)')
        for (const sql of statements) await client.query(sql)
      })
    }
    return new PostgresCollection<T>(tableName(name), schema, this.run)
  }

  async transaction<R>(work: (store: RecordStore) => Promise<R>): Promise<R> {
    if (this.client) return work(this)
    if (this.closed) throw new Error('RecordStore is closed')
    return postgresTransaction(this.pool, async (client) => {
      await client.query('SELECT pg_advisory_xact_lock(1280195315, 5)')
      return work(new PostgresRecordStore(this.pool, client))
    })
  }

  async close(): Promise<void> {
    if (this.closed) return
    this.closed = true
    await this.pool.end()
  }
}

class PostgresCollection<T extends object> implements Collection<T> {
  private readonly fields: string[]
  private readonly columns: string

  constructor(
    private readonly table: string,
    private readonly schema: CollectionSchema,
    private readonly run: Run,
  ) {
    this.fields = Object.keys(schema.fields)
    this.columns = this.fields.map(quoted).join(', ')
  }

  async get(key: Partial<T>): Promise<T | undefined> {
    const row = this.normalize(key as Row, this.schema.key)
    const params: unknown[] = []
    const where = this.schema.key.map((field) => `${quoted(field)} = ${bound(params, encode(this.schema, field, row[field]))}`)
    const { rows } = await this.run(`SELECT ${this.columns} FROM ${this.table} WHERE ${where.join(' AND ')}`, params)
    return rows[0] && (decodeRow(this.schema, rows[0]) as T)
  }

  async find(query: Query = {}): Promise<T[]> {
    const params: unknown[] = []
    const where = whereSql(this.schema, query.where, params, query.or)
    const order = orderSql(query, (field) => queriedColumn(this.schema, field))
    const { rows } = await this.run(`SELECT ${this.columns} FROM ${this.table}${where}${order}${pageSql(query, params)}`, params)
    return rows.map((row) => decodeRow(this.schema, row) as T)
  }

  async aggregate(query: Aggregation): Promise<Record<string, Value>[]> {
    const { bucket } = query
    if (bucket) checkBucket(this.schema, bucket)
    const groupBy = query.groupBy ?? []
    const groups = [...groupBy.map(quoted), ...(bucket ? [quoted('bucket')] : [])]
    const operations = Object.entries(query.aggregate)
    const params: unknown[] = []
    const column = bucket && quoted(bucket.field)
    const window = bucket && {
      from: `${bound(params, bucket.fromMs)}::double precision`,
      size: `${bound(params, bucket.sizeMs)}::double precision`,
      last: `${bound(params, bucket.count - 1)}::integer`,
      end: `${bound(params, bucket.fromMs + bucket.count * bucket.sizeMs)}::double precision`,
    }
    const selects = [
      ...groupBy.map((field) => queriedColumn(this.schema, field)),
      ...(window ? [`LEAST(${window.last}, FLOOR((${column} - ${window.from}) / ${window.size})::integer) AS ${quoted('bucket')}`] : []),
      ...operations.map(([name, op]) => `${this.operation(op, params)} AS ${quoted(name)}`),
    ]
    const names = new Set([...groupBy, ...(bucket ? ['bucket'] : []), ...operations.map(([name]) => name)])
    let where = whereSql(this.schema, query.where, params, query.or)
    if (window) where += `${where ? ' AND' : ' WHERE'} ${column} >= ${window.from} AND ${column} <= ${window.end}`
    const group = groups.length ? ` GROUP BY ${groups.join(', ')}` : ''
    const having = this.havingSql(query, params)
    const order = orderSql(query, (name) => {
      if (!names.has(name)) throw new Error(`cannot order by ${name}`)
      return quoted(name)
    })
    const sql = `SELECT ${selects.join(', ')} FROM ${this.table}${where}${group}${having}${order}${pageSql(query, params)}`
    const { rows } = await this.run(sql, params)
    return rows.map((row) => {
      const out: Record<string, Value> = {}
      for (const field of groupBy) out[field] = decodeValue(this.schema, field, row[field]) as Value
      if (bucket) out.bucket = Number(row.bucket)
      for (const [name, op] of operations) {
        const value = row[name]
        if ('min' in op || 'max' in op) out[name] = decodeValue(this.schema, 'min' in op ? op.min : op.max, value) as Value
        else out[name] = value === null ? null : Number(value)
      }
      return out
    })
  }

  async put(record: T): Promise<void> {
    const params = this.values(this.normalize(record as Row, this.fields))
    const rest = this.fields.filter((field) => !this.schema.key.includes(field))
    const conflict = rest.length
      ? `DO UPDATE SET ${rest.map((field) => `${quoted(field)} = EXCLUDED.${quoted(field)}`).join(', ')}`
      : 'DO NOTHING'
    await this.run(`${this.insertSql()} ON CONFLICT (${this.schema.key.map(quoted).join(', ')}) ${conflict}`, params)
  }

  async insert(record: T): Promise<boolean> {
    const params = this.values(this.normalize(record as Row, this.fields))
    const { rowCount } = await this.run(`${this.insertSql()} ON CONFLICT DO NOTHING`, params)
    return Boolean(rowCount)
  }

  async update(where: Where, patch: Partial<T>): Promise<number> {
    const changes = Object.entries(patch).filter(([, value]) => value !== undefined)
    for (const [field] of changes) {
      knownField(this.schema, field)
      if (this.schema.key.includes(field)) throw new Error(`key field ${field} cannot change`)
    }
    if (!changes.length) return this.count(where)
    const params: unknown[] = []
    const set = changes.map(([field, value]) => `${quoted(field)} = ${bound(params, encode(this.schema, field, value))}`)
    return this.changed(`UPDATE ${this.table} SET ${set.join(', ')}${whereSql(this.schema, where, params)}`, params)
  }

  async increment(where: Where, fields: Partial<Record<keyof T, number>>): Promise<number> {
    const entries = Object.entries(fields) as [string, number][]
    for (const [field] of entries) {
      if (!['integer', 'real'].includes(knownField(this.schema, field))) throw new Error(`${field} is not numeric`)
    }
    if (!entries.length) return this.count(where)
    const params: unknown[] = []
    const set = entries.map(([field, by]) => `${quoted(field)} = COALESCE(${quoted(field)}, 0) + ${bound(params, by)}`)
    return this.changed(`UPDATE ${this.table} SET ${set.join(', ')}${whereSql(this.schema, where, params)}`, params)
  }

  async delete(where: Where): Promise<number> {
    const params: unknown[] = []
    return this.changed(`DELETE FROM ${this.table}${whereSql(this.schema, where, params)}`, params)
  }

  private operation(op: AggregateOp, params: unknown[]): string {
    if ('count' in op) {
      const filter = filterSql(this.schema, op, params)
      return filter ? `COUNT(*) FILTER (WHERE ${filter})` : 'COUNT(*)'
    }
    if ('countDistinct' in op) return `COUNT(DISTINCT ${queriedColumn(this.schema, op.countDistinct)})`
    const [fn, field] = 'sum' in op ? ['SUM', op.sum] : 'min' in op ? ['MIN', op.min] : ['MAX', op.max]
    return `${fn}(${queriedColumn(this.schema, field)})`
  }

  /** Each comparison repeats its aggregate's expression; a value is cast to its own type, as the aggregate's may differ. */
  private havingSql(query: Aggregation, params: unknown[]): string {
    const parts: string[] = []
    for (const [name, c] of havingConditions(query)) {
      const expression = () => this.operation(query.aggregate[name], params)
      const value = (v: Value) => `${bound(params, v)}::${typeof v === 'number' ? 'double precision' : typeof v === 'boolean' ? 'boolean' : 'text'}`
      if (c.eq !== undefined) parts.push(c.eq === null ? `${expression()} IS NULL` : `${expression()} = ${value(c.eq)}`)
      if (c.ne !== undefined) parts.push(c.ne === null ? `${expression()} IS NOT NULL` : `${expression()} IS DISTINCT FROM ${value(c.ne)}`)
      for (const [operator, v] of [['>', c.gt], ['>=', c.gte], ['<', c.lt], ['<=', c.lte]] as const) {
        if (v !== undefined) parts.push(`${expression()} ${operator} ${value(v)}`)
      }
      if (c.isNull !== undefined) parts.push(`${expression()} IS ${c.isNull ? '' : 'NOT '}NULL`)
    }
    return parts.length ? ` HAVING ${parts.join(' AND ')}` : ''
  }

  private insertSql(): string {
    const placeholders = this.fields.map((_, i) => `$${i + 1}`).join(', ')
    return `INSERT INTO ${this.table} (${this.columns}) VALUES (${placeholders})`
  }

  private values(row: Row): unknown[] {
    return this.fields.map((field) => encode(this.schema, field, row[field]))
  }

  private async changed(sql: string, params: unknown[]): Promise<number> {
    return (await this.run(sql, params)).rowCount ?? 0
  }

  private async count(where: Where): Promise<number> {
    const params: unknown[] = []
    const { rows } = await this.run<{ count: string }>(`SELECT COUNT(*) AS count FROM ${this.table}${whereSql(this.schema, where, params)}`, params)
    return Number(rows[0]?.count)
  }

  /** Every field of `record` known, the key fields among `required` set; the `required` fields, unset ones null. */
  private normalize(record: Row, required: string[]): Row {
    Object.keys(record).forEach((field) => knownField(this.schema, field))
    for (const field of this.schema.key) {
      if (required.includes(field) && (record[field] === undefined || record[field] === null)) {
        throw new Error(`key field ${field} is missing`)
      }
    }
    return Object.fromEntries(required.map((field) => [field, record[field] ?? null]))
  }
}
