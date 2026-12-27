# AI settings and usage become a Context of `RecordStore`: they live wherever the Client put the records

Asked: "переедут в абстракцию а не супабазу". Step 4 of the order of work in `docs/STORAGE_ARCHITECTURE.md`, the second
module: AI settings and usage. The first module on `RecordStore`, so the Client starts opening one here.

## Why

**Settings → AI models** (provider, model, key, rates) and **Usage & Costs** (`ai_usage_turns`: the observer's own model
calls and the applications' events from `/api/usage/events`) are written by `AiSettings` with its own SQL into the
local SQLite auth file. With `OBSERVE_STORAGE=postgres` a second instance does not see the model chosen on the first
one, nor its usage. After this PR `AiSettings` is a Context of `RecordStore`: a field, the strategy in the constructor,
`setStrategy`, and only `Collection` calls.

## Files

- `packages/next-observer/src/settings/ai.ts`:
  - `AiSettings(store: RecordStore, env, catalog)` + `setStrategy(store)`. Two collections with the same names and
    fields as today's tables: `ai_settings` (`id` integer key, `value` json) and `ai_usage_turns` (the same columns,
    `estimated` stays an integer 0/1 as the UI expects; indexes on `started`, `scope, reference, started`,
    `app, started`). The old column migration (`ALTER TABLE … ADD COLUMN` for tables from before 0.3.72) goes: the
    maintainer has no live installations to carry over;
  - `view`, `report`, `ingest` become async. `modelEnv(input)` stays a pure function; a new async `currentEnv()`
    reads the saved settings for it;
  - `report`: rows with `find` (`started >= since` and the optional scope / reference / app, newest first, 100);
    totals with one `aggregate` (count and sums, null → 0); the apps with `aggregate` grouped by `app`;
  - `ingest`: `insert` (false = already stored, as `ON CONFLICT DO NOTHING` today);
  - `recordCall` keeps its sync signature for the model wrapper: `insert` of the first call of a turn, else
    `increment` of its counters (atomic in every Concrete Strategy: the "AI usage increment" case of the
    architecture). A failed write is logged, as today.
- `packages/next-observer/src/cli.ts`: the Client opens the `RecordStore` when owner authentication is on:
  `PostgresRecordStore` when `records` is `postgres`, else `SqliteRecordStore` on the auth file (today's place). It
  creates `AiSettings` with it, awaits `currentEnv()` at startup, and closes the store on stop and on a failed start.
- `packages/next-observer/src/auth/owner-store.ts`: `aiSettings()` goes; the Client creates the Context.
- `packages/next-observer/src/collector/server.ts`: the AI settings, usage and usage-event routes await the methods.
- `packages/next-observer/test/settings.test.ts`: the existing AI settings and usage tests run on the SQLite Concrete
  Strategy, awaited. New: the same `AiSettings` on the in-memory `RecordStore` of the contract suite, then
  `setStrategy` (a model saved before the switch is not seen after it); concurrent `recordCall`s of one turn add up.
- `packages/next-observer/test/model-catalog.test.ts`: constructs `AiSettings` on the SQLite Concrete Strategy.
- `packages/next-observer/README.md`: the API key "stays in the local owner database" becomes: in the records database
  (the owner file, or PostgreSQL with `OBSERVE_STORAGE=postgres`).

## Out of scope

- The other modules: telemetry settings, n8n, MQTT, Telegram and alert rules, boards, semantic.
- The UI and the routes' JSON: unchanged.
- Encrypting the API key at rest: it is stored as today.
- Live switching across instances: B shows a model saved on A at once, but B's AI agents use it from B's next start
  (each instance activates its model in memory, as today).

## Done when

- `npm test` and `npm run typecheck` in `packages/next-observer` pass.
- Mutation checks: `setStrategy` not replacing the field fails the new unit test; `recordCall` with `put` instead of
  `increment` fails the concurrent-calls test; the Client handing `AiSettings` an SQLite store while `records` is
  `postgres` fails the e2e below.
- On the packed tarball, two collectors on one `OBSERVE_STORAGE=postgres` database (PostgreSQL in Docker): **Settings
  → AI models** saved as `mock` on A is shown by B; an application usage event sent to A is in B's usage report; the
  rows are in `observer_records`.
- `BASE_SHA=origin/master BRANCH=storage/ai-settings-context node scripts/scope/check-pr.mjs` passes.

## Later

- The next Contexts: telemetry settings; n8n; MQTT; Telegram and alert rules; boards; semantic (two PRs).

Max lines: 340
Status: approved
