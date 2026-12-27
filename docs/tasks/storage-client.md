# The Client's storage choice: which Concrete Strategy each Strategy gets, checked at startup

Asked: "то есть при настройке мы выбираем где что храним - либо одна настройка для всех или для каждого слоя
отдельно"; "если одна на всех тогда кликхаус не в выборе - если точечно под слои то кликхаус можно выбрать для
телеметрии". Step 3 of the order of work in `docs/STORAGE_ARCHITECTURE.md`, PR 3a (3b wires it into the CLI and removes
`OBSERVE_OWNER_STORE`, `OBSERVE_POSTGRES_URL`, `OBSERVE_CLICKHOUSE_*`).

## Why

The person running the observer chooses one database for all data, or one per Strategy. The Client reads that choice
and, as the pattern page says, "should be aware of the differences between strategies in order to make the right
choice": a wrong combination stops the start with a message naming the variable, instead of data landing in a place
nobody chose.

## Files

- `packages/next-observer/src/storage/client.ts`: new. `storageChoice(env)` returns `{ auth, records, telemetry }`,
  each `{ storage: 'sqlite' }`, `{ storage: 'postgres', url }` or (telemetry only) `{ storage: 'clickhouse', url }`:
  - `OBSERVE_STORAGE` = `sqlite` (default) or `postgres`, `OBSERVE_DATABASE_URL` its URL;
  - `OBSERVE_AUTH_STORAGE` / `OBSERVE_RECORDS_STORAGE` / `OBSERVE_TELEMETRY_STORAGE` override it for one Strategy,
    `OBSERVE_<X>_DATABASE_URL` overrides the URL for it;
  - the URL is the whole connection, credentials included, for every database (as a Supabase connection string is);
  - stops with an error naming the variable on: an unknown value; `clickhouse` anywhere but
    `OBSERVE_TELEMETRY_STORAGE`; `postgres` or `clickhouse` without a URL; a URL of the wrong kind (`postgres:` /
    `postgresql:` for PostgreSQL, `http:` / `https:` for ClickHouse); a URL that no Strategy uses (for example
    `OBSERVE_DATABASE_URL` set while every Strategy is `sqlite`), since that is a forgotten `OBSERVE_STORAGE=postgres`;
  - empty values count as unset; values are trimmed.
- `packages/next-observer/test/storage-client.test.ts`: new. Each rule above, one case each, plus: default is SQLite
  for all three; `OBSERVE_STORAGE=postgres` gives all three the same URL; telemetry on ClickHouse while the rest is on
  PostgreSQL.

## Out of scope

- Using the choice anywhere: `cli.ts`, `settings/telemetry.ts`, the old variables, the error messages of the Concrete
  Strategies that name `OBSERVE_POSTGRES_URL` / `OBSERVE_CLICKHOUSE_*`, the ClickHouse check that refuses credentials
  in its URL, README and docs. All of it is PR 3b.
- Opening the Concrete Strategies: the Client does that where it gives them to the Contexts (3b, step 4).

## Done when

- `npm test` and `npm run typecheck` in `packages/next-observer` pass.
- Mutation check: allow `clickhouse` in `OBSERVE_STORAGE`, then drop the unused-URL check; a test fails each time.
- `BASE_SHA=origin/master BRANCH=storage/client node scripts/scope/check-pr.mjs` passes.

## Later

- 3b: the CLI uses `storageChoice`; `OBSERVE_OWNER_STORE`, `OBSERVE_POSTGRES_URL`, `OBSERVE_CLICKHOUSE_*` go; README,
  `docs/OBSERVER_WORKFLOWS.md`, the Dockerfile comment.

Max lines: 200
Status: approved
