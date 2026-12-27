# Storage architecture of the observer

Status: target architecture, agreed before implementation (spec: `docs/tasks/docs-storage-architecture.md`).
It follows the original design in `docs/ARCHITECTURE.md` ("Storage (pluggable adapter)", `OBSERVE_STORAGE`,
`DATABASE_URL`).

## Goal

The person who runs the observer chooses where its data is stored, and every piece of observer data is written
there. Today 15 modules write SQLite directly (27 tables), so the database cannot be chosen. After this work the
logic of the observer knows no database: it talks to three ports, and each port is a **strategy** with one adapter per
database. A new database (for example MongoDB) is a new adapter; the logic does not change.

**Acceptance test of the whole work:** the observer published on Vercel with a Supabase database connected, and all
its data (owner, sessions, settings, integrations, alerts, boards, semantic sessions, traces and metrics) in Supabase.

## Ports

```
                      configuration
                           │
                      openStorage()  ── factory: picks one adapter per port, checks it supports the port
                           │
 ObserverStorage ──────────┼──────────────────────────────────────────────
   auth: AuthStore         │  owner, sessions, sign-in failures, installation and activation, assistant keys
   records: RecordStore    │  settings, n8n, MQTT, Telegram, alert rules, boards, semantic data
   telemetry: Telemetry    │  traces, spans, metrics (the existing StorageAdapter + MetricStorageAdapter)
                           │
 Logic (OwnerAuth, McpKeys, AiSettings, TelemetrySettings, N8n…, Mqtt…, TelegramAlerts, AlertRules, Boards,
        Semantic…) depends on these interfaces only.
```

| Port | SQLite | PostgreSQL | ClickHouse | MongoDB |
|---|---|---|---|---|
| `auth` | yes | yes | no | later |
| `records` | yes | yes | no | later |
| `telemetry` | yes (exists) | yes (exists) | yes (exists, hidden from user docs for now) | later |

ClickHouse has no unique keys, no ordinary transactions and asynchronous `UPDATE`; it fits telemetry, not records
that several instances change. So it is a telemetry adapter only.

## Configuration

One setting for all ports:

```
OBSERVE_STORAGE=sqlite | postgres        (default sqlite)
OBSERVE_DATABASE_URL=postgresql://…      (required for postgres; e.g. the Supabase connection string)
```

Or a separate setting per port, which overrides the common one for that port:

```
OBSERVE_AUTH_STORAGE,      OBSERVE_AUTH_DATABASE_URL
OBSERVE_RECORDS_STORAGE,   OBSERVE_RECORDS_DATABASE_URL
OBSERVE_TELEMETRY_STORAGE, OBSERVE_TELEMETRY_DATABASE_URL      (telemetry also accepts clickhouse)
```

- The common `OBSERVE_STORAGE` accepts `sqlite` and `postgres` only. ClickHouse can be chosen only with
  `OBSERVE_TELEMETRY_STORAGE`.
- The factory checks every port at startup: an adapter that does not support a port (ClickHouse for `auth` or
  `records`), an unknown value, or `postgres` without a URL stops the start with a message naming the variable.
- SQLite keeps today's files and flags (`--trace-db`, `--auth-db`, `--semantic-db`, `OBSERVE_DATA_DIR`); file layout is
  a detail of the SQLite adapter.
- The current `OBSERVE_POSTGRES_URL` and `OBSERVE_CLICKHOUSE_*` are replaced by these variables. Nobody runs the
  observer in production yet, so no compatibility layer is kept.

## AuthStore

Domain methods; each adapter implements them with its own guarantees (transactions, unique keys, row locks).

