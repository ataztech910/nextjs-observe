# Goal definitions live in a RecordStore collection (step 3d of the semantic move to `RecordStore`)

Asked: "да" (the order of the semantic move: task jobs #273, feedback and tasks #274, then goals, checkpoints, the
Client).

## Why
The goal definitions (`SemanticGoals`: list, create, find-or-create, update, archive, delete) are raw `node:sqlite`
SQL on the `--semantic-db` file. As a Context of the `RecordStore` Strategy they can later go to the chosen database
with the rest of semantic. Today every check and its write run in one synchronous call. Without transactions (#273),
each of them needs its own rule.

## Design
- `SemanticGoals` becomes a Context: `constructor(store: RecordStore, sessions: DatabaseSync, now)` and `setStrategy`,
  with collections opened lazily as `Boards` does. The goal definitions move. `sessions`, `conversions`, `detail` and
  `catalog` still read the checkpoints with SQL on `sessions` (they move in 3f).
- A new collection `product_goals`: fields `id`, `app`, `updated`, `revision` and `goal` (json), indexed on `app`,
  `updated`. An older file's `semantic_goals` table is left unused (no migration: no live users).
- The rules without a transaction:
  - **update and archive**: save only over the `revision` they read, with `revision + 1`. If another change came
    first, read and apply again. So an update and an archive at the same time both hold. (`version` stays what it is:
    the version of the goal's conditions.)
  - **at most 200 goals per application**: insert, then count. If there are more than 200, take this one out again and
    answer 409. There are never more than 200. At the very edge, two creates at the same time may both be refused.
  - **find-or-create from the board chat**: insert, then look again for active goals with the same definition. If an
    older one exists (`createdAt`, then `id`), take this one out and return the older one with `created: false`. So
    two board turns at the same time get one goal.
  - **delete**: delete by id; nothing deleted → 404.
- The answers stay exactly as today. The routes, the board tools and the UI do not change.

## Files
- `packages/next-observer/src/collector/semantic-goals.ts` — goal definitions on `RecordStore`
- `packages/next-observer/src/collector/semantic.ts` — the store over its connection given to the goals
- `packages/next-observer/test/semantic-goals-records.test.ts` — new: the definitions on the memory store and on
  SQLite, the concurrent cases

## Out of scope
- Checkpoints and what reads them (`sessions`, `conversions`, `detail`, `catalog`: 3e–3f); the Client (3g).
- The goal rules and their validation, the routes, the board tools, the UI.

## Done when
- `npm test` and `npm run typecheck` pass in `packages/next-observer`. The existing goal tests (`semantic-goals`,
  `analytics-api`, `boards`, `board-builder`, `goal-traces`, `goal-report`, alerts) pass unchanged.
- The new tests, on both stores:
  - an update and an archive at the same time both hold;
  - two find-or-creates of one definition at the same time give one goal, `created` once;
  - two creates at the 199th goal leave at most 200;
  - two deletes at the same time give one 404.
- Mutation checks:
  - update without its `revision` condition → the "update and archive at the same time" test fails;
  - find-or-create without the second look → the "two find-or-creates" test fails.
- e2e on the packed tarball: `scratchpad/n8n-ctx/goals2a.sh` from #270 passes unchanged — four demo goals listed,
  conversions, a goal's detail, catalog, create, update, archive, restore, delete. After a restart on the same file
  the goals are still there.
- `node scripts/scope/check-pr.mjs` passes.

## Later
- 3e checkpoints (append and one session's reads), 3f session list and search, charts with `bucket`, goal sessions,
  3g the Client gives semantic the chosen `RecordStore`.

Max lines: 300
Status: approved
