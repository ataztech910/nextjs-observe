# n8n sync and Flows read connections from the n8n Context, not from a table join

Asked: "переедут в адбстракцию а не супабазу" (step 4 of docs/STORAGE_ARCHITECTURE.md: modules become Contexts,
one PR each; n8n holds four tables and ~900 lines, so it is split). The first draft of this PR came to ~500 changed
lines, over the 400 limit; as agreed ("доделай отдельным шагом") it is split again.

## Why
The owner connects an n8n instance in Settings → n8n. A second observer on the same `OBSERVE_DATABASE_URL` (the
Vercel acceptance test) must see that connection, so the connections move to `RecordStore`. `RecordStore` has no
joins, but today the sync and the Flows report join `n8n_connections` and its `selection` JSON in SQL. This PR moves
that join into code: both get the connections from `N8nSettings.connections()`. Nothing changes for the user yet;
the connections stay in the SQLite file until part 1b.

Parts:
1. **1a, this PR**: `N8nSettings.connections()`; sync and report read it; their APIs become async; callers await.
2. 1b: `N8nSettings` becomes a Context over `RecordStore` (`n8n_connections` + `n8n_workflows` instead of the
   `selection` JSON, atomic place #7 as one transaction, `setStrategy`), built by the Client (`cli.ts`).
3. 2: `n8n_sync_progress` and `n8n_failure_events` to `RecordStore`; the page commit (atomic place #8) becomes one
   `RecordStore` transaction again.
4. 3: `n8n_executions` to `RecordStore`; the report computes from `find`/`aggregate`, p95 in code.

## Design
- `N8nSettings.connections(project?)` returns the saved connections with their API key and selected workflows.
  `N8nSync` and `N8nFlowReport` take it as a constructor argument (`N8nConnections`).
- Where their SQLite queries joined `n8n_connections`/`json_each(selection)`, they read the loaded connections as one
  JSON parameter (`json_each(?)`, `monitoredSql`). This SQL goes away in parts 2–3.
- `sync.status` takes the loaded connection instead of an ID. `list`, `sources`, `report`, `history`, `metrics`,
  `trend`, `detail` become async; `FlowBoardQueries` follows.
- Trade-off until part 2: the sync checks that the job's connection is unchanged just before its SQLite commit, not
  inside the same transaction (in 1b the connection is in another store). A save that lands in between can commit one
  page fetched with the old settings; its rows carry the old URL or `historyDays`, which the queries already filter
  out.
- Callers await: collector routes, MCP tools, alert rules (sources loaded before the sync rule check), boards.

## Files
- `packages/next-observer/src/settings/n8n.ts` — `connections()`, async `list()`
- `packages/next-observer/src/settings/n8n-types.ts` — type of a loaded connection
- `packages/next-observer/src/settings/n8n-flow-types.ts` — `FlowBoardQueries` methods return promises
- `packages/next-observer/src/settings/n8n-sync.ts` — connections from the Context instead of the SQL join
- `packages/next-observer/src/settings/n8n-flow-report.ts` — connections from the Context instead of the SQL join
- `packages/next-observer/src/collector/server.ts` — awaits
- `packages/next-observer/src/mcp/server.ts` — awaits
- `packages/next-observer/src/boards/sources.ts` — awaits `sources()`, `metrics()`, `trend()`
- `packages/next-observer/src/boards/builder.ts` — awaits `sources()`
- `packages/next-observer/test/n8n-settings.test.ts` — awaits
- `packages/next-observer/test/n8n-sync.test.ts` — fixture; new: a page fetched before a save is not committed
- `packages/next-observer/test/n8n-flow-report.test.ts` — connections loader instead of table rows; source filter
- `packages/next-observer/test/n8n-run-detail.test.ts` — connections loader instead of table rows
- `packages/next-observer/test/mqtt-run-link.test.ts` — connections loader instead of table rows
- `packages/next-observer/test/board-builder.test.ts` — async fake

## Out of scope
- Moving any table to `RecordStore` (parts 1b, 2, 3).
- MQTT, Telegram, alert rules, boards storage, semantic: their own PRs.
- Any change to the n8n HTTP calls, the UI, or the API responses.

## Done when
- `npm test` and `npm run typecheck` pass in `packages/next-observer`.
- The report tests run without an `n8n_connections` table: the report reads only the loader.
- Mutation check: the sync committing a page without the connection check, and the report ignoring the `source`
  filter, each fail a test.
- e2e on the packed tarball with a fake n8n (no regression): connect n8n in Settings, the sync imports a run, Flows
  report, runs and run detail answer, MCP `list_flows` answers.
- `node scripts/scope/check-pr.mjs` passes.

## Later
- Parts 1b, 2 and 3 above (1b's code is drafted: the first version of this PR).
- README: which data still lives in local files until step 4 is done.

Max lines: 360
Status: approved
