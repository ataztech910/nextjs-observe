# The Flows report and history read imported n8n runs from the chosen records database

Asked: "переедут в адбстракцию а не супабазу" (step 4 of docs/STORAGE_ARCHITECTURE.md: modules become Contexts;
n8n part 3b, after #255).

## Why
Since #255 the runs are in `RecordStore`, and run detail and the event lookup read them there. The Flows report,
totals, chart, p95 and history still read each observer's own SQLite copy. So a second observer (the Vercel
acceptance test) shows an empty or partial Flows page for runs that another observer imported.

The rest of part 3 is split so that each PR stays under the line budget:
- **3b, this PR**: `N8nFlowReport` reads only `RecordStore`.
- 3c: the sync stops writing the SQLite copy; the SQLite table and the `db` parameters of `N8nSync`,
  `N8nFlowReport` and `N8nSettings` go.

## Design
The RecordStore has no joins or window functions, so the report runs one query set for each monitored connection
and combines the results in code. The answers stay the same as with the SQL now.
- **Selection** (same as now): the runs of a connection's selected workflows from `max(from, now − historyDays)` to
  `now`, optionally filtered by status.
- **Totals per workflow**: one `aggregate` per connection, grouped by `workflowId`: `count`, `sum` failed,
  `sum` completed, `max` occurredAt. A second `aggregate` counts the measured runs (`durationMs` not null).
  The overall totals are sums of these.
- **p95** (same rank as now, `(95·measured + 99) / 100`):
  - per workflow: `find` ordered by `durationMs`, at offset rank − 1;
  - overall: the `measured − rank + 1` longest runs of each connection, merged in code.
- **Chart**: one `count` / `sum(failed)` aggregate for each bucket and connection.
- **History**: same order and cursor format as now (occurredAt desc, sourceId desc, id desc; 25 runs a page). Each
  connection returns:
  - its 26 newest runs older than the cursor;
  - its runs at the cursor's time;
  - all the runs at the time of the last row it returned, so that text ordering inside one millisecond never
    depends on the database's collation.

  Then the runs are sorted, filtered by the cursor and cut in code.

## Files
- `packages/next-observer/src/settings/n8n-flow-report.ts` — report, totals, chart, p95, history from `RecordStore`
- `packages/next-observer/test/n8n-flow-report.test.ts` — runs inserted through the collection; new: history pages
  through more than 26 runs of one connection at the same millisecond

## Out of scope
- Removing the SQLite copy, the table and the `db` parameters (3c).
- MQTT, Telegram, alert rules, boards storage, semantic: their own PRs.
- Any change to the API responses, the UI or the MCP tools.

## Done when
- `npm test` and `npm run typecheck` pass in `packages/next-observer`; the existing report tests pass unchanged on the
  store (totals, per-workflow and overall p95, chart buckets, filters, history paging).
- New test: 30 runs of one connection and 5 of another, all at the same millisecond. Paging the history returns every
  run exactly once, in order.
- Mutation checks:
  - dropping the fetch of the boundary millisecond fails the new test;
  - an off-by-one in the overall p95 merge fails an existing test.
- e2e on the packed tarball: two observers on one PostgreSQL and a fake n8n; only A imports. On B, the Flows report,
  totals and history show the same runs as on A.
- `node scripts/scope/check-pr.mjs` passes.

## Later
- 3c: the SQLite copy, the table and the `db` parameters removed.
- Fewer round trips on a remote database (a batch write for the sync, fewer chart queries).

Max lines: 340
Status: approved
