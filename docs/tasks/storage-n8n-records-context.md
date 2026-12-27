# n8n connections live in the chosen records database

Asked: "переедут в адбстракцию а не супабазу" (step 4 of docs/STORAGE_ARCHITECTURE.md: modules become Contexts;
n8n part 1b, after #252 moved the connections join into code).

## Why
The owner connects an n8n instance in Settings → n8n. Today the connection (URL, API key, project, selected
workflows) is written to the local SQLite file, so a second observer on the same `OBSERVE_DATABASE_URL` (the Vercel
acceptance test) does not see it. After this PR `N8nSettings` is a Context over `RecordStore`: connections and their
selected workflows go to whatever database the Client chose (SQLite or PostgreSQL / Supabase). The executions,
failure events and sync progress stay in the SQLite file until parts 2 and 3.

## Design
- `N8nSettings(store: RecordStore, db: DatabaseSync, request)` + `setStrategy(store)` (resets the cached
  collections); `db` is only passed on to sync and report until parts 2 and 3.
- Collections:
  - `n8n_connections` `{id, project, url, apiKey, checkedAt, historyDays}`, key `id`, unique `(project, url)`.
  - `n8n_workflows` `{connectionId, workflowId, name, active, position}`, key `(connectionId, workflowId)`, instead
    of the `selection` JSON, as the doc's coverage table says; `position` keeps the selection order.
- `connections(project?)`: two `find`s, grouped in code.
- `save` runs in one `RecordStore` transaction (atomic place #7): collision check on `(project, url)`; an existing
  connection is changed with `update(where all its old values)`, 0 → 409 (`checkedAt` changes on every save); its
  workflows are replaced in the same transaction. A new connection uses `insert`; false → 409.
- The old `ALTER TABLE … historyDays` migration and the SQLite `n8n_connections` table go (no live installs).
- The Client (`cli.ts`) builds `N8nSettings` from the chosen `RecordStore` (`ownerAuth.n8nSettings(records)`) and
  passes it to the collector as the `n8n` option, like `AiSettings`.

## Files
- `packages/next-observer/src/settings/n8n.ts` — Context over `RecordStore`, two collections, transactional save
- `packages/next-observer/src/auth/owner-store.ts` — `n8nSettings(records)`
- `packages/next-observer/src/cli.ts` — passes `n8n` built with the chosen `RecordStore`
- `packages/next-observer/src/collector/server.ts` — `n8n` option instead of `ownerAuth.n8nSettings()`
- `packages/next-observer/test/n8n-settings.test.ts` — RecordStore fixture; second Context sees the save; `setStrategy`; racing saves → one 409
- `packages/next-observer/test/n8n-sync.test.ts` — fixture
- `packages/next-observer/test/flows-mcp.test.ts` — connections inserted through the collections; `n8n` option
- `packages/next-observer/test/mqtt-run-link.test.ts` — `n8n` option

## Out of scope
- `n8n_executions`, `n8n_failure_events`, `n8n_sync_progress` (parts 2 and 3).
- MQTT, Telegram, alert rules, boards storage, semantic: their own PRs.
- Any change to the n8n HTTP calls, the UI, or the API responses.

## Done when
- `npm test` and `npm run typecheck` pass in `packages/next-observer`.
- New tests: a connection saved through one `N8nSettings` is listed by a second one on the same `RecordStore`;
  `setStrategy` switches the store; of two racing saves of one connection exactly one gets 409.
- Mutation check: `setStrategy` as a no-op, and `update` without the old values in `where`, each fail a test.
- e2e on the packed tarball, two observers on one PostgreSQL (`OBSERVE_STORAGE=postgres`) and a fake n8n: a
  connection saved on A is listed on B; rows are in `observer_records.n8n_connections` / `n8n_workflows`, no
  `n8n_connections` table in A's SQLite file; A's sync imports the run and Flows on A shows it.
- `node scripts/scope/check-pr.mjs` passes.

## Later
- Part 2: `n8n_sync_progress`, `n8n_failure_events` to `RecordStore`, atomic place #8 as one transaction.
- Part 3: `n8n_executions` to `RecordStore`, report from `find`/`aggregate`, p95 in code.
- README: which data still lives in local files until step 4 is done.

Max lines: 280
Status: approved
