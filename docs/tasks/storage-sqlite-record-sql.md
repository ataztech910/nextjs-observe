# The SQL of the SQLite `RecordStore`: names, conditions, order, pages and values, as pure functions

Asked: "дальше тестами оборачиваем стратегию затем адаптеры пишем". Step 2 of the order of work in
`docs/STORAGE_ARCHITECTURE.md`, PR 2b-1. The SQLite `RecordStore` came out at 345 lines, over its 300-line spec;
the user: "просто доделай отдельным шагом". So 2b-1 is the SQL it builds, 2b-2 the store that runs it
(`docs/tasks/storage-sqlite-record-store.md`, next PR).

## Why

The SQLite Concrete Strategy must turn every `Where`, `Query` and `CollectionSchema` into SQL without injection and
with the contract's semantics (null handling, literal `contains`, nulls first ascending). Pinning that SQL in pure
functions keeps the store small and each part reviewable.

## Files

- `packages/next-observer/src/storage/sqlite-sql.ts`: new. Pure functions, no database:
  - `quoted(name)`: names must match `^[A-Za-z_][A-Za-z0-9_]*$`, else it throws;
  - `tableSql(name, schema)`: `CREATE TABLE IF NOT EXISTS` with the key columns `NOT NULL` and the primary key, one
    `CREATE UNIQUE INDEX` per `unique` set, one `CREATE INDEX` per `indexes` entry; `boolean` as `INTEGER`, `json` as
    `TEXT`;
  - `knownField`, `queriedColumn` (unknown fields throw; `json` fields cannot be queried);
  - `whereSql(schema, where, params)`: `IS ?` / `IS NOT ?`, `>`, `>=`, `<`, `<=`, `IN` (null in the list adds
    `IS NULL`), `IS [NOT] NULL`, `instr(lower(f), lower(?)) > 0`; values pushed to `params`;
  - `orderSql(query, column)`: `ASC NULLS FIRST` / `DESC NULLS LAST`, other directions throw;
  - `pageSql(query, params)`: `LIMIT ? OFFSET ?` (`-1` for no limit);
  - `encode`, `decodeValue`, `decodeRow`: `boolean` ↔ 0/1, `json` ↔ JSON text, unset → null.
- `packages/next-observer/test/sqlite-sql.test.ts`: new. Pins the generated SQL and parameters for each function,
  the refused names and fields, and the value round trip.

## Out of scope

- `SqliteRecordStore` itself and the contract suite on SQLite (2b-2). Nothing imports this module yet.

## Done when

- `npx vitest run test/sqlite-sql.test.ts` passes; `npm test` and `npm run typecheck` pass.
- Mutation checks, each must fail the test: `ne` as `!=`; `contains` with `LIKE`; `NULLS FIRST` dropped; a name with
  a quote accepted.
- Scope check passes.

## Later

- 2b-2: `SqliteRecordStore` on these functions, passing the 11 contract tests. 2c: PostgreSQL `RecordStore`.

Max lines: 300
Status: approved
