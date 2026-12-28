# Feedback, tasks and task jobs answer asynchronously (step 2b of the semantic move to `RecordStore`)

Asked: "переедут в адбстракцию а не супабазу" (step 4 of docs/STORAGE_ARCHITECTURE.md: modules become Contexts;
semantic data, after #268–#270).

## Why
Feedback on a checkpoint, the development tasks made from it (`SemanticFeedbackStore`) and the worker jobs for those
tasks (`SemanticTaskJobs`) still read and write the `--semantic-db` file through synchronous `node:sqlite` calls. On
`RecordStore` every call is asynchronous, so the API has to change first, as with the sessions (#268) and the goals
(#270). After this step every public semantic method is asynchronous.

## Design
- `SemanticFeedbackStore`: `feedback`, `feedbackItem`, `task`, `tasks`, `change`, `consolidate` and `editTask` return a
  `Promise` (`create` already does). Bodies keep their SQL. A read and the write it guards stay inside one synchronous
  call, as in #270.
- `SemanticTaskJobs`: `list`, `enqueue`, `claim` and `finish` return a `Promise`. Each one is still one SQL statement
  (plus the lease expiry), so two workers cannot claim the same job.
- `server.ts` awaits them in the feedback, tasks, task workflow and worker routes.
- New unit test for the job queue. It has none today, and the routes are only checked for a 200 on claim. The test
  covers:
  - enqueue needs an approved task of the same application;
  - claim hands out a job once, then `null`;
  - two claims at the same time get one job;
  - finish with a stale token is refused;
  - a failed job can be queued again;
  - over HTTP: `POST /api/semantic/worker/claim` on an empty queue answers `null`, then hands out the job after
    enqueue.

## Files
- `packages/next-observer/src/collector/semantic-feedback.ts` — the methods above are `async`
- `packages/next-observer/src/collector/semantic-task-jobs.ts` — the methods above are `async`
- `packages/next-observer/src/collector/server.ts` — awaits the feedback, task and job calls
- `packages/next-observer/test/semantic.test.ts` — awaits, `rejects.toThrow`
- `packages/next-observer/test/semantic-task-jobs.test.ts` — new: the job queue

## Out of scope
- Any storage change: everything stays in the `--semantic-db` file (step 3 and later).
- The task workflow UI and the worker itself.

## Done when
- `npm test` and `npm run typecheck` pass in `packages/next-observer`. The existing tests change only by `await`,
  `async` and `rejects.toThrow`.
- Mutation check 1: `claim` hands out a job twice (its `status = 'queued'` filter removed) → the new "once, then null"
  test fails.
- Mutation check 2: in the worker claim route, `jobs.claim` without `await` → the new HTTP test of an empty queue fails:
  claim must answer `null`, not a job.
- e2e on the packed tarball, `collector --semantic-db` with a task workflow configured:
  - feedback is posted on a feedback checkpoint, answered and approved;
  - the feedback becomes a task, and the task is approved;
  - a job is enqueued; the worker claims it and finishes it over HTTP;
  - `GET /workflow` shows the job as succeeded.
- `node scripts/scope/check-pr.mjs` passes.

## Later
- Steps 3–7 as in docs/tasks/storage-semantic-records.md (semantic on `RecordStore`; step 3 asks how to group by a time
  bucket).

Max lines: 200
Status: approved
