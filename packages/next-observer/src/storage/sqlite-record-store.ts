import { DatabaseSync, type SQLInputValue } from 'node:sqlite'

import { checkBucket, havingConditions, type AggregateOp, type Aggregation, type Collection, type CollectionSchema, type Query, type RecordStore, type Value, type Where } from './record-store.js'
import { CONTAINS, contains, decodeRow, decodeValue, encode, filterSql, knownField, orderSql, pageSql, queriedColumn, quoted, tableSql, whereSql } from './sqlite-sql.js'

// The SQLite Concrete Strategy of `RecordStore` (docs/STORAGE_ARCHITECTURE.md); its SQL comes from `sqlite-sql.ts`.

type Row = Record<string, unknown>

class Connection {
  closed = false
  private tail: Promise<unknown> = Promise.resolve()

  constructor(readonly db: DatabaseSync) {
    db.function(CONTAINS, { deterministic: true }, contains)
  }

  /**
   * Runs `work` after everything queued before it: each call outside a transaction, and each transaction whole. One
   * connection cannot interleave transactions, so nothing else may run on it while one is open.
   */
  queue<R>(work: () => R | Promise<R>): Promise<R> {
    const result = this.tail.then(() => {
      if (this.closed) throw new Error('RecordStore is closed')
      return work()
    })
    this.tail = result.catch(() => undefined)
    return result
  }
}

export class SqliteRecordStore implements RecordStore {
  private constructor(
    private readonly connection: Connection,
    private readonly inTransaction: boolean,
  ) {}

  static open(path: string): SqliteRecordStore {
    const db = new DatabaseSync(path)
    db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 2000;')
    return new SqliteRecordStore(new Connection(db), false)
  }

  /**
   * A store on a connection that is already open: its collections live in the same database, visible to SQL run on
   * `db` directly. Closing `db` stays with its owner. SQL run on `db` while a transaction of this store is open would
   * run inside it.
   */
  static over(db: DatabaseSync): SqliteRecordStore {
    return new SqliteRecordStore(new Connection(db), false)
  }

  private run<R>(work: () => R): Promise<R> {
    return this.inTransaction ? Promise.resolve().then(work) : this.connection.queue(work)
  }

  collection<T extends object>(name: string, schema: CollectionSchema): Promise<Collection<T>> {
    return this.run(() => {
      for (const sql of tableSql(name, schema)) this.connection.db.exec(sql)
      return new SqliteCollection<T>(this.connection.db, quoted(name), schema, (work) => this.run(work))
    })
  }

  transaction<R>(work: (store: RecordStore) => Promise<R>): Promise<R> {
    if (this.inTransaction) return work(this)
    return this.connection.queue(async () => {
      const { db } = this.connection
      db.exec('BEGIN IMMEDIATE')
      try {
        const result = await work(new SqliteRecordStore(this.connection, true))
        db.exec('COMMIT')
        return result
      } catch (error) {
        if (db.isTransaction) db.exec('ROLLBACK')
        throw error
      }
    })
  }

  close(): Promise<void> {
    return this.connection.queue(() => {
      this.connection.closed = true
      this.connection.db.close()
    })
  }
}

class SqliteCollection<T extends object> implements Collection<T> {
  private readonly fields: string[]
  private readonly columns: string

  constructor(
    private readonly db: DatabaseSync,
    private readonly table: string,
    private readonly schema: CollectionSchema,
    private readonly run: <R>(work: () => R) => Promise<R>,
  ) {
    this.fields = Object.keys(schema.fields)
    this.columns = this.fields.map(quoted).join(', ')
  }

  get(key: Partial<T>): Promise<T | undefined> {
    return this.run(() => {
      const row = this.normalize(key as Row, this.schema.key)
      const where = this.schema.key.map((field) => `${quoted(field)} = ?`).join(' AND ')
      const found = this.db
        .prepare(`SELECT ${this.columns} FROM ${this.table} WHERE ${where}`)
        .get(...this.values(row, this.schema.key))
      return found && (decodeRow(this.schema, found) as T)
    })
  }

