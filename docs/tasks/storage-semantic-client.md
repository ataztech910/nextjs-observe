# Semantic data goes to the database the owner chose (step 3g of the semantic move)

Asked: the one-database task: the owner picks one database (`OBSERVE_STORAGE`), all observer data goes there. The
acceptance is the observer on Vercel with Supabase, every piece of data in Supabase.

## Why
Semantic sessions, feedback, tasks, jobs and goals are `RecordStore` collections since 3b–3f4, but `SemanticStore`
still opens its own SQLite file (`--semantic-db`, or `semantic.sqlite` in the data directory). With
`OBSERVE_STORAGE=postgres` they stay in that file, not in Supabase.

## Design
- One database for all data: `OBSERVE_STORAGE` + `OBSERVE_DATABASE_URL`. The per-strategy settings
  (`OBSERVE_<AUTH|RECORDS|TELEMETRY>_STORAGE`) exist only because ClickHouse keeps telemetry only: telemetry may go to
  ClickHouse while the rest stays in the one database. Semantic data has no setting of its own: it is records.
  `docs/STORAGE_ARCHITECTURE.md` says so next to the settings.
- `SemanticStore` takes a path or a `RecordStore`.
  - A path opens its own SQLite store, as today, and `close()` closes it.
  - A `RecordStore` is the one the Client chose; closing it stays with its owner.
  - `DatabaseSync` leaves `semantic.ts`. `close()` becomes async.
- The Client (`cli.ts`): semantic is turned on as today, by `--semantic-db` or the data directory. Its data goes where
  the records go.
  - The records on PostgreSQL → `SemanticStore` gets that store; no semantic file is made.
  - The records on SQLite → the semantic file, as today.
- Startup errors, in the style of the storage settings:
  - `--semantic-db` given with records on PostgreSQL: the flag names a file the data would not go to;
  - semantic on with records on PostgreSQL but no owner authentication: there is no records store to keep it in.

## Files
- `docs/STORAGE_ARCHITECTURE.md` — why there are per-strategy settings (ClickHouse); semantic in step 4 as done (3b–3g)
- `packages/next-observer/src/collector/semantic.ts` — a path or a `RecordStore`; no `DatabaseSync`
- `packages/next-observer/src/cli.ts` — semantic gets the chosen store; the two errors
- `packages/next-observer/test/cli.test.ts` — the two errors
- `packages/next-observer/test/semantic-checkpoints-records.test.ts` — the whole `SemanticStore` on the in-memory
  store: append, session index, activity, goals

## Out of scope
- Serverless for Vercel (step 5); the acceptance on Supabase (step 6).
- Boards and settings without owner authentication.

## Done when
- `npm test` and `npm run typecheck` pass in `packages/next-observer`.
- Mutation check: `SemanticStore` given a `RecordStore` still opening a file → the in-memory test fails.
- e2e on the packed tarball with `OBSERVE_STORAGE=postgres` against the disposable test PostgreSQL, the data
  directory set, `--demo`:
  - checkpoints posted, the session list, the activity and the goals' conversions answer;
  - no `semantic.sqlite` in the data directory;
  - the semantic tables are in the `observer_records` schema;
  - after a restart the sessions and goals are still there.
  - sem12.sh, feedback3c.sh and goals3d.sh (SQLite) print what they printed before.
- `node scripts/scope/check-pr.mjs` passes.

## Later
- Step 5: serverless for Vercel. Step 6: the acceptance on Supabase (DigitalOcean, then Vercel). Step 7: Redis and
  BullMQ in the Docker version.

Max lines: 200
Status: approved
