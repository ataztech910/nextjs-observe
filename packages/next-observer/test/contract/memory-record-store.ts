import type { Collection, CollectionSchema, Condition, Query, RecordStore, Value, Where } from '../../src/storage/record-store.js'

// The in-memory Concrete Strategy of `RecordStore`. It exists to prove the contract suite and is not offered to users.

type Row = Record<string, unknown>

class State {
  schemas = new Map<string, CollectionSchema>()
  rows = new Map<string, Map<string, Row>>()
  closed = false
  private tail: Promise<unknown> = Promise.resolve()

  /** Runs `work` after every call queued before it. */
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
  private constructor(private readonly state: State) {}

  static open(): MemoryRecordStore {
    return new MemoryRecordStore(new State())
  }

  collection<T extends object>(name: string, schema: CollectionSchema): Promise<Collection<T>> {
    return this.state.queue(() => {
      this.state.table(name)
      if (!this.state.schemas.has(name)) this.state.schemas.set(name, structuredClone(schema))
      return new MemoryCollection<T>(this.state.schemas.get(name)!, () => this.state.table(name), (work) =>
        this.state.queue(work),
      )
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
      return page(this.select(query.where), query).map((row) => structuredClone(row) as T)
    })
  }

  put(record: T): Promise<void> {
    return this.run(() => {
      const row = this.normalize(record as Row)
      this.table().set(this.keyOf(row), row)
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

  private select(where: Where = {}): Row[] {
    const conditions = Object.entries(where)
    conditions.forEach(([field]) => this.queried(field))
    return [...this.table().values()].filter((row) =>
      conditions.every(([field, condition]) => matches(row[field] as Value, condition)),
    )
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
