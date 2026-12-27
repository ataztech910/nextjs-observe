# The observer takes its databases from the Client's choice; the old storage variables go

Asked: "то есть при настройке мы выбираем где что храним - либо одна настройка для всех или для каждого слоя
отдельно". Step 3 of the order of work in `docs/STORAGE_ARCHITECTURE.md`, PR 3b (3a: `storageChoice`, #247).

## Why

`storageChoice(env)` decides where each Strategy keeps its data, but the CLI still reads `OBSERVE_OWNER_STORE`,
`OBSERVE_POSTGRES_URL` and `OBSERVE_CLICKHOUSE_*`. After this PR the start reads only `OBSERVE_STORAGE` /
`OBSERVE_DATABASE_URL` and the per-Strategy `OBSERVE_<AUTH|RECORDS|TELEMETRY>_*`. The old variables are removed with no
compatibility layer.

## Files

- `packages/next-observer/src/cli.ts`:
  - `start`, `owner reset-password` and `migrate-traces` call `storageChoice(deps.env)` once. An error becomes a
    `CliError` with the same message, so a wrong `OBSERVE_RECORDS_*` also stops the start;
  - the owner store is PostgreSQL when `auth` is `postgres` (the `postgresUrl` argument of `OwnerAuthStore.open`, as
    today);
  - traces and metrics are taken from `telemetry`;
  - `migrate-traces` needs `telemetry` on `postgres` or `clickhouse`;
  - `ownerPostgresUrl`, `externalStorageUrls` and `clickHouseOptions` are removed.
- `packages/next-observer/src/settings/telemetry.ts`: `telemetryFromEnv` maps `storageChoice(env).telemetry` to its
  destination. A backend saved in the settings page still wins over the environment, as today; that changes with the
  telemetry settings Context in step 4.
- `packages/next-observer/src/collector/clickhouse-storage.ts`: the URL may carry the user, the password and the
  database, like every other database URL. The `@clickhouse/client` 1.26 reads them from the URL and they win over
  the separate options. The check that refused credentials in the URL goes; the HTTP(S) check stays, and its message
  no longer names `OBSERVE_CLICKHOUSE_URL`.
- `packages/next-observer/src/collector/postgres-storage.ts`: the URL error says "The PostgreSQL URL…" instead of
  naming `OBSERVE_POSTGRES_URL`. These URLs also come from the settings page, not only from the environment.
- `packages/next-observer/src/auth/postgres-owner-data.ts`: the same message.
- `packages/next-observer/test/cli.test.ts`: the `OBSERVE_OWNER_STORE` test becomes the Client's errors on
  `collector` and `owner reset-password`: `OBSERVE_STORAGE=postgres` without a URL; `OBSERVE_AUTH_STORAGE=clickhouse`;
  a bad `OBSERVE_RECORDS_STORAGE`. Plus: `migrate-traces` without an external telemetry database names the variables.
- `packages/next-observer/e2e/postgres-storage.mjs`: reads `OBSERVE_TEST_POSTGRES_URL`, as the unit tests do.
- `packages/next-observer/e2e/clickhouse-storage.mjs`: reads `OBSERVE_TEST_CLICKHOUSE_URL`, with the credentials in
  that URL.
- `packages/next-observer/README.md`: the PostgreSQL section, the Docker note and the variable table. The new variables,
  the old ones removed, one example of everything in Supabase. ClickHouse is still not mentioned.
- `docs/OBSERVER_WORKFLOWS.md`: the telemetry backend table uses the new variables; the ClickHouse row and link go (it is
  hidden from the docs).
- `deploy/observer/Dockerfile`: the comment names `OBSERVE_STORAGE=postgres` instead of `OBSERVE_POSTGRES_URL`.

## Out of scope

- Opening a `RecordStore` and handing it to the modules: step 4, one Context per PR.
- The settings still stay in the local SQLite auth file (`OwnerAuthStore`); step 4 moves them.
- The settings page's telemetry form with its separate ClickHouse fields.
- The serverless runtime (step 5).

## Done when

- `npm test` and `npm run typecheck` in `packages/next-observer` pass.
- Mutation checks: let `start` skip `storageChoice`, then let `migrate-traces` accept SQLite telemetry; a test fails
  each time.
- On the packed tarball against PostgreSQL in Docker:
  - `OBSERVE_STORAGE=postgres OBSERVE_DATABASE_URL=… next-observer collector --auth-db …`: the owner is in
    `observer_auth` and a span sent to `/v1/traces` is in `observer_telemetry`;
  - `OBSERVE_POSTGRES_URL` alone no longer moves anything: traces stay in SQLite.
- `e2e/postgres-storage.mjs` passes against PostgreSQL in Docker. `e2e/clickhouse-storage.mjs` passes against
  ClickHouse in Docker, with the credentials in `OBSERVE_TEST_CLICKHOUSE_URL`.
- `BASE_SHA=origin/master BRANCH=storage/client-wiring node scripts/scope/check-pr.mjs` passes.

## Later

- Step 4: modules become Contexts and get their `RecordStore` from the Client.

Max lines: 300
Status: approved
