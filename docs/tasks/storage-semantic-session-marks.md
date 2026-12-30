# A session's browser and automation mark live on its checkpoints (step 3f1 of the semantic move to `RecordStore`)

Asked: "1" (search and the session list on `RecordStore` by extending the contract: `or`, a filtered count and
`having`; 3f is split into 3f1–3f4).

## Why
Which browser recorded a session, and whether an automated browser did, are kept in two SQL tables,
`semantic_session_browsers` and `semantic_session_sources`. Since #276 they are also written onto every checkpoint of
the session. Two copies are one too many: the checkpoints can carry them alone, and then the reads that join the two
tables need no join on `RecordStore`. The search of the session list (3f3) also needs the prompt as a plain field.

## Design
- `append` gives a new checkpoint the session's marks from its predecessor:
  - `browser`: the predecessor's, or else the one posted with it;
  - `automated`: the predecessor's, or else the one posted with it.
- When a mark arrives for the first time, it is also written onto the session's earlier checkpoints (one conditional
  update: those still without it). The first browser of a session wins, as today.
- The same checkpoint posted again with a mark the session lacks adds it the same way.
- A new field `prompt` on `session_checkpoints`: the interaction's prompt when it is text, else null. Nothing reads it
  yet (3f3).
- The two tables go. The SQL not moved yet reads the checkpoint's `browser` and `automated` columns instead:
  - the visits and the visits chart;
  - the session list's traffic filter and `source`;
  - the goal sessions.
- A file written by the build of #276 lacks the `prompt` column and has to be recreated (no migration: no live users).
- The answers stay exactly as today.

## Files
- `packages/next-observer/src/collector/semantic.ts` — the marks from the predecessor, `prompt`, the two tables go,
  the SQL reads the columns
- `packages/next-observer/src/collector/semantic-goals.ts` — the goal sessions read the columns
- `packages/next-observer/test/semantic-checkpoints-records.test.ts` — the marks: inherited, the first browser wins, a
  repost adds a missing mark; `prompt`

## Out of scope
- 3f2 the contract (`or`, filtered count, `having`), 3f3 and 3f4 the reads on `RecordStore`, 3g the Client.

## Done when
- `npm test` and `npm run typecheck` pass in `packages/next-observer`. The existing tests pass unchanged, among them
  the visits, browsers and automated traffic of the overview, the session list and the goals.
- The new tests:
  - a browser posted with checkpoint 2 is on 1–4, and a different browser posted with checkpoint 4 does not replace it;
  - an automation mark posted with checkpoint 3 is on all of them;
  - checkpoint 1 posted again with a browser, in a session without one, gives the session that browser;
  - `prompt` holds a text prompt and is null otherwise.
- Mutation check: a new checkpoint takes the posted browser before its predecessor's → the "first browser wins" test
  fails.
- e2e on the packed tarball, unchanged: `sem12.sh`, `feedback3c.sh`, `goals3d.sh`. The demo's goals keep their browsers
  (`browsers: 172` in the Paid detail). A fresh file has neither of the two tables.
- `node scripts/scope/check-pr.mjs` passes.

## Later
- 3f2–3f4, 3g as above.

Max lines: 200
Status: approved
