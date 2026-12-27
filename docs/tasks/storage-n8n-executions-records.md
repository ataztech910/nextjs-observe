# Imported n8n runs live in the chosen records database (sync, run detail, event lookup)

Asked: "переедут в адбстракцию а не супабазу" (step 4 of docs/STORAGE_ARCHITECTURE.md: modules become Contexts;
n8n part 3a, after #252–#254).

## Why
Since #254 the sync progress is shared, but each observer writes the imported runs to its own SQLite file, so on a
second observer (the Vercel acceptance test) runs are missing (finding 1 in #254). Part 3 moves `n8n_executions`
to `RecordStore`. It is about 450 changed lines, over the 400 limit, so it is split:
- **3a, this PR**: the sync writes and reads the runs in `RecordStore`; the page commit is one transaction with the
  runs again; run detail and the MQTT event lookup read `RecordStore`. Until 3b the sync also keeps writing the same
  rows to the SQLite table, because the Flows report and history still read it.
- 3b: the Flows report, totals, chart, p95 and history from `find` / `aggregate`; the SQLite table and the second
  write go.

## Design
- Collection `n8n_executions`, key `(connectionId, url, id)`, indexes `(connectionId, url, workflowId, occurredAt)`
  and `(occurredAt)`. Fields as the SQLite table, `pending` and `unavailable` as booleans, plus three derived at write
  time for 3b: `failed` (0/1), `completed` (0/1), `durationMs` (null unless completed with valid start and stop).
- Upsert: `insert`; false → `update` by key, and for a still pending run only `where pending` (as the SQL
  `WHERE pending = 1 OR excluded.pending = 0`).
- Commit (atomic place #8): connection, progress, failure events and runs in one `RecordStore` transaction; the
  SQLite copy is written after it commits (temporary, 3b removes it).
- Sync reads from `RecordStore`: pending runs to re-check, "already recorded as failed", the run count in `status`.
  Pruning deletes in both.
- `N8nFlowReport` gets the store (+ `setStrategy`, passed on by `N8nSettings`): `detail` uses `get`; `findByEvent`
  reads per connection the closest runs before and after the message time (`find` + `limit`) and merges them in code.
- Interim until 3b: the Flows report and history on an observer still show only the runs its own sync committed.

## Files
- `packages/next-observer/src/settings/n8n-sync.ts` — runs in `RecordStore`, one commit transaction, SQLite copy
- `packages/next-observer/src/settings/n8n-flow-report.ts` — store; `detail` and `findByEvent` from `RecordStore`
- `packages/next-observer/src/settings/n8n.ts` — passes the store to the report
- `packages/next-observer/test/n8n-sync.test.ts` — runs read from the store; new: a run imported through one observer opens in another's run detail; a finished run stays finished
- `packages/next-observer/test/n8n-run-detail.test.ts` — runs inserted through the collection
- `packages/next-observer/test/mqtt-run-link.test.ts` — runs inserted through the collection
- `packages/next-observer/test/flows-mcp.test.ts` — runs inserted through the collection as well
- `packages/next-observer/test/n8n-flow-report.test.ts` — the report gets a store

## Out of scope
- The Flows report, totals, chart and history queries (3b).
- MQTT, Telegram, alert rules, boards storage, semantic: their own PRs.
- Any change to the n8n HTTP calls, the UI, or the API responses.

## Done when
- `npm test` and `npm run typecheck` pass in `packages/next-observer`.
- New tests: a run imported by one `N8nSettings` opens in the run detail of a second one on the same store, with
  another SQLite file; a finished run is not turned back to running by a stale page that still lists it as running.
- Mutation check: dropping the `RecordStore` run write fails the first new test; updating without the `pending`
  condition fails the second.
- e2e on the packed tarball, two observers on one PostgreSQL + a fake n8n: rows in
  `observer_records.n8n_executions` with the derived fields; run detail and the event lookup answer on both
  observers for a run only one of them imported.
- `node scripts/scope/check-pr.mjs` passes.

## Later
- 3b: the Flows report and history from `RecordStore`, the SQLite table and copy removed.
- README: which data still lives in local files until step 4 is done.

Max lines: 360
Status: approved
