# n8n data no longer touches the observer's SQLite file

Asked: "переедут в адбстракцию а не супабазу" (step 4 of docs/STORAGE_ARCHITECTURE.md: modules become Contexts;
n8n part 3c, after #256).

## Why
Since #256 nothing reads the SQLite copy of the imported n8n runs. The sync still creates the `n8n_executions` table
and writes every page to it a second time, and `N8nSync`, `N8nFlowReport` and `N8nSettings` still take a SQLite
handle. This is the last n8n step: after it, all n8n data lives only in the chosen records database.

## Design
- `N8nSync` no longer creates the table, writes the copy after the commit or prunes it. The commit is only the
  `RecordStore` transaction.
- `monitoredSql` / `monitoredRows` (the JSON bridge for SQL) are removed.
- The `db` parameter goes from `N8nSync`, `N8nFlowReport` and `N8nSettings`. `OwnerAuthStore.n8nSettings(records)`
  stays, and its `N8nSettings` no longer gets the owner database.
- Tests drop the SQLite handles they only made for these classes, and the SQLite inserts in `flows-mcp`.
- An `n8n_executions` table in an old SQLite file is left as is (no live installs, no migration).

## Files
- `packages/next-observer/src/settings/n8n-sync.ts` — no SQLite table, copy, prune or JSON bridge; no `db`
- `packages/next-observer/src/settings/n8n-flow-report.ts` — no `db` parameter
- `packages/next-observer/src/settings/n8n.ts` — no `db` parameter; doc comment
- `packages/next-observer/src/auth/owner-store.ts` — `n8nSettings` passes no database
- `packages/next-observer/test/n8n-settings.test.ts` — no SQLite handle
- `packages/next-observer/test/n8n-sync.test.ts` — no SQLite handles
- `packages/next-observer/test/flows-mcp.test.ts` — no SQLite runs or handle for n8n
- `packages/next-observer/test/mqtt-run-link.test.ts` — no SQLite handles
- `packages/next-observer/test/n8n-run-detail.test.ts` — no SQLite handle
- `packages/next-observer/test/n8n-flow-report.test.ts` — no SQLite handle

## Out of scope
- Moving `n8nSettings` out of `OwnerAuthStore` (it no longer uses the owner database; that would touch `cli.ts`).
- Dropping the table from old SQLite files.
- MQTT, Telegram, alert rules, boards storage, semantic: their own PRs.

## Done when
- `npm test` and `npm run typecheck` pass in `packages/next-observer`.
- `grep -rn "n8n_executions\|monitoredSql\|DatabaseSync" src/settings/n8n*.ts` finds only the collection name in
  `n8n-sync.ts`.
- This is a removal with no new behaviour, so there is no new test or mutation. The compiler checks that no caller
  still passes a database.
- e2e on the packed tarball: two observers on one PostgreSQL and a fake n8n; only A imports.
  - The Flows report and history are the same on A and B.
  - Neither SQLite file has any `n8n_` table.
- `node scripts/scope/check-pr.mjs` passes.

## Later
- `n8nSettings` built in `cli.ts` instead of `OwnerAuthStore`.
- Fewer round trips on a remote database (a batch write for the sync, fewer chart queries).

Max lines: 220
Status: approved