```ts
interface AuthStore {
  owner(): Promise<OwnerRow | undefined>
  /** Creates the owner and its first session together; false when an owner already exists. */
  createOwner(owner: OwnerRow, session: NewSession): Promise<boolean>
  /** Starts a session only while the password hash is still `passwordHash`. */
  startSession(passwordHash: string, session: NewSession): Promise<boolean>
  hasSession(tokenHash: string, now: number): Promise<boolean>
  endSession(tokenHash: string): Promise<void>
  /** Sets the password and ends every session, together. */
  resetPassword(salt: string, passwordHash: string): Promise<void>
  failures(now: number, windowMs: number): Promise<number>
  addFailure(now: number, windowMs: number): Promise<void>
  clearFailures(): Promise<void>
  installation(): Promise<{ id: string; activationKey: string | null }>
  activateInstallation(key: string): Promise<void>
  listKeys(): Promise<McpKeyView[]>
  keyProject(tokenHash: string, now: number): Promise<string | undefined>
  /** Removes expired keys and adds one unless `limit` keys remain; false at the limit. */
  addKey(key: McpKeyRow, now: number, limit: number): Promise<boolean>
  deleteKey(id: string): Promise<boolean>
  close(): Promise<void>
}
```

`OwnerData` from #233–#236 is this interface without the key methods; its SQLite and PostgreSQL versions become the
first two `AuthStore` adapters.

## RecordStore

Generic collections, so a new database implements one small interface instead of every module.

```ts
type Value = string | number | boolean | null
type Condition = Value | { eq?: Value; ne?: Value; gt?: number; gte?: number; lt?: number; lte?: number;
  in?: Value[]; isNull?: boolean; contains?: string /* case-insensitive substring */ }
type Where = Record<string, Condition>

interface Query {
  where?: Where
  orderBy?: [field: string, direction: 'asc' | 'desc'][]
  limit?: number
  offset?: number
}
interface Aggregation extends Query {
  groupBy?: string[]
  aggregate: Record<string, { count: true } | { sum: string } | { min: string } | { max: string } | { countDistinct: string }>
}

interface CollectionSchema {
  key: string[]                                    // primary key fields
  fields: Record<string, 'text' | 'integer' | 'real' | 'boolean' | 'json'>
  unique?: string[][]
  indexes?: string[][]
}

interface Collection<T> {
  get(key: Partial<T>): Promise<T | undefined>
  find(query?: Query): Promise<T[]>
  aggregate(query: Aggregation): Promise<Record<string, Value>[]>
  /** Insert or replace by key. */
  put(record: T): Promise<void>
  /** False when the key or a unique field set already exists. */
  insert(record: T): Promise<boolean>
  /** Changes the matching records; returns how many matched. Conditional writes use `where`. */
  update(where: Where, patch: Partial<T>): Promise<number>
  /** Adds to numeric fields of the matching records, atomically; returns how many matched. */
  increment(where: Where, fields: Partial<Record<keyof T, number>>): Promise<number>
  delete(where: Where): Promise<number>
}

interface RecordStore {
  collection<T>(name: string, schema: CollectionSchema): Promise<Collection<T>>
  /** All writes inside commit together or not at all. */
  transaction<R>(work: (store: RecordStore) => Promise<R>): Promise<R>
  close(): Promise<void>
}
```

Rules for the logic layer:

- **No SQL in the logic.** Every read is `get`, `find` or `aggregate`.
- **A field that is filtered, sorted or grouped on is a plain field** of the record. A `json` field is stored and read
  back whole, never queried.
- **No joins.** The logic joins in code; the side it loads is either small (connections, selected workflows, browsers
  of the sessions on a page) or already narrowed by `where` and `limit`.
- **What a Query Object cannot express is computed in code** on rows already narrowed by the database: p95 latency,
  matching inside a checkpoint's components, the "last prompt" of a session.
- **Keys are made by the logic.** No auto-increment: a new record gets a UUID, or a time-ordered id where order matters
  (`board_messages`).

## The eleven places that need atomic changes

