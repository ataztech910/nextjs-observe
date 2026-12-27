# The SQL of the PostgreSQL `RecordStore`: names, conditions, order, pages and values, as pure functions

Asked: "дальше тестами оборачиваем стратегию затем адаптеры пишем". Step 2 of the order of work in
`docs/STORAGE_ARCHITECTURE.md`, PR 2c-1. Split like SQLite (#242 the SQL, #243/#244 the store) so each PR stays under
its budget: 2c-1 the SQL, 2c-2 `PostgresRecordStore` with the contract suite.

## Why

The PostgreSQL Concrete Strategy (Supabase is PostgreSQL, the acceptance test) must turn every `Where`, `Query` and
`CollectionSchema` into PostgreSQL without injection and with the contract's semantics. Its own module, not a dialect
switch inside `sqlite-sql.ts`: the two databases differ in placeholders, null comparison, types and the text search,
and each Concrete Strategy stays independent (a MongoDB one shares nothing).

## Files

- `packages/next-observer/src/storage/postgres-sql.ts`: new. Pure functions, no database:
  - `quoted(name)` as in SQLite (`^[A-Za-z_][A-Za-z0-9_]*$`); tables live in the schema `observer_records`
    (`observer_auth` and `observer_telemetry` are the other two strategies);
  - `tableSql(name, schema)`: `CREATE TABLE IF NOT EXISTS observer_records."name"` with `text`, `bigint` for
    `integer`, `double precision` for `real`, `boolean`, `jsonb` for `json`; key columns `NOT NULL`, the primary key,
    `CREATE UNIQUE INDEX` / `CREATE INDEX IF NOT EXISTS` per set;
  - `knownField`, `queriedColumn` (unknown fields throw; `json` fields cannot be queried);
  - `whereSql(schema, where, params)`: placeholders `$1, $2, …` from the length of `params`; `eq` as `= $n` (an
    index can serve it) or `IS NULL` for null; `ne` as `IS DISTINCT FROM $n` (so it matches null) or `IS NOT NULL`;
    `>`, `>=`, `<`, `<=`, `= ANY($n)` (null in the list adds `IS NULL`), `IS [NOT] NULL`,
    `strpos(lower(f), lower($n)) > 0` (literal, no `LIKE` wildcards);
  - `orderSql(query, column)`: `ASC NULLS FIRST` / `DESC NULLS LAST`, other directions throw;
  - `pageSql(query, params)`: `LIMIT $n OFFSET $m` (`LIMIT ALL` for no limit);
  - `encode`, `decodeValue`, `decodeRow`: `json` sent as JSON text; `integer` read back with `Number` (PostgreSQL
    returns `bigint` as a string); unset → null.
- `packages/next-observer/test/postgres-sql.test.ts`: new. Pins the generated SQL and parameters of each function,
  the refused names and fields, and the value round trip.

## Out of scope

- `PostgresRecordStore` and the contract suite on PostgreSQL (2c-2: pool, a transaction-level advisory lock for
  serializable transactions, an advisory lock around the DDL). `sqlite-sql.ts` is not changed. Nothing imports this
  module yet.

## Done when

- `npx vitest run test/postgres-sql.test.ts` passes; `npm test` and `npm run typecheck` pass.
- Mutation checks, each must fail the test: `ne` as `<>`; `contains` with `LIKE`; `NULLS FIRST` dropped; a name with
  a quote accepted; `integer` decoded without `Number`.
- Scope check passes.

## Later

- 2c-2: `PostgresRecordStore` on these functions, passing the 11 contract tests against `postgres:17-alpine`.
- Step 3: the Client and the variables.

Max lines: 300
Status: approved
