# SQLite and PostgreSQL Concrete Strategies of `AuthStore`, passing its contract suite

Asked: "дальше тестами оборачиваем стратегию затем адаптеры пишем". Step 2 of the order of work in
`docs/STORAGE_ARCHITECTURE.md`, first PR: `AuthStore` (2b: SQLite `RecordStore`, 2c: PostgreSQL `RecordStore`).

## Why

The contract suite for `AuthStore` (#240) runs only on the in-memory Concrete Strategy. The real ones,
`SqliteOwnerData` and `PostgresOwnerData`, implement only `OwnerData` and have no assistant keys, so the keys cannot
move to PostgreSQL. After this PR both implement `AuthStore` and pass the same suite.

## Files

- `packages/next-observer/src/auth/owner-store.ts`: `SqliteOwnerData` exported and `implements AuthStore`; its tables
  (owner, sessions, installation and now `mcp_keys`) are created by a static `SqliteOwnerData.prepare(db)` that the
  `OwnerAuthStore` constructor calls instead of its inline SQL; the four key methods with the SQL `McpKeys` uses today
  (`addKey` inside the existing `BEGIN IMMEDIATE` transaction).
- `packages/next-observer/src/auth/postgres-owner-data.ts`: `implements AuthStore`; table `observer_auth.mcp_keys`
  in the schema; the four key methods; `addKey` in one transaction under `pg_advisory_xact_lock(1280195315, 3)`, so
  instances sharing the database never pass the limit; bigint columns returned as numbers.
- `packages/next-observer/test/auth-store-sqlite.test.ts`: new. The suite on `SqliteOwnerData` over `:memory:`.
- `packages/next-observer/test/auth-store-postgres.test.ts`: new. The suite on `PostgresOwnerData`, a fresh database
  per test; skipped without `OBSERVE_TEST_POSTGRES_URL` (as `owner-postgres.test.ts`).

## Out of scope

- `McpKeys` and the `/api/settings/mcp` endpoints still use their own SQLite table code; they become a Context of
  `AuthStore` in step 4. `OBSERVE_OWNER_STORE` and `OBSERVE_POSTGRES_URL` stay until step 3 (the Client). No renames.

## Done when

- Both suites pass: SQLite in `npm test`; PostgreSQL against a local `postgres:17-alpine` container
  (`OBSERVE_TEST_POSTGRES_URL`). `npm test` and `npm run typecheck` pass; `owner-auth` and `owner-postgres` tests
  still pass.
- Mutation checks, each must fail the suite: PostgreSQL `addKey` without the lock (limit passed under concurrency);
  SQLite `addKey` not removing expired keys; `keyProject` ignoring expiry.
- Scope check passes.

## Later

- 2b, 2c: SQLite and PostgreSQL `RecordStore`. Step 3: the Client and the variables. Step 4: `McpKeys` as a Context.

Max lines: 250
Status: approved
