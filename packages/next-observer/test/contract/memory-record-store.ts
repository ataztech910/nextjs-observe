import {
  checkBucket,
  havingConditions,
  type AggregateOp,
  type Aggregation,
  type Collection,
  type CollectionSchema,
  type Condition,
  type Filter,
  type Query,
  type RecordStore,
  type Value,
  type Where,
} from '../../src/storage/record-store.js'

// The in-memory Concrete Strategy of `RecordStore`. It exists to prove the contract suite and is not offered to users.

type Row = Record<string, unknown>

class State {
  schemas = new Map<string, CollectionSchema>()
  rows = new Map<string, Map<string, Row>>()
  closed = false
  private tail: Promise<unknown> = Promise.resolve()

  /** Runs `work` after everything queued before it: each call outside a transaction, and each transaction whole. */
  queue<R>(work: () => R | Promise<R>): Promise<R> {
    const result = this.tail.then(work)
    this.tail = result.catch(() => undefined)
    return result
  }

  table(name: string): Map<string, Row> {
    if (this.closed) throw new Error('RecordStore is closed')
    let table = this.rows.get(name)
    if (!table) this.rows.set(name, (table = new Map()))
    return table
  }
}

export class MemoryRecordStore implements RecordStore {
  private constructor(
    private readonly state: State,
    private readonly inTransaction: boolean,
  ) {}

  static open(): MemoryRecordStore {
    return new MemoryRecordStore(new State(), false)
  }

  private run<R>(work: () => R): Promise<R> {
    return this.inTransaction ? Promise.resolve().then(work) : this.state.queue(work)
  }

  collection<T extends object>(name: string, schema: CollectionSchema): Promise<Collection<T>> {
    return this.run(() => {
      this.state.table(name)
      if (!this.state.schemas.has(name)) this.state.schemas.set(name, structuredClone(schema))
      return new MemoryCollection<T>(this.state.schemas.get(name)!, () => this.state.table(name), (work) => this.run(work))
    })
  }

  transaction<R>(work: (store: RecordStore) => Promise<R>): Promise<R> {
    if (this.inTransaction) return work(this)
    return this.state.queue(async () => {
      if (this.state.closed) throw new Error('RecordStore is closed')
      const snapshot = structuredClone(this.state.rows)
      try {
        return await work(new MemoryRecordStore(this.state, true))
      } catch (error) {
        this.state.rows = snapshot
        throw error
      }
    })
  }

  close(): Promise<void> {
    return this.state.queue(() => {
      this.state.closed = true
    })
  }
}

class MemoryCollection<T extends object> implements Collection<T> {
  constructor(
    private readonly schema: CollectionSchema,
    private readonly table: () => Map<string, Row>,
    private readonly run: <R>(work: () => R) => Promise<R>,
  ) {}

  get(key: Partial<T>): Promise<T | undefined> {
    return this.run(() => {
      const row = this.table().get(this.keyOf(key as Row))
      return row && (structuredClone(row) as T)
    })
  }

  find(query: Query = {}): Promise<T[]> {
    return this.run(() => {
      query.orderBy?.forEach(([field]) => this.queried(field))
      return page(this.select(query.where, query.or), query).map((row) => structuredClone(row) as T)
    })
  }

  aggregate(query: Aggregation): Promise<Record<string, Value>[]> {
    return this.run(() => {
      const { bucket } = query
      if (bucket) checkBucket(this.schema, bucket)
      const groupBy = query.groupBy ?? []
      groupBy.forEach((field) => this.queried(field))
      const having = havingConditions(query)
      const end = bucket && bucket.fromMs + bucket.count * bucket.sizeMs
      const bucketOf = (row: Row) => bucket && Math.min(bucket.count - 1, Math.floor(((row[bucket.field] as number) - bucket.fromMs) / bucket.sizeMs))
      const groups = new Map<string, Row[]>()
      for (const row of this.select(query.where, query.or)) {
        if (bucket) {
          const value = row[bucket.field] as number | null
          if (value === null || value < bucket.fromMs || value > end!) continue
        }
        const id = JSON.stringify([...groupBy.map((field) => row[field]), bucketOf(row)])
        groups.set(id, [...(groups.get(id) ?? []), row])
      }
      if (groupBy.length === 0 && !bucket && groups.size === 0) groups.set('[]', [])
      const result = [...groups.values()].map((group) => {
        const out: Row = {}
        for (const field of groupBy) out[field] = group[0][field]
        if (bucket) out.bucket = bucketOf(group[0])
        for (const [name, op] of Object.entries(query.aggregate)) out[name] = this.compute(op, group)
        return out
      })
      const kept = result.filter((row) => having.every(([name, condition]) => matches(row[name] as Value, condition)))
      return page(kept, query) as Record<string, Value>[]
    })
  }

  put(record: T): Promise<void> {
    return this.run(() => {
      const row = this.normalize(record as Row)
      const key = this.keyOf(row)
      if (this.clashes(row, key)) throw new Error('unique conflict')
      this.table().set(key, row)
    })
  }

  insert(record: T): Promise<boolean> {
    return this.run(() => {
      const row = this.normalize(record as Row)
      const key = this.keyOf(row)
      if (this.table().has(key) || this.clashes(row, key)) return false
      this.table().set(key, row)
      return true
    })
  }

