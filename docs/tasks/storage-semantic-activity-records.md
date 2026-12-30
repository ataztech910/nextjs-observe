# A session's activity, its goal evidence and the goals' sessions are read from the checkpoints collection (step 3f4)

Asked: "да" to the order of the semantic move (3f1–3f4, then 3g).

## Why
After 3f3 three reads still run raw SQLite over the `--semantic-db` file:
- a session's activity (the Session page's timeline);
- a session's goal evidence (what a board may count);
- the sessions a goal report counts.
They pick fields out of the checkpoint body with `json_extract`, and the goal reports' signals (`goalSignalColumns`)
are SQL too. On Supabase there is no such file, so they must ask the collection. Then `SemanticGoals` no longer needs a
`DatabaseSync`.

## Design
- **Goal signals** (`semantic-goal-signals.ts`): `goalSignalColumns` becomes the function `goalSignals(checkpoint)`
  → `{ promptSent, renderedReport }`, over the parsed body, with the same rules:
  - **prompt sent**: a text prompt with a character other than a space (SQLite's `trim` removes spaces only), and
    `interaction.output.part` missing, null, 0 or false;
  - **rendered report**: none when the interaction failed or the generated UI is generated, attempted or failed. The
    generated UI's `interactionId` when it is committed. Otherwise the id of the first studio report that:
    - isn't building (`data.building` missing, null, 0 or false);
    - has an object `data.spec`;
    - isn't hidden (`visible` not false).
- **Activity** (`SemanticStore.activity`):
  - one `find` per page: 50 checkpoints of the session by seq, with their bodies;
  - feedback items through a new `SemanticFeedbackStore.onCheckpoints(app, session, ids)`, one `find` on
    `product_feedback`;
  - the kind and the summary are computed in JavaScript, in today's order. The texts are cut as today: 280 characters
    for the prompt and the reply, 200 for the rest, by code points as SQLite's `substr`.
  - A non-text `action.payload.label`, `spec.title` or `props.title` becomes text as SQLite does: a number as its
    digits, true/false as 1/0, an object as its JSON.
- **Goal evidence** (`SemanticStore.goalEvidence`): `find` calls for the same rows:
  - the latest 100;
  - the first 40 when there are more;
  - the focus checkpoint by id.
  Signals come from `goalSignals`.
- **Goal sessions** (`SemanticGoals.sessions`):
  - one `find`: `where` app, `automated: false`, `sessionStart` in [from, to), ordered by session and seq;
  - the events are built in JavaScript as today.
  - `SemanticGoals` gets the checkpoints collection from `SemanticStore` as a function instead of the `DatabaseSync`.
  - One change: a session's start is its first checkpoint's timestamp (`sessionStart`), not the smallest timestamp of
    its checkpoints. They differ only when a browser sends a later checkpoint with an earlier time.
- **Dead code removed:**
  - `SemanticFeedbackStore.ready()`;
  - the checkpoints table made ahead in the `SemanticStore` constructor;
  - `goalSignalColumns`.
  No SQL reads them any more.
- `SemanticStore` keeps its `DatabaseSync` only to give `SqliteRecordStore.over` the connection. That goes in 3g.

## Files
- `packages/next-observer/src/collector/semantic.ts` — activity and goal evidence on the collection; goals get the checkpoints
- `packages/next-observer/src/collector/semantic-goals.ts` — sessions on the collection, no `DatabaseSync`
- `packages/next-observer/src/collector/semantic-goal-signals.ts` — `goalSignals(checkpoint)` instead of the SQL
- `packages/next-observer/src/collector/semantic-feedback.ts` — `onCheckpoints(…)`, `ready()` removed
- `packages/next-observer/test/semantic-goals-records.test.ts` — the new constructor
- `packages/next-observer/test/semantic-checkpoints-records.test.ts` — tests:
  - every activity kind with its summary and `expected`, a second page;
  - the goal signals' edge cases: a prompt of spaces, a streamed part, a failed turn, a hidden or building report,
    a committed generated UI;
  - goal sessions: automated sessions left out, a session started before the window left out

## Out of scope
- The Client giving semantic the chosen `RecordStore` (3g).
- The goal reports' own computations (`resultOf`, `reachEvents`).

## Done when
- `npm test` and `npm run typecheck` pass in `packages/next-observer`. The existing tests of activity, boards, goals and
  conversions pass unchanged.
- Mutation checks:
  - a prompt of spaces counted as sent → the signals test fails;
  - `visible: false` reports counted → the signals test fails;
  - automated sessions not left out of goal sessions → the goal sessions test fails.
- e2e on the packed tarballs. The old and the new observer each serve a copy of one `--demo` file (plus a chat session,
  a feedback and an automated session posted over HTTP) and answer the same requests:
  - the activity of several sessions;
  - the goals' conversions and a goal's detail;
  - the answers are diffed.
  - sem12.sh, feedback3c.sh and goals3d.sh print what they printed before.
- `node scripts/scope/check-pr.mjs` passes.

## Later
- 3g: the Client gives semantic the chosen `RecordStore`; `DatabaseSync` leaves `SemanticStore`.

Max lines: 380
Status: approved