  find(query: Query = {}): Promise<T[]> {
    return this.run(() => {
      const params: SQLInputValue[] = []
      const where = whereSql(this.schema, query.where, params, query.or)
      const order = orderSql(query, (field) => queriedColumn(this.schema, field))
      return this.db
        .prepare(`SELECT ${this.columns} FROM ${this.table}${where}${order}${pageSql(query, params)}`)
        .all(...params)
        .map((row) => decodeRow(this.schema, row) as T)
    })
  }

  aggregate(query: Aggregation): Promise<Record<string, Value>[]> {
    return this.run(() => {
      const { bucket } = query
      if (bucket) checkBucket(this.schema, bucket)
      const groupBy = query.groupBy ?? []
      const groups = [...groupBy.map(quoted), ...(bucket ? [quoted('bucket')] : [])]
      const operations = Object.entries(query.aggregate)
      const params: SQLInputValue[] = []
      const column = bucket && quoted(bucket.field)
      // Parameters go in the order of the SQL text: the bucket's before the aggregates'.
      if (bucket) params.push(bucket.count - 1, bucket.fromMs, bucket.sizeMs)
      const selects = [
        ...groupBy.map((field) => queriedColumn(this.schema, field)),
        ...(bucket ? [`min(?, CAST((${column} - ?) / ? AS INTEGER)) AS ${quoted('bucket')}`] : []),
        ...operations.map(([name, op]) => `${this.operation(op, params)} AS ${quoted(name)}`),
      ]
      const names = new Set([...groupBy, ...(bucket ? ['bucket'] : []), ...operations.map(([name]) => name)])
      let where = whereSql(this.schema, query.where, params, query.or)
      if (bucket) {
        where += `${where ? ' AND' : ' WHERE'} ${column} >= ? AND ${column} <= ?`
        params.push(bucket.fromMs, bucket.fromMs + bucket.count * bucket.sizeMs)
      }
      const group = groups.length ? ` GROUP BY ${groups.join(', ')}` : ''
      const having = this.havingSql(query, params)
      const order = orderSql(query, (name) => {
        if (!names.has(name)) throw new Error(`cannot order by ${name}`)
        return quoted(name)
      })
      const sql = `SELECT ${selects.join(', ')} FROM ${this.table}${where}${group}${having}${order}${pageSql(query, params)}`
      return this.db.prepare(sql).all(...params).map((row) => {
        const out: Record<string, Value> = {}
        for (const field of groupBy) out[field] = decodeValue(this.schema, field, row[field]) as Value
        if (bucket) out.bucket = Number(row.bucket)
        for (const [name, op] of operations) {
          const field = 'min' in op ? op.min : 'max' in op ? op.max : undefined
          out[name] = (field ? decodeValue(this.schema, field, row[name]) : row[name]) as Value
        }
        return out
      })
    })
  }

  put(record: T): Promise<void> {
    return this.run(() => {
      const row = this.normalize(record as Row, this.fields)
      const rest = this.fields.filter((field) => !this.schema.key.includes(field))
      const conflict = rest.length
        ? `DO UPDATE SET ${rest.map((field) => `${quoted(field)} = excluded.${quoted(field)}`).join(', ')}`
        : 'DO NOTHING'
      this.db
        .prepare(`${this.insertSql()} ON CONFLICT (${this.schema.key.map(quoted).join(', ')}) ${conflict}`)
        .run(...this.values(row, this.fields))
    })
  }

  insert(record: T): Promise<boolean> {
    return this.run(() => {
      const row = this.normalize(record as Row, this.fields)
      const { changes } = this.db.prepare(`${this.insertSql()} ON CONFLICT DO NOTHING`).run(...this.values(row, this.fields))
      return Number(changes) > 0
    })
  }