  update(where: Where, patch: Partial<T>): Promise<number> {
    return this.run(() => {
      const changes = Object.entries(patch).filter(([, value]) => value !== undefined)
      for (const [field] of changes) {
        this.known(field)
        if (this.schema.key.includes(field)) throw new Error(`key field ${field} cannot change`)
      }
      const changed = this.select(where).map((row) => ({ ...row, ...structuredClone(Object.fromEntries(changes)) }))
      const after = new Map(this.table())
      for (const row of changed) after.set(this.keyOf(row), row)
      for (const row of changed) if (this.clashes(row, this.keyOf(row), after)) throw new Error('unique conflict')
      for (const row of changed) this.table().set(this.keyOf(row), row)
      return changed.length
    })
  }

  increment(where: Where, fields: Partial<Record<keyof T, number>>): Promise<number> {
    return this.run(() => {
      const entries = Object.entries(fields) as [string, number][]
      for (const [field] of entries) {
        if (!['integer', 'real'].includes(this.queried(field))) throw new Error(`${field} is not numeric`)
      }
      const matched = this.select(where)
      for (const row of matched) for (const [field, by] of entries) row[field] = ((row[field] as number | null) ?? 0) + by
      return matched.length
    })
  }

  delete(where: Where): Promise<number> {
    return this.run(() => {
      const matched = this.select(where)
      for (const row of matched) this.table().delete(this.keyOf(row))
      return matched.length
    })
  }

  private known(field: string): string {
    const type = this.schema.fields[field]
    if (!type) throw new Error(`unknown field ${field}`)
    return type
  }

  /** A field that may be filtered, sorted or grouped on: known and not `json`. */
  private queried(field: string): string {
    const type = this.known(field)
    if (type === 'json') throw new Error(`json field ${field} cannot be queried`)
    return type
  }

  private select(where: Where = {}, or?: Where[]): Row[] {
    return [...this.table().values()].filter(this.test({ where, or }))
  }

  /** Whether a row matches a `Filter`; checks its fields first. */
  private test({ where = {}, or }: Filter): (row: Row) => boolean {
    const conditions = Object.entries(where)
    conditions.forEach(([field]) => this.queried(field))
    const any = or?.map((item) => this.test({ where: item }))
    return (row) =>
      conditions.every(([field, condition]) => matches(row[field] as Value, condition)) &&
      (any === undefined || any.some((test) => test(row)))
  }

  private normalize(record: Row): Row {
    Object.keys(record).forEach((field) => this.known(field))
    return Object.fromEntries(Object.keys(this.schema.fields).map((field) => [field, structuredClone(record[field] ?? null)]))
  }

  private keyOf(record: Row): string {
    return JSON.stringify(
      this.schema.key.map((field) => {
        if (record[field] === undefined || record[field] === null) throw new Error(`key field ${field} is missing`)
        return record[field]
      }),
    )
  }

  private clashes(row: Row, key: string, table = this.table()): boolean {
    return (this.schema.unique ?? []).some(
      (fields) =>
        fields.every((field) => row[field] !== null) &&
        [...table].some(([other, existing]) => other !== key && fields.every((field) => existing[field] === row[field])),
    )
  }

  private compute(op: AggregateOp, group: Row[]): Value {
    if ('count' in op) return group.filter(this.test(op)).length
    const field = 'sum' in op ? op.sum : 'min' in op ? op.min : 'max' in op ? op.max : op.countDistinct
    this.queried(field)
    const values = group.map((row) => row[field] as Value).filter((value) => value !== null)
    if ('countDistinct' in op) return new Set(values).size
    if (values.length === 0) return null
    if ('sum' in op) return values.reduce<number>((sum, value) => sum + (value as number), 0)
    const sorted = values.sort(compare)
    return 'min' in op ? sorted[0] : sorted[sorted.length - 1]
  }
}

function matches(value: Value, condition: Condition): boolean {
  if (condition === null || typeof condition !== 'object') return value === condition
  const c = condition
  const n = typeof value === 'number' ? value : undefined
  return (
    (c.eq === undefined || value === c.eq) &&
    (c.ne === undefined || value !== c.ne) &&
    (c.gt === undefined || (n !== undefined && n > c.gt)) &&
    (c.gte === undefined || (n !== undefined && n >= c.gte)) &&
    (c.lt === undefined || (n !== undefined && n < c.lt)) &&
    (c.lte === undefined || (n !== undefined && n <= c.lte)) &&
    (c.in === undefined || c.in.includes(value)) &&
    (c.isNull === undefined || (value === null) === c.isNull) &&
    (c.contains === undefined ||
      (typeof value === 'string' && value.toLowerCase().includes(c.contains.toLowerCase())))
  )
}

function compare(a: Value, b: Value): number {
  if (a === b) return 0
  if (a === null) return -1
  if (b === null) return 1
  return (a as number) < (b as number) ? -1 : 1
}

function page<R extends Row>(rows: R[], query: Query): R[] {
  const order = query.orderBy ?? []
  const sorted = [...rows].sort((a, b) => {
    for (const [field, direction] of order) {
      const result = compare(a[field] as Value, b[field] as Value)
      if (result !== 0) return direction === 'asc' ? result : -result
    }
    return 0
  })
  const start = query.offset ?? 0
  return sorted.slice(start, query.limit === undefined ? undefined : start + query.limit)
}