| # | Where | Today | Primitive |
|---|---|---|---|
| 1 | owner created once | `INSERT OR IGNORE` + first session in a transaction | `AuthStore.createOwner` |
| 2 | session only for the current password | transaction comparing the hash | `AuthStore.startSession` |
| 3 | password reset ends all sessions | transaction | `AuthStore.resetPassword` |
| 4 | sign-in failure count | in memory / one upsert in PostgreSQL | `AuthStore.addFailure` |
| 5 | at most 20 assistant keys | count then insert (atomic only because SQLite is synchronous) | `AuthStore.addKey` |
| 6 | AI usage of a turn accumulates per model call | `ON CONFLICT DO UPDATE SET input = input + …` | `insert`, else `increment` |
| 7 | n8n connection saved only if unchanged since read | `UPDATE … WHERE` all old values | `update(where old values)` = 0 → 409 |
| 8 | n8n sync page committed only while its job is unchanged | `BEGIN IMMEDIATE` + check + write | `transaction` + `find` + `update(where)` |
| 9 | semantic checkpoint accepted only after its predecessor | `BEGIN IMMEDIATE` + check + insert + browser/source | `transaction`: `insert` on key `(app, session, seq)` false → 409 |
| 10 | semantic task job queued once, claimed by one worker, finished by its token | upsert + `UPDATE … RETURNING` | `insert` / `update(where status, token)` = 1 |
| 11 | board and its version saved together | transaction | `transaction` |

SQLite, PostgreSQL and MongoDB (unique indexes, filtered `updateOne`, `$inc`, transactions on a replica set) all
provide these primitives natively.

## Coverage: every table today → port

Telemetry tables are not listed: they stay behind the existing `StorageAdapter` (SQLite `traces`, `spans`,
`first_requests`, `meta`; PostgreSQL `observer_telemetry.traces`, `observer_telemetry.spans`,
`observer_telemetry.first_requests`, `observer_telemetry.metrics`, `observer_telemetry.metadata`; ClickHouse). Also
outside this work: `registrations` (the separate `registration-server`) and `migrate-traces` (reads an SQLite
snapshot). The PostgreSQL tables `observer_auth.owner`, `observer_auth.sessions`, `observer_auth.installation`,
`observer_auth.login_failures` are the current PostgreSQL `AuthStore`.

