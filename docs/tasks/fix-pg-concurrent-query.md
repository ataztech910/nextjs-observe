# No overlapping statements on a PostgreSQL transaction's client

Asked: "любой" (the next step from the list: the pg concurrent-query deprecation)

## Why
The droplet observer (everything in PostgreSQL) logs at start:
`DeprecationWarning: Calling client.query() when the client is already executing a query is deprecated and will be
removed in pg@9.0`. Inside `RecordStore.transaction` every statement goes to one pg client, and several callers open
their collections with `Promise.all` there: `collections()` in `src/boards/store.ts`, the helpers in
`src/settings/n8n.ts` and `src/settings/n8n-sync.ts`. So statements overlap on that client. pg 8 still queues them;
pg 9 will not, and the transaction would break.

The fix is in the store, not in each caller: `PostgresRecordStore` runs the statements of a transaction one after
another (a promise chain on its client), so a caller may keep using `Promise.all`. Outside a transaction the pool is
used as now.

## Files
- `packages/next-observer/src/storage/postgres-record-store.ts` — statements on a transaction's client wait their turn
- `packages/next-observer/test/record-store-postgres.test.ts` — a transaction with `Promise.all` over collections and writes: no statement starts while another runs on the client

## Out of scope
- The callers' `Promise.all` (boards, n8n, n8n sync): they stay as they are.
- `postgres-storage.ts`, `postgres-metrics.ts`, `postgres-owner-data.ts`: their transactions already await each statement.
- Running the PostgreSQL tests in CI (they need `OBSERVE_TEST_POSTGRES_URL`).

## Done when
- The new test passes against a disposable PostgreSQL (`OBSERVE_TEST_POSTGRES_URL`). With the chain removed (the mutation check), it fails.
- `npm test` and `npm run typecheck` pass.
- e2e on the packed tarball with `OBSERVE_STORAGE=postgres` and `--trace-deprecation`: saving a board (the path that overlapped) prints no DeprecationWarning. With the previous release's tarball, the same run prints it.

## Later
- Step B: ingest keys created in Settings.
- The `/deploy` page TODO cards.
- Redis and BullMQ for Docker.

Max lines: 60
Status: approved
