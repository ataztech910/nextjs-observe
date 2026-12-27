# The storage architecture of the observer, written down before any code; ClickHouse hidden from the docs

Asked: the user picks one database and all observer data is written there; "сначала формируем архитектуру и
проверяем … дальше тестами оборачиваем стратегию затем адаптеры пишем"; Strategy pattern; a separate authorization
layer; "кликхаус пока снимаем с поддержки … в доках не указываем" → "скрыть из доков".

## Why

The observer writes SQLite directly from 15 modules (27 tables), so the database cannot be chosen. The original design
(`docs/ARCHITECTURE.md`: "Storage (pluggable adapter)", `OBSERVE_STORAGE`, `DATABASE_URL`) already asked for one
pluggable storage. This step only writes the target architecture so it can be checked before tests and adapters.

## Files

- `docs/STORAGE_ARCHITECTURE.md`: new.
  - The Strategy pattern in the terms of https://refactoring.guru/design-patterns/strategy only: three Strategy
    interfaces, `AuthStore`, `RecordStore` and telemetry (the existing `StorageAdapter` + metrics); one Concrete
    Strategy per database; the modules are Contexts (field, constructor, `setStrategy`); the startup code is the
    Client. Configuration: one setting for all (`OBSERVE_STORAGE` = `sqlite` | `postgres`, `OBSERVE_DATABASE_URL`),
    or per strategy (`OBSERVE_AUTH_…`, `OBSERVE_RECORDS_…`, `OBSERVE_TELEMETRY_…`), which overrides the common one.
    ClickHouse is a Concrete Strategy for telemetry only; the Client rejects it for the other two.
  - Strategy interfaces in TypeScript: `AuthStore` (owner, sessions, sign-in failures, installation and activation,
    assistant keys) and `RecordStore` (`get`, `find`, `put`, `insert` false on a key conflict, `update(where, patch)`
    returning the count, `increment`, `delete`, a `Query` with `where`, `orderBy`, `limit`, `groupBy`,
    `count`/`sum`/`min`/`max`/`countDistinct`, no joins, and `transaction`).
  - The eleven places that need atomic changes today and which primitive covers each.
  - What the Contexts compute themselves (joins, p95, component matching inside a checkpoint).
  - A coverage table: every one of the 27 tables and its module → strategy, the operations it uses, and which queried
    JSON fields become plain fields.
  - The order of work: contract tests first (one suite every Concrete Strategy must pass), then the SQLite and
    PostgreSQL Concrete Strategies, then the Client, then the modules one by one; the acceptance test.
  - Not now: ClickHouse (its telemetry Concrete Strategy kept in code, hidden from docs), MongoDB (later).
- `packages/next-observer/README.md`: ClickHouse removed from the docs: the "Use your own ClickHouse" section, its
  variables, and the mentions in the Docker, storage and PostgreSQL text.
- `website/docs/intro.md`: "SQLite, PostgreSQL or ClickHouse" → "SQLite or PostgreSQL".

## Out of scope

- No code change. The ClickHouse code, its Settings option and its e2e stay as they are.
- The internal design docs (`docs/ARCHITECTURE.md`, `docs/FEATURES.md`, research, task specs) are not edited.

## Done when

- The maintainer reads `docs/STORAGE_ARCHITECTURE.md` and the coverage table names every table found by
  `grep -oh "CREATE TABLE IF NOT EXISTS [a-z0-9_]*" -r packages/next-observer/src` (except the SQLite telemetry
  backend, the PostgreSQL and ClickHouse telemetry schemas, the PostgreSQL owner tables, the registration issuer and
  `migrate-traces`, which the document lists as such).
- The acceptance test of the whole work is named in the document: the observer published on Vercel with a Supabase
  database connected and all its data in Supabase.
- `grep -i clickhouse packages/next-observer/README.md website/docs` finds nothing; the README size test passes;
  `npm run build` in `website` passes.

Max lines: 400
Status: approved
