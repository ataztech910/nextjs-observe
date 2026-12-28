# Checkpoints live in a RecordStore collection (step 3e of the semantic move to `RecordStore`)

Asked: "да" (the order of the semantic move: task jobs #273, feedback and tasks #274, goals #275, then checkpoints, the
Client).

## Why
The recorded checkpoints of each session are raw `node:sqlite` SQL on the `--semantic-db` file. They are the last
and largest semantic table. This step moves the table itself, the write (`append`) and the reads of one session.
The aggregates over many sessions move in 3f.

## Design
- **A new collection `session_checkpoints`**, written by `SemanticStore` through the store over its connection (#273).
  - The key is `app`, `session`, `seq`, and the set `app`, `session`, `id` is unique.
  - Fields:
    - `timestamp`;
    - `body`: the checkpoint exactly as posted, as text, so a retry is compared byte for byte as today;
    - `sessionStart`: the first checkpoint's timestamp;
    - `browser` and `automated`: the session's, as below;
    - fields promoted from the body for the reads: `route`, `interaction` (has one) and `components` (how many).
  - Indexed on `timestamp` and on `app`, `sessionStart`.
  - An older file's `semantic_checkpoints` table is left unused (no migration: no live users).
- **`append` without a transaction** (#273):
  1. The predecessor is checked by key: sequence 1 needs `previousId: null`, and sequence n needs checkpoint n−1 with
     that id.
  2. Then `insert`. The key and the unique id make a second writer of the same place fail. On a conflict the stored
     checkpoint with the same id decides, as today:
     - same body → the same answer;
     - another body → 409;
     - none → 409 stale.
  3. The session's browser and automated mark stay in their tables (`semantic_session_browsers` and
     `semantic_session_sources`, still SQL until 3f), first one wins as today. They are written onto the session's
     checkpoints too, including earlier ones that lacked them, so 3f can count browsers by time bucket without a join.
- **Reads of one session move to the collection:** `read`, `stateAt`, `timeline` and `interactions`.
- **SQL that has not moved yet** reads the new table on the same connection. The column names stay `app`, `session`,
  `seq`, `id`, `timestamp` and `body`, so only the table name changes. This covers:
  - the session list and search, the visits and the visits chart;
  - `activity` and `goalEvidence`;
  - the goal sessions and the catalog.
- The answers stay exactly as today. The routes and the UI do not change.

## Files
- `packages/next-observer/src/collector/semantic.ts` — the collection, `append` and one session's reads on it; the
  other SQL reads the new table
- `packages/next-observer/src/collector/semantic-goals.ts` — its SQL reads the new table
- `packages/next-observer/test/semantic-checkpoints-records.test.ts` — new: appends at the same time, the session's
  browser and automated mark on its checkpoints, the reads

## Out of scope
- 3f: the per-session browser and automated tables become a collection. Also in 3f: the visits, the visits chart
  (with `bucket`), the session list and search, `activity`, `goalEvidence`, the goal sessions and the catalog on
  `RecordStore`; `DatabaseSync` leaves `SemanticGoals`.
- 3g: the Client gives semantic the chosen `RecordStore`.
- The checkpoint schema and its validation, the routes, the UI, the APM agent.

## Done when
- `npm test` and `npm run typecheck` pass in `packages/next-observer`. The existing semantic tests (`semantic`,
  `semantic-remote`, `semantic-sources`, `semantic-goals`, goal traces, boards, analytics) pass unchanged.
- The new tests:
  - two different checkpoints for the same place at the same time → one is stored, the other gets 409;
  - the same checkpoint twice at the same time → both answered, one stored;
  - a 501st checkpoint → 413;
  - a browser that arrives with the second checkpoint is on the first one too;
  - `stateAt` finds the last state with components on the same route.
- Mutation check: `append` that ignores a failed insert → the "two different checkpoints for the same place" test
  fails (both answered as stored).
- e2e on the packed tarball, all passing unchanged:
  - `scratchpad/n8n-ctx/sem12.sh` from #268 (post, stale 409, invalid 400, list, activity, latest, summary, apps);
  - `feedback3c.sh` (feedback on a checkpoint, the session list's count, the activity);
  - `goals3d.sh` (the demo's 360 sessions counted by the goals, restarts).
- `node scripts/scope/check-pr.mjs` passes.

## Later
- 3f, 3g as above. Then step 5 (serverless for Vercel) and the acceptance on Supabase.

Max lines: 340
Status: approved
