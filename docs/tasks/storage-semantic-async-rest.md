# Goals answer asynchronously (step 2a of the semantic move to `RecordStore`)

Asked: "переедут в адбстракцию а не супабазу" (step 4 of docs/STORAGE_ARCHITECTURE.md: modules become Contexts;
semantic data, after #268 and #269).

## Why
The goals of recorded visits (`SemanticGoals`) read and write the `--semantic-db` file through synchronous
`node:sqlite` calls. On `RecordStore` every call is asynchronous, so the API has to be first, as with the sessions
in #268.

## Design
- `SemanticGoals` methods return a `Promise`: `list`, `get`, `create`, `findOrCreate`, `update`, `archive`, `remove`,
  `sessions`, `conversions`, `detail`, `catalog`. `measure` stays synchronous (it counts visits already read). Bodies
  keep their SQL; only `async` and `await` change.
- Callers await: the analytics routes and the goal counts in the collector, the board sources (goal, funnel, trend,
  conversions blocks), the board builder's goal tools, the goal traces, the goal report for the AI agents, the demo
  goals seed.

## Files
- `packages/next-observer/src/collector/semantic-goals.ts` — the methods above are `async`
- `packages/next-observer/src/collector/server.ts` — awaits the goal calls
- `packages/next-observer/src/alerts/telegram.ts` — `evaluateGoals` awaits the goal sample
- `packages/next-observer/src/boards/sources.ts` — awaits the goal calls
- `packages/next-observer/src/boards/builder.ts` — awaits the goal calls
- `packages/next-observer/src/collector/goal-traces.ts` — awaits the goal calls
- `packages/next-observer/src/debug/goal-report.ts` — awaits the goal calls
- `packages/next-observer/src/debug/demo-sessions.ts` — awaits the demo goals
- `packages/next-observer/test/semantic-goals.test.ts` — awaits
- `packages/next-observer/test/goal-report.test.ts` — awaits
- `packages/next-observer/test/goal-traces.test.ts` — awaits
- `packages/next-observer/test/boards.test.ts` — awaits
- `packages/next-observer/test/board-builder.test.ts` — awaits
- `packages/next-observer/test/conversion-agent.test.ts` — awaits
- `packages/next-observer/test/analytics-api.test.ts` — awaits
- `packages/next-observer/e2e/external-storage.mjs` — awaits `append` and `goals.create` (an `.mjs`, so typecheck misses it)

## Out of scope
- Any storage change: goals stay in the `--semantic-db` file (step 5).
- `SemanticFeedbackStore` and `SemanticTaskJobs` (step 2b).

## Done when
- `npm test` and `npm run typecheck` pass in `packages/next-observer`, with no test changed beyond `await`, `async`
  and `rejects.toThrow` where a call used to throw.
- Mutation check: `goals.create` without `await` in the analytics route: a test that creates a goal over HTTP and
  reads it back fails.
- e2e on the packed tarball: `--demo --semantic-db` collector; `/api/analytics/goals` lists the four demo goals,
  `/api/analytics/conversions` and one goal's detail answer; a goal created, archived and deleted over HTTP.
- `node scripts/scope/check-pr.mjs` passes.

## Later
- Step 2b: `SemanticFeedbackStore` (the rest) and `SemanticTaskJobs` asynchronous.
- Steps 3–7 as in docs/tasks/storage-semantic-records.md.

Max lines: 320
Status: approved