  update(where: Where, patch: Partial<T>): Promise<number> {
    return this.run(() => {
      const changes = Object.entries(patch).filter(([, value]) => value !== undefined)
      for (const [field] of changes) {
        knownField(this.schema, field)
        if (this.schema.key.includes(field)) throw new Error(`key field ${field} cannot change`)
      }
      if (!changes.length) return this.count(where)
      const params: SQLInputValue[] = changes.map(([field, value]) => encode(this.schema, field, value))
      const set = changes.map(([field]) => `${quoted(field)} = ?`).join(', ')
      return this.changed(`UPDATE ${this.table} SET ${set}${whereSql(this.schema, where, params)}`, params)
    })
  }

  increment(where: Where, fields: Partial<Record<keyof T, number>>): Promise<number> {
    return this.run(() => {
      const entries = Object.entries(fields) as [string, number][]
      for (const [field] of entries) {
        if (!['integer', 'real'].includes(knownField(this.schema, field))) throw new Error(`${field} is not numeric`)
      }
      if (!entries.length) return this.count(where)
      const params: SQLInputValue[] = entries.map(([, by]) => by)
      const set = entries.map(([field]) => `${quoted(field)} = COALESCE(${quoted(field)}, 0) + ?`).join(', ')
      return this.changed(`UPDATE ${this.table} SET ${set}${whereSql(this.schema, where, params)}`, params)
    })
  }

  delete(where: Where): Promise<number> {
    return this.run(() => {
      const params: SQLInputValue[] = []
      return this.changed(`DELETE FROM ${this.table}${whereSql(this.schema, where, params)}`, params)
    })
  }

  private operation(op: AggregateOp, params: SQLInputValue[]): string {
    if ('count' in op) {
      const filter = filterSql(this.schema, op, params)
      return filter ? `COUNT(*) FILTER (WHERE ${filter})` : 'COUNT(*)'
    }
    if ('countDistinct' in op) return `COUNT(DISTINCT ${queriedColumn(this.schema, op.countDistinct)})`
    const [fn, field] = 'sum' in op ? ['SUM', op.sum] : 'min' in op ? ['MIN', op.min] : ['MAX', op.max]
    return `${fn}(${queriedColumn(this.schema, field)})`
  }

  /** Each comparison repeats its aggregate's expression, with its parameters. */
  private havingSql(query: Aggregation, params: SQLInputValue[]): string {
    const parts: string[] = []
    for (const [name, c] of havingConditions(query)) {
      const expression = () => this.operation(query.aggregate[name], params)
      const compare = (operator: string, value: Value | undefined) => {
        if (value === undefined) return
        const sql = expression()
        params.push(typeof value === 'boolean' ? Number(value) : value)
        parts.push(`${sql} ${operator} ?`)
      }
      compare('IS', c.eq)
      compare('IS NOT', c.ne)
      compare('>', c.gt)
      compare('>=', c.gte)
      compare('<', c.lt)
      compare('<=', c.lte)
      if (c.isNull !== undefined) parts.push(`${expression()} IS ${c.isNull ? '' : 'NOT '}NULL`)
    }
    return parts.length ? ` HAVING ${parts.join(' AND ')}` : ''
  }

  private insertSql(): string {
    return `INSERT INTO ${this.table} (${this.columns}) VALUES (${this.fields.map(() => '?').join(', ')})`
  }

  private values(row: Row, fields: string[]): SQLInputValue[] {
    return fields.map((field) => encode(this.schema, field, row[field]))
  }

  private changed(sql: string, params: SQLInputValue[]): number {
    return Number(this.db.prepare(sql).run(...params).changes)
  }

  private count(where: Where): number {
    const params: SQLInputValue[] = []
    const row = this.db.prepare(`SELECT COUNT(*) AS count FROM ${this.table}${whereSql(this.schema, where, params)}`).get(...params)
    return Number(row?.count)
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
