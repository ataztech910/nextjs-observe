# The SQLite Concrete Strategy of `RecordStore`, passing its contract suite

Asked: "дальше тестами оборачиваем стратегию затем адаптеры пишем". Step 2 of the order of work in
`docs/STORAGE_ARCHITECTURE.md`, PR 2b-2 (2a: `AuthStore`, #241; 2b-1: its SQL, #242, "просто доделай отдельным
шагом"; 2c: PostgreSQL `RecordStore`).

## Why

`RecordStore` (#238, #239) has only the in-memory Concrete Strategy. The modules' settings and data cannot move onto
it until a real database implements it. SQLite is the default database, so it comes first.

## Files

- `packages/next-observer/src/storage/sqlite-record-store.ts`: new. `SqliteRecordStore.open(path)` (`:memory:` for
  tests) owns its `DatabaseSync` (WAL, busy timeout) and `implements RecordStore`, with the SQL of
  `sqlite-sql.ts` (#242): a collection is a table of the same name, names checked and quoted, values bound;
  - `aggregate` with `GROUP BY`, `COUNT(*)`, `SUM`, `MIN`, `MAX`, `COUNT(DISTINCT …)`;
  - `put` = `INSERT … ON CONFLICT (key) DO UPDATE`; `insert` = `ON CONFLICT DO NOTHING`; `update`, `increment`
    (`COALESCE(f, 0) + ?`), `delete` return the changed row count; a unique conflict throws and changes nothing;
  - `transaction` = `BEGIN IMMEDIATE` … `COMMIT` / `ROLLBACK`; calls of this store are queued so nothing else runs
    on the connection while a transaction is open (one connection cannot interleave transactions).
- `packages/next-observer/test/record-store-sqlite.test.ts`: new. The contract suite on `SqliteRecordStore` over
  `:memory:`.

## Out of scope

- PostgreSQL (2c). The Client and the variables (step 3). Moving any module onto it (step 4), including the choice of
  collection names: today's SQLite tables are not touched or read.

## Done when

- The suite passes on SQLite (11 tests, in `npm test`); `npm test` and `npm run typecheck` pass.
- Mutation checks, each must fail the suite: `insert` without `ON CONFLICT DO NOTHING` (throws instead of false); a
  transaction that does not roll back; calls not queued while a transaction is open; `put` without `ON CONFLICT`
  (a second put of a key throws). (`ne` and `contains` are pinned in #242.)
- Scope check passes.

## Later

- 2c: PostgreSQL `RecordStore`. Step 3: the Client and the variables.

Max lines: 300
Status: approved
