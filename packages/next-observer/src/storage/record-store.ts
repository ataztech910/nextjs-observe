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

export interface Query {
  where?: Where
  /** Nulls come first ascending and last descending. */
  orderBy?: [field: string, direction: 'asc' | 'desc'][]
  limit?: number
  offset?: number
}

export type FieldType = 'text' | 'integer' | 'real' | 'boolean' | 'json'

export interface CollectionSchema {
  /** The primary key fields; they never change. */
  key: string[]
  /** Every field of a record. A field not set is stored and returned as null. */
  fields: Record<string, FieldType>
  indexes?: string[][]
}

export interface Collection<T extends object> {
  get(key: Partial<T>): Promise<T | undefined>
  find(query?: Query): Promise<T[]>
  /** Inserts or replaces by key. */
  put(record: T): Promise<void>
}

export interface RecordStore {
  collection<T extends object>(name: string, schema: CollectionSchema): Promise<Collection<T>>
  /** Every later call throws. */
  close(): Promise<void>
}