| Table | Module | Port | Key / unique | Operations | Becomes a plain field |
|---|---|---|---|---|---|
| `instance_owner` | `auth/owner-store.ts` | auth | singleton | get, create once (1), update (3) | — |
| `owner_sessions` | `auth/owner-store.ts` | auth | `token_hash` | insert (2), get by hash and expiry, delete expired, delete all (3) | — |
| `observer_installation` | `auth/owner-store.ts` | auth | singleton | get, insert once, update activation | — |
| `mcp_keys` | `mcp/keys.ts` | auth | `id`, unique `token_hash` | list, find by hash and expiry, add with limit (5), delete | — |
| `ai_settings` | `settings/ai.ts` | records | singleton | get, put (`json` value) | — |
| `ai_usage_turns` | `settings/ai.ts` | records | `id` | insert/increment (6), aggregate sums by scope/app/time, distinct apps | — |
| `telemetry_settings` | `settings/telemetry.ts` | records | singleton | get, put | — |
| `n8n_connections` | `settings/n8n.ts` | records | `id`, unique `(project, url)` | list by project, get, insert, update if unchanged (7) | selected workflows move to a collection `n8n_workflows` `(connectionId, workflowId, name, active)` instead of the `selection` JSON |
| `n8n_executions` | `settings/n8n-sync.ts`, `n8n-flow-report.ts` | records | `(connectionId, url, id)` | put, aggregate per workflow and time bucket, find durations for p95 (code) | — (already plain) |
| `n8n_failure_events` | `settings/n8n-sync.ts` | records | `(sourceId, url, runId)` | insert once, find, delete | — |
| `n8n_sync_progress` | `settings/n8n-sync.ts` | records | `(connectionId, url, workflowId)` | put, find, conditional commit (8) | — |
| `mqtt_connections` | `settings/mqtt.ts` | records | `id`, unique `(project, url, username)` | list, get, insert, update | — |
| `mqtt_topics` | `settings/mqtt-subscriber.ts` | records | `(connectionId, topic)` | put, find; "liveAt = at where not retained" at start becomes find + update per row in code | — |
| `alert_settings` | `alerts/telegram.ts` | records | singleton | get, put | — |
| `alert_deliveries` | `alerts/telegram.ts` | records | `id` | insert once, update status, find recent | — |
| `alert_rules` | `alerts/rules.ts` | records | `id` | find, insert once, update, delete | — |
| `boards` | `boards/sqlite-store.ts` | records | `id` | get, find, put with version (11), delete | — |
| `board_versions` | `boards/sqlite-store.ts` | records | `(id, version)` | put, find, delete old | — |
| `board_messages` | `boards/sqlite-store.ts` | records | time-ordered id (today auto-increment `seq`) | insert, find by board | — |
| `board_settings` | `boards/sqlite-store.ts` | records | `key` | get, put | — |
| `semantic_checkpoints` | `collector/semantic.ts`, `semantic-goals.ts` | records | `(app, session, seq)`, unique `(app, session, id)` | chained insert (9), find by session, aggregate sessions per time bucket, search | `reason`, `route`, `traceId`, `appVersion`, `actionType`, `interactionStatus`, `generatedStatus`, `prompt` (searched), `hasInteraction`, `componentCount`; the rest stays in `body` |
| `semantic_session_browsers` | `collector/semantic.ts` | records | `(app, session)` | insert once, find for sessions on a page (joined in code) | — |
| `semantic_session_sources` | `collector/semantic.ts` | records | `(app, session)` | insert once, find | — |
| `semantic_feedback` | `collector/semantic-feedback.ts` | records | `id` | insert, update, find by checkpoint and by session | `app`, `sessionId`, `checkpointId` (today `json_extract(body, …)`) |
| `semantic_tasks` | `collector/semantic-feedback.ts` | records | `id` | insert, update, find | — |
| `semantic_goals` | `collector/semantic-goals.ts` | records | `id` | put, find by app | — |
| `semantic_task_jobs` | `collector/semantic-task-jobs.ts` | records | `id`, unique `(task, action, target)` | queue once, claim, finish by token (10), expire leases | — |

27 tables: 4 auth, 23 records.

## Order of work

Each step is one PR with its own spec, unit tests and a mutation check.

1. **Contract tests.** One test suite per port that any adapter must pass (`test/contract/auth.ts`,
   `test/contract/records.ts`): every method, the eleven atomic cases under concurrency, the Query Object operators,
   transactions that roll back. Run against an in-memory reference adapter first.
2. **Adapters:** SQLite and PostgreSQL `RecordStore`; `AuthStore` from the current `OwnerData` plus the key methods.
   Both pass the contract suites (PostgreSQL in Docker; `OBSERVE_TEST_POSTGRES_URL`).
3. **Factory and configuration** (`openStorage`, the variables above, the startup checks). `OBSERVE_OWNER_STORE` and
   `OBSERVE_POSTGRES_URL` go.
4. **Modules onto the ports, one PR each:** assistant keys; AI settings and usage; telemetry settings; n8n; MQTT;
   Telegram and alert rules; boards; semantic (two PRs).
5. **Serverless runtime** for Vercel (a request handler without `listen`, the static UI, background work on ingest and
   a cron endpoint).
6. **Acceptance:** an e2e that saves every kind of data through the API on two instances sharing one database,
   recreates them and finds everything; then the observer deployed on Vercel with Supabase, checked the same way.

## Not now

- ClickHouse: the telemetry adapter stays in code; user docs do not mention it until it returns, then only for
  `OBSERVE_TELEMETRY_STORAGE`.
- MongoDB: a later adapter for all three ports, against the same contract suites.
