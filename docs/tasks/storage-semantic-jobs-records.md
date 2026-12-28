# Task jobs live in a RecordStore collection (step 3b of the semantic move to `RecordStore`)

Asked: "да" (the new order of the semantic move: one shared connection, leaf tables first — task jobs, feedback and
tasks, goals, checkpoints in two PRs, then the Client gives semantic the chosen `RecordStore`).

## Why
The worker job queue of the development tasks (`SemanticTaskJobs`) is raw `node:sqlite` SQL on the `--semantic-db`
file, so it can only ever live in SQLite. As a Context of the `RecordStore` Strategy it can later go to the chosen
database (PostgreSQL / Supabase) with the rest. No other semantic SQL joins the jobs table, so it can move first.

## Design
- `SqliteRecordStore.over(db)`: a store on a connection that is already open. `SemanticStore` makes one over its own
  `DatabaseSync`. Moved collections then live in the same file, on the same connection, so the semantic SQL not
  moved yet still sees them. Even `:memory:` works. Closing stays with `SemanticStore`.
- `SemanticTaskJobs` becomes a Context: `constructor(store: RecordStore)` and `setStrategy`, with collections opened
  lazily as `Boards` does.
  - It uses a new collection `semantic_jobs` with fields `id`, `task`, `app`, `action`, `target`, `status`, `created`,
    `leaseUntil`, `token` and `result` (json), unique on `task`, `action`, `target`. An older file's
    `semantic_task_jobs` table is left unused (no migration: no live users).
  - No transactions, because semantic SQL not moved yet must not run inside an open one. Every change is one
    conditional write:
    - lease expiry: update the `running` jobs whose `leaseUntil` is past;
    - enqueue: insert, or on the unique conflict re-queue only a `failed` job;
    - claim: find the oldest queued job, then update it where it is still `queued`; if another worker took it first,
      try the next;
    - finish: update where the `token` still holds.
  - The answers stay exactly as today. The routes and the UI do not change.
- The job queue tests run on the in-memory contract store and on SQLite. Two claims at the same time really
  interleave now (find, then update), so the "one job, one claim" test is meaningful.

## Files
- `packages/next-observer/src/storage/sqlite-record-store.ts` — `static over(db)`
- `packages/next-observer/src/collector/semantic-task-jobs.ts` — on `RecordStore`
- `packages/next-observer/src/collector/semantic.ts` — a store over its connection, given to the jobs
- `packages/next-observer/test/semantic-task-jobs.test.ts` — the queue tests on memory and on SQLite
- `packages/next-observer/test/record-store-sqlite.test.ts` — `over(db)` shares the connection with SQL outside it

## Out of scope
- Feedback, tasks, goals, checkpoints (steps 3c–3f); the Client choosing the database for semantic (step 3g).
- The worker (`src/tasks/worker.ts`), the routes and the UI.

## Done when
- `npm test` and `npm run typecheck` pass in `packages/next-observer`.
- Mutation check: claim without its `status: 'queued'` condition on the update → the "two claims at the same time get
  one job" test fails (both get the job).
- e2e on the packed tarball: `scratchpad/n8n-ctx/feedback2b.sh` from #271 passes unchanged — feedback, task, a job
  enqueued, claimed once, a stale token refused, finished, the workflow shows `succeeded`. Then the collector is
  restarted on the same `--semantic-db` file, and `GET /workflow` still shows the job.
- `node scripts/scope/check-pr.mjs` passes.

## Later
- 3c feedback and tasks, 3d goal definitions, 3e checkpoints (append and one session's reads), 3f session list and
  search, charts with `bucket`, goal sessions, 3g the Client gives semantic the chosen `RecordStore` and
  `DatabaseSync` goes.

Max lines: 260
Status: approved
