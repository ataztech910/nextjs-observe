# The PostgreSQL Concrete Strategy of `RecordStore`, passing its contract suite

Asked: "дальше тестами оборачиваем стратегию затем адаптеры пишем". Step 2 of the order of work in
`docs/STORAGE_ARCHITECTURE.md`, PR 2c-2 (2c-1: its SQL, #245). The last Concrete Strategy of step 2.

## Why

Supabase is PostgreSQL, and the acceptance test is the observer on Vercel with all its data in Supabase. The modules'
settings and data need a PostgreSQL `RecordStore` that behaves exactly like the SQLite one: the same contract suite.

## Files

- `packages/next-observer/src/storage/postgres-record-store.ts`: new. `PostgresRecordStore.connect(url)` (a pool of 4,
  connection and statement timeouts, the URL checked like `PostgresOwnerData`) `implements RecordStore` with the SQL of
  `postgres-sql.ts`:
  - `collection` runs `tableSql` in one transaction under `pg_advisory_xact_lock(1280195315, 4)`, so instances that
    start together do not race on `CREATE SCHEMA` / `CREATE TABLE`;
  - `aggregate`: `COUNT`/`COUNT(DISTINCT)`/`SUM` come back from PostgreSQL as strings (`bigint`, `numeric`) and are
    returned as numbers; `MIN`/`MAX` decoded by the field type;
  - `put` = `INSERT … ON CONFLICT (key) DO UPDATE SET … = EXCLUDED…`; `insert` = `ON CONFLICT DO NOTHING`; `update`,
    `increment` (`COALESCE(f, 0) + $n`), `delete` return the row count; a unique conflict throws and changes nothing;
  - `transaction` on one pooled client under `pg_advisory_xact_lock(1280195315, 5)`: transactions on the database are
    serializable as the contract requires (the default READ COMMITTED would lose an update);
  - `close` ends the pool; every later call throws.
- `packages/next-observer/test/record-store-postgres.test.ts`: new. The contract suite on PostgreSQL, a fresh database
  per test, skipped without `OBSERVE_TEST_POSTGRES_URL`; plus one PostgreSQL-only test: five stores creating the same
  collection on one database at once all succeed.

## Out of scope

- The Client and the variables (step 3), any module (step 4). `PostgresOwnerData` and the telemetry storage keep their
  own pools for now.

## Done when

- The suite passes against a local `postgres:17-alpine` (`OBSERVE_TEST_POSTGRES_URL`); `npm test` and
  `npm run typecheck` pass.
- Mutation checks, each must fail: transactions without the lock (counter ends at +1); `insert` without
  `ON CONFLICT DO NOTHING`; `COUNT` not converted to a number; `collection` without its lock (the concurrent creation
  fails).
- Scope check passes.

## Later

- Step 3: the Client: `OBSERVE_STORAGE`, `OBSERVE_DATABASE_URL` and the per-strategy variables choose the Concrete
  Strategies; `OBSERVE_OWNER_STORE` and `OBSERVE_POSTGRES_URL` go.

Max lines: 300
Status: approved
