# Feedback and tasks live in RecordStore collections (step 3c of the semantic move to `RecordStore`)

Asked: "да" (the order of the semantic move: task jobs #273, then feedback and tasks, goals, checkpoints, the Client).

## Why
Feedback on checkpoints and the development tasks made from it (`SemanticFeedbackStore`) are raw `node:sqlite` SQL
on the `--semantic-db` file. As a Context of the `RecordStore` Strategy they can later go to the chosen database with
the rest of semantic.

## Design
- `SemanticFeedbackStore` becomes a Context: `constructor(store: RecordStore, readCheckpoint, clarifier)` and
  `setStrategy`, with collections opened lazily as `Boards` does. `SemanticStore` gives it the store over its own
  connection (#273).
- Two new collections:
  - `product_feedback`: fields `id`, `app`, `session`, `checkpoint`, `created`, `version` and `feedback` (json). It is
    unique on `app`, `session`, `checkpoint`: one submission per feedback checkpoint.
  - `product_tasks`: fields `id`, `created`, `version` and `task` (json).
  - An older file's `semantic_feedback` and `semantic_tasks` tables are left unused (no migration: no live users).
- No transactions (see #273). Every change is one conditional write:
  - `create`: insert. On the unique conflict, the record already there is returned, as today: a retry returns its
    original record.
  - `consolidate`: insert by the task id (a hash of the feedback ids). If it exists, the stored task is returned.
  - `change` and `editTask`: read, check, then update where `version` is still the one read, with `version + 1`. If
    another change came first, read again and check again. So two answers at the same time give one answer and one
    409, and two approvals give the same approved feedback.
- The semantic SQL not moved yet reads the new tables on the same connection, with their plain columns:
  - the session list's feedback count (`app`, `session`);
  - the activity's feedback text (`json_extract` on the `feedback` json, by `app`, `session`, `checkpoint`).
- The answers stay exactly as today. The routes and the UI do not change.

## Files
- `packages/next-observer/src/collector/semantic-feedback.ts` — on `RecordStore`
- `packages/next-observer/src/collector/semantic.ts` — the store over its connection given to the feedback; the
  session list and the activity read the new tables
- `packages/next-observer/test/semantic-feedback-records.test.ts` — new: feedback and tasks on the memory store and on
  SQLite, the concurrent cases

## Out of scope
- Goals, checkpoints (steps 3d–3f), the Client (step 3g); the routes, the UI, the clarifier.

## Done when
- `npm test` and `npm run typecheck` pass in `packages/next-observer`. The existing feedback tests in
  `semantic.test.ts` and `semantic-remote.test.ts` pass unchanged.
- The new tests, on both stores:
  - two creates of the same checkpoint at the same time give one record;
  - two answers at the same time give one answer and one 409;
  - two approvals give one approved feedback;
  - two consolidations of the same feedback give one task;
  - an edit of an approved task is refused.
- Mutation check: `change` without its `version` condition → the "two answers at the same time" test fails (both are
  answered).
- e2e on the packed tarball:
  - `scratchpad/n8n-ctx/jobs3b.sh` passes unchanged: feedback, answer, approve, task, approve, job, restart;
  - the session list shows `feedbackCount: 1` for the session;
  - its activity shows the feedback's problem and expected text.
- `node scripts/scope/check-pr.mjs` passes.

## Later
- 3d goal definitions, 3e checkpoints (append and one session's reads), 3f session list and search, charts with
  `bucket`, goal sessions, 3g the Client gives semantic the chosen `RecordStore`.

Max lines: 300
Status: approved
