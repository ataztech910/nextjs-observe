// The `RecordStore` Strategy (docs/STORAGE_ARCHITECTURE.md): every observer record except authorization and
// telemetry. Contexts call it only through these interfaces; each database is one Concrete Strategy, and every
// Concrete Strategy passes the same contract suite (test/contract/records.ts).

export type Value = string | number | boolean | null

/**
 * A plain value means `eq`. `ne` also matches null fields. `gt`/`gte`/`lt`/`lte` match numbers only. `contains` is a
 * case-insensitive literal substring of a text field. Several operators in one condition must all hold.
 */
export type Condition =
  | Value
  | {
      eq?: Value
      ne?: Value
      gt?: number
      gte?: number
      lt?: number
      lte?: number
      in?: Value[]
      isNull?: boolean
      contains?: string
    }

/** Every field must match. Only plain fields can be queried: an unknown or `json` field is refused. */
export type Where = Record<string, Condition>

/** A record matches `where` and at least one of `or`; an empty `or` matches nothing. */
export interface Filter {
  where?: Where
  or?: Where[]
}

export interface Query extends Filter {
  /** Nulls come first ascending and last descending. */
  orderBy?: [field: string, direction: 'asc' | 'desc'][]
  limit?: number
  offset?: number
}

/**
 * Over no rows `count` and `countDistinct` are 0, the others null. Nulls are ignored. `count` with `where` or `or`
 * counts only the records of the group that match them.
 */
export type AggregateOp =
  | ({ count: true } & Filter)
  | { sum: string }
  | { min: string }
  | { max: string }
  | { countDistinct: string }

/**
 * Time buckets of a number field: only records with `fromMs <= field <= fromMs + count * sizeMs` count, and each one in
 * bucket `floor((field - fromMs) / sizeMs)`, the end of the window in the last bucket (`count - 1`).
 */
export interface Bucket {
  field: string
  fromMs: number
  sizeMs: number
  count: number
}

/**
 * Without `groupBy` or `bucket` the result is one row; `orderBy` may name a group field, `bucket` or an aggregate.
 * With `bucket` each row also carries `bucket`, the bucket's number; buckets without records are left out.
 * `having` keeps the rows whose aggregates, named by its keys, match; it applies before `orderBy` and the page.
 */
export interface Aggregation extends Query {
  groupBy?: string[]
  bucket?: Bucket
  aggregate: Record<string, AggregateOp>
  having?: Record<string, HavingCondition>
}

/** The `Condition` operators that compare an aggregate. */
export type HavingCondition = Value | Pick<Exclude<Condition, Value>, 'eq' | 'ne' | 'gt' | 'gte' | 'lt' | 'lte' | 'isNull'>

const HAVING_OPERATORS = new Set(['eq', 'ne', 'gt', 'gte', 'lt', 'lte', 'isNull'])

/** Refuses a `having` every Concrete Strategy would refuse; returns its conditions in the object form. */
export function havingConditions(query: Aggregation): [name: string, condition: Exclude<HavingCondition, Value>][] {
  return Object.entries(query.having ?? {}).map(([name, condition]) => {
    if (!Object.hasOwn(query.aggregate, name)) throw new Error(`having names no aggregate ${name}`)
    if (condition === null || typeof condition !== 'object') return [name, { eq: condition }]
    for (const operator of Object.keys(condition)) {
      if (!HAVING_OPERATORS.has(operator)) throw new Error(`having cannot use ${operator}`)
    }
    return [name, condition]
  })
}

/** Refuses a bucket every Concrete Strategy would refuse. */
export function checkBucket(schema: CollectionSchema, bucket: Bucket): void {
  const type = schema.fields[bucket.field]
  if (type !== 'integer' && type !== 'real') throw new Error(`bucket field ${bucket.field} is not a number field`)
  if ('bucket' in schema.fields) throw new Error('a collection with a field named bucket cannot be bucketed')
  if (!Number.isFinite(bucket.fromMs) || !(bucket.sizeMs > 0) || !Number.isFinite(bucket.sizeMs)) throw new Error('invalid bucket window')
  if (!Number.isSafeInteger(bucket.count) || bucket.count < 1) throw new Error('bucket count must be a positive integer')
}

export type FieldType = 'text' | 'integer' | 'real' | 'boolean' | 'json'

export interface CollectionSchema {
  /** The primary key fields; they never change. */
  key: string[]
  /** Every field of a record. A field not set is stored and returned as null. */
  fields: Record<string, FieldType>
  /** Field sets that no two records share; a set with a null field does not conflict. */
  unique?: string[][]
  indexes?: string[][]
}

export interface Collection<T extends object> {
  get(key: Partial<T>): Promise<T | undefined>
  find(query?: Query): Promise<T[]>
  aggregate(query: Aggregation): Promise<Record<string, Value>[]>
  /** Inserts or replaces by key; throws when another record has the same unique field set. */
  put(record: T): Promise<void>
  /** False, and nothing changes, when the key or a unique field set already exists. */
  insert(record: T): Promise<boolean>
  /** Changes the matching records; returns how many matched. Conditional writes use `where`. A key field throws. */
  update(where: Where, patch: Partial<T>): Promise<number>
  /** Adds to numeric fields of the matching records, atomically (null counts as 0); returns how many matched. */
  increment(where: Where, fields: Partial<Record<keyof T, number>>): Promise<number>
  delete(where: Where): Promise<number>
}

export interface RecordStore {
  collection<T extends object>(name: string, schema: CollectionSchema): Promise<Collection<T>>
  /**
   * All writes inside commit together or not at all. Transactions are serializable: two concurrent read-then-write
   * transactions never lose an update. Inside `work` use only the store it is given.
   */
  transaction<R>(work: (store: RecordStore) => Promise<R>): Promise<R>
  /** Every later call throws. */
  close(): Promise<void>
}
