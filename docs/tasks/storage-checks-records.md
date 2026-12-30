# The Checks page's test settings go to the chosen database

Asked: "все данные в выбранную базу" (the one-database task, step 4: the last store outside the chosen database)

## Why
On the Checks page the owner imports tests, uploads Playwright files, pauses tests, changes their cron and removes
them. `CheckManagement` (`src/checks/management.ts`) keeps these settings in a JSON file next to the trace database
(`<trace-db>.checks.json`), or in `.next-observer-checks.json` in the application root without one. With PostgreSQL
chosen, this is the one store that still stays on the observer's disk: a second observer on the same database (the
Vercel acceptance) does not see the tests, and a redeploy loses them.

## Design
- `CheckManagement` keeps the entries in a `RecordStore` collection `check_settings`: key `name`; fields `name` text,
  `spec` json, `uploadedSource` text, `paused` boolean, `removed` boolean, `cron` text, `position` integer (added while coding: the tests keep the order they were added in,
  as in the JSON file). The validation, the merge with
  `observe.checks` and all messages stay as they are.
- `CheckManagement.open(store, root, uploadsEnabled)` reads the entries; `load()` reads them again, and `loadChecks` in
  `cli.ts` calls it before each `checks(project)`, so a reload of `observe.checks.*` also picks up what another observer
  on the same database changed.
- `change()` becomes async and does read, check and write in one `transaction`, from the entries in the store, not from
  the copy in memory: two observers on one database never lose each other's change. It writes only the entries that
  changed (put) or went away (delete).
- The Client gives it the same `RecordStore` the boards get: the chosen database when there is one (owner
  authentication), otherwise the trace file, otherwise memory. Without a trace database the settings are lost on
  restart, like the boards. No JSON file is read or written any more (no users to
  migrate).
- `server.ts`: `manage` returns a promise and the handler awaits it.

## Files
- `docs/STORAGE_ARCHITECTURE.md` — `check_settings` in the collections table and step 4
- `packages/next-observer/README.md` — where the test settings are kept
- `packages/next-observer/src/checks/management.ts` — entries in the collection; `open`, `load`, async `change` in a transaction
- `packages/next-observer/src/cli.ts` — the RecordStore given to `CheckManagement`; `load()` in `loadChecks`; awaited `change`
- `packages/next-observer/src/collector/server.ts` — `manage` awaited
- `packages/next-observer/test/check-management.test.ts` — the tests on a RecordStore; two managements on one store keep both changes

## Out of scope
- The checks runner on another observer does not pick up a change until its next reload or restart (no notification
  between observers).
- The SQLite auth file `traces.sqlite.auth.sqlite` that `start` still creates on PostgreSQL: a separate step.
- `collector` cannot enable semantic on PostgreSQL.

## Done when
- `npm test` and `npm run typecheck` pass; the check-management tests run on SQLite (`SqliteRecordStore` on a temp file)
  and keep their assertions; a new test: two `CheckManagement`s on one store, each makes a change, both changes are there.
- Mutation: `change()` works from the entries in memory instead of the store → the new test fails.
- e2e on the packed tarball, `start` on the disposable test PostgreSQL: import a test and pause it on the Checks API,
  restart: both are still there; they are rows of `observer_records.check_settings`; no `*.checks.json` in the data
  directory. The same on SQLite with `collector --trace-db`: kept across a restart, in the trace file.

## Later
- The SQLite auth file on PostgreSQL.
- Step 5: serverless for Vercel.

Max lines: 220
Status: approved
