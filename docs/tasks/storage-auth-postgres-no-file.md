# On PostgreSQL the owner store opens no SQLite file

Asked: "все данные в выбранную базу" (the one-database task; found in the e2e of #282 and #283)

## Why
With `OBSERVE_STORAGE=postgres`, `next-observer start` still creates `traces.sqlite.auth.sqlite` in the data
directory. `OwnerAuthStore` opens a SQLite file at the auth path and creates its tables, with one
`observer_installation` row, even when the owner, the sessions, the installation and the assistant keys live in
PostgreSQL (`observer_auth`). Nothing reads that file. It breaks "all data in the chosen database", and on Vercel,
where the disk is read-only, it would stop the start.

## Design
- `OwnerAuthStore`: when it is given PostgreSQL data, it opens no SQLite database and creates no file. Its `db` becomes
  optional; `close()` closes it only when there is one.
- SQLite (no `postgresUrl`) stays exactly as it is.

## Files
- `packages/next-observer/src/auth/owner-store.ts` — no SQLite file with PostgreSQL data
- `packages/next-observer/test/owner-postgres.test.ts` — new test: opened on a file path with `postgresUrl`, no file is created

## Out of scope
- `start` still creates the data directory itself (`mkdir`) on PostgreSQL: step 5 (serverless) decides about it.
- `collector` cannot enable semantic on PostgreSQL.

## Done when
- `npm test` and `npm run typecheck` pass; with `OBSERVE_TEST_POSTGRES_URL` set to the disposable test PostgreSQL, the
  new test passes; mutation (the file opened again) → it fails.
- e2e on the packed tarball, `start` on the test PostgreSQL with a data directory: sign in and activation work, and
  after a restart too; the data directory holds no file.

## Later
- Step 5: serverless for Vercel.

Max lines: 40
Status: approved
