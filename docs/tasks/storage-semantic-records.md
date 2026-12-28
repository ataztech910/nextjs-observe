# Semantic sessions answer asynchronously (step 1 of the semantic move to `RecordStore`)

Asked: "переедут в адбстракцию а не супабазу" (step 4 of docs/STORAGE_ARCHITECTURE.md: modules become Contexts;
semantic data, after boards #265–#267).

## Why
The semantic data (recorded sessions, feedback, tasks, goals, task jobs) is in its own SQLite file (`--semantic-db`)
behind synchronous `node:sqlite` calls. An observer on Vercel next to the DigitalOcean one on the same database sees
none of the sessions the other recorded. Every `RecordStore` call is asynchronous, so first the API has to be: the
same way boards went (#265 async, then #266 on `RecordStore`).

## Design
- `SemanticStore` methods return a `Promise`: `append`, `recordedVisits`, `recordedApplications`, `recordedTraffic`,
  `list`, `sessionIndex`, `activity`, `goalEvidence`, `timeline`, `interactions`, `stateAt`, `read`. `parse` stays
  synchronous (no storage). Bodies keep their SQL; only `async` and `await` change.
- `SemanticFeedbackStore`: the checkpoint reader it gets is asynchronous, so `create` (the one method that reads a
  checkpoint) is too. Its other methods, `SemanticGoals` and `SemanticTaskJobs` stay as they are (step 2).
- Callers await: the collector routes, the overview, the board builder's `goalEvidence`, the demo sessions seed.

## Files
- `packages/next-observer/src/collector/semantic.ts` — the methods above are `async`
- `packages/next-observer/src/collector/semantic-feedback.ts` — asynchronous checkpoint reader, `create` is `async`
- `packages/next-observer/src/collector/server.ts` — awaits the semantic calls
- `packages/next-observer/src/boards/builder.ts` — `goalEvidence` returns a `Promise`, awaited
- `packages/next-observer/src/boards/sources.ts` — `recordedApplications` returns a `Promise`
- `packages/next-observer/src/debug/demo-sessions.ts` — `seedDemoSessions` is `async`
- `packages/next-observer/src/cli.ts` — awaits `seedDemoSessions`
- `packages/next-observer/test/semantic.test.ts` — awaits
- `packages/next-observer/test/semantic-sources.test.ts` — awaits
- `packages/next-observer/test/goal-traces.test.ts` — awaits `seedDemoSessions`
- `packages/next-observer/test/semantic-goals.test.ts` — awaits

## Out of scope
- Any storage change: the data stays in the `--semantic-db` file (steps 3–7).
- `SemanticGoals`, `SemanticTaskJobs` and the rest of `SemanticFeedbackStore` (step 2).

## Done when
- `npm test` and `npm run typecheck` pass in `packages/next-observer`, with no test changed beyond `await` (and
  `rejects.toThrow` where a call used to throw).
- Mutation check: `append` without `await` in the ingest route: the semantic HTTP test that posts an invalid
  checkpoint and expects 400 gets 201.
- e2e on the packed tarball: `--semantic-db` collector; a checkpoint posted, the session listed, its activity and
  latest checkpoint read; a stale one gets 409.
- `node scripts/scope/check-pr.mjs` passes.

## Later
- Step 1b (split off to keep this PR in budget): the test helpers that record sessions without `await` (they pass
  today only because the write inside `append` is still synchronous) await it: `analytics-api`, `board-builder`,
  `boards`, `conversion-agent`, `goal-report`, `goal-traces` tests.
- Step 2: `SemanticGoals`, `SemanticTaskJobs` and the rest of `SemanticFeedbackStore` asynchronous.
- Step 3: checkpoints, browsers and session sources on `RecordStore`, with the promoted fields of
  docs/STORAGE_ARCHITECTURE.md (probably two PRs: writes and reads, then the session index and the aggregates).
- Step 4: feedback and tasks on `RecordStore`.
- Step 5: goals on `RecordStore`.
- Step 6: task jobs on `RecordStore` (queue once, claim, finish by token).
- Step 7: the Client gives the semantic Contexts the chosen `RecordStore`; `--semantic-db` stays for no auth file.
- docs/STORAGE_ARCHITECTURE.md: "semantic (two PRs)" becomes the steps above.

Max lines: 340
Status: approved
