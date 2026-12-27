# n8n sync progress and failure events live in the chosen records database

Asked: "переедут в адбстракцию а не супабазу" (step 4 of docs/STORAGE_ARCHITECTURE.md: modules become Contexts;
n8n part 2, after #252 and #253).

## Why
Two observers on one database (the Vercel acceptance test) share the n8n connections since #253, but each keeps its
own sync progress and failure events in its SQLite file: both import every page and both can queue the same failure.
After this PR `n8n_sync_progress` and `n8n_failure_events` are `RecordStore` collections, and the page commit
(atomic place #8) is one `RecordStore` transaction that also re-checks the connection, so a page is committed once
across observers. The executions stay in the SQLite file until part 3.

## Design
- `N8nSync(db, store: RecordStore, connections, request, now)` + `setStrategy(store)`; `N8nSettings.setStrategy`
  passes the store on. `N8nConnections` takes an optional store, so the check inside a transaction reads the
  connections through the transaction's store.
- Collections (fields as the SQLite tables today):
  - `n8n_sync_progress`, key `(connectionId, url, workflowId)`.
  - `n8n_failure_events`, key `(sourceId, url, runId)`, index `failedAt`.
- Jobs, status and failure delivery load the progress / events with `find` and join them with the loaded connections
  in code (both sides are one row per monitored workflow or a day of failures). `status` becomes async.
- Commit (atomic place #8): `transaction` → connection unchanged and progress `dueAt`/`cursor` unchanged → insert the
  new failure events and `put` the progress; only after that transaction commits are the executions written to SQLite.
  Trade-off until part 3: if that SQLite write fails, the page's executions are missing until the next scan re-reads
  the last day (its 1-day overlap); a failed run read again may queue its failure event again, and the Telegram alert
  is deduplicated by run.
- Pruning: `delete` failure events older than a day.

## Files
- `packages/next-observer/src/settings/n8n-sync.ts` — progress and failure events through `RecordStore`, transactional commit
- `packages/next-observer/src/settings/n8n.ts` — passes the store to the sync; `connections(project, store)`; awaits `status`
- `packages/next-observer/src/settings/n8n-types.ts` — `N8nConnections` takes an optional store
- `packages/next-observer/test/n8n-sync.test.ts` — progress read from the store; new: a page is dropped when another worker advanced the progress meanwhile
- `packages/next-observer/test/n8n-flow-report.test.ts` — `N8nSync` gets a store
- `packages/next-observer/test/n8n-run-detail.test.ts` — `N8nSync` gets a store
- `packages/next-observer/test/mqtt-run-link.test.ts` — `N8nSync` gets a store

## Out of scope
- `n8n_executions` and the Flows report (part 3).
- MQTT, Telegram, alert rules, boards storage, semantic: their own PRs.
- Any change to the n8n HTTP calls, the UI, or the API responses.

## Done when
- `npm test` and `npm run typecheck` pass in `packages/next-observer`.
- New test: progress advanced by another worker while a page is fetched → that page is not committed.
- Mutation check: dropping the progress check, and dropping the connection check, inside the transaction each fail a
  test.
- e2e on the packed tarball, two observers on one PostgreSQL + a fake n8n: rows in
  `observer_records.n8n_sync_progress`, none of the two tables in the SQLite files; a failed run that appears after
  the first sync is queued once in `observer_records.n8n_failure_events`; Flows shows the run on both.
- `node scripts/scope/check-pr.mjs` passes.

## Later
- Part 3: `n8n_executions` to `RecordStore`, report from `find`/`aggregate`, p95 in code; the commit becomes one
  transaction again.
- README: which data still lives in local files until step 4 is done.

Max lines: 300
Status: approved
