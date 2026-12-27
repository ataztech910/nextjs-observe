# Telemetry settings become a Context of `RecordStore`; the environment's choice wins over the settings page

Asked: "переедут в абстракцию а не супабазу"; on the precedence (env or the settings page): "1" — the environment
wins. Step 4 of the order of work in `docs/STORAGE_ARCHITECTURE.md`, the third module: telemetry settings.

## Why

**Settings → Database** switches the telemetry database while the observer runs: the runtime `setStrategy` of the
telemetry Strategy. The choice it saves (one row) is written by `TelemetrySettings` with its own SQL into the local
SQLite auth file, and today it wins over `OBSERVE_STORAGE` / `OBSERVE_TELEMETRY_*` at the next start. Once that row
lives in a shared records database, a switch on one instance would retarget every instance on that database, against
their own environment. Decided: the Client's configuration wins.

## Files

- `packages/next-observer/src/settings/telemetry.ts`:
  - `TelemetrySettings.open(store: RecordStore, env, sqlitePath, retentionDays)` + `setStrategy(store)` for its saved
    row: the collection `telemetry_settings` (`id` integer key, `value` json, the same name and fields as the table);
  - when `OBSERVE_TELEMETRY_STORAGE` or `OBSERVE_STORAGE` is set, the environment's choice is active, a saved row is
    ignored, `view()` names the variable (`fixedBy`), and `change` answers 409 "…is set by <variable> in the server
    environment; change it there and restart Observer.";
  - otherwise, as today: the saved row if there is one, else SQLite; `change` switches and saves through `put`.
- `packages/next-observer/src/settings/types.ts`: `TelemetrySettingsView.fixedBy?: 'OBSERVE_STORAGE' |
  'OBSERVE_TELEMETRY_STORAGE'`.
- `packages/next-observer/src/auth/owner-store.ts`: `telemetrySettings()` goes; the Client creates the Context.
- `packages/next-observer/src/cli.ts`: `TelemetrySettings.open` with the `RecordStore` the Client already opens.
- `packages/next-observer/ui/src/pages/settings-page.tsx`: with `fixedBy`, **Settings → Database** shows the active
  database and "Set by <variable> in the server environment" instead of the switch form.
- `packages/next-observer/test/telemetry-settings.test.ts`: new (the module has no unit tests today), on the in-memory
  `RecordStore` of the contract suite and a temporary SQLite trace file:
  - without the variables a saved choice is used (a saved PostgreSQL URL that refuses connections gives the 503);
  - with `OBSERVE_TELEMETRY_STORAGE=sqlite` the same saved row is ignored, `fixedBy` names it and `change` gives 409;
  - `change` saves through the store it holds; after `setStrategy` it saves to the new one.
- `packages/next-observer/README.md`: "Change the telemetry database from Settings": the environment wins; the page
  switches only when neither variable is set, and the saved choice is shared by instances on one records database.

## Out of scope

- The other modules: n8n, MQTT, Telegram and alert rules, boards, semantic.
- The page's text about which data still lives in local files: it changes as the modules move.
- The ClickHouse fields of the switch form.

## Done when

- `npm test` and `npm run typecheck` in `packages/next-observer` pass.
- Mutation checks: ignoring the variables (saved row always wins) fails the `fixedBy` test; `setStrategy` not
  replacing the field fails its test.
- On the packed tarball against PostgreSQL in Docker:
  - `OBSERVE_STORAGE=postgres`: `GET /api/settings/telemetry` gives `fixedBy: "OBSERVE_STORAGE"`, `POST` gives 409,
    and the page shows the read-only text (browser);
  - only `OBSERVE_RECORDS_STORAGE=postgres`: switching to PostgreSQL on instance A saves the row in
    `observer_records.telemetry_settings`; instance B started on the same records database uses PostgreSQL for
    telemetry.
- `BASE_SHA=origin/master BRANCH=storage/telemetry-settings-context node scripts/scope/check-pr.mjs` passes.

## Later

- The next Contexts: n8n; MQTT; Telegram and alert rules; boards; semantic (two PRs).
- The settings page and README texts listing what still lives in local files, once the modules have moved.

Max lines: 300
Status: approved
