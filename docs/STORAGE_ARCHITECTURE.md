# Storage architecture of the observer

Status: target architecture, agreed before implementation (spec: `docs/tasks/docs-storage-architecture.md`).
It follows the original design in `docs/ARCHITECTURE.md` ("Storage (pluggable adapter)", `OBSERVE_STORAGE`,
`DATABASE_URL`).

## Goal

The person who runs the observer chooses where its data is stored, and every piece of observer data is written
there. Today 15 modules write SQLite directly (27 tables), so the database cannot be chosen. After this work the
logic of the observer knows no database. It is built with the **Strategy** pattern exactly as described in
https://refactoring.guru/design-patterns/strategy, and this document uses that page's terms only. A new database
(for example MongoDB) is a new Concrete Strategy; the Contexts do not change.

**Acceptance test of the whole work:** the observer published on Vercel with a Supabase database connected, and all
its data (owner, sessions, settings, integrations, alerts, boards, semantic sessions, traces and metrics) in Supabase.

## Structure

| Participant on the page | Here |
|---|---|
| **Strategy**: the interface common to all concrete strategies | `AuthStore`, `RecordStore`, and for telemetry the existing `StorageAdapter` + `MetricStorageAdapter` |
| **Concrete Strategies**: the variants | one class per database: SQLite, PostgreSQL (ClickHouse for telemetry only) |
| **Context**: keeps a reference to one concrete strategy and works with it only through the strategy interface | the modules: `OwnerAuth`, `McpKeys`, `AiSettings`, `TelemetrySettings`, `N8n…`, `Mqtt…`, `TelegramAlerts`, `AlertRules`, `Boards`, `Semantic…` |
| **Client**: creates a specific strategy object and passes it to the context | the startup code: reads the configuration below and creates the Concrete Strategies |

```
 Client (startup code, reads the configuration)
   │ creates one Concrete Strategy per Strategy and passes it to the Contexts
   ▼
 Strategy        Concrete Strategies             data
   AuthStore       SQLite, PostgreSQL              owner, sessions, sign-in failures, installation, assistant keys
   RecordStore     SQLite, PostgreSQL              settings, n8n, MQTT, Telegram, alert rules, boards, semantic data
   Telemetry       SQLite, PostgreSQL, ClickHouse  traces, spans, metrics
   ▲
 Contexts (OwnerAuth, McpKeys, AiSettings, …, Boards, Semantic…) call their strategy only through its interface
 and do not know which Concrete Strategy they hold.
```

| Strategy | SQLite | PostgreSQL | ClickHouse | MongoDB |
|---|---|---|---|---|
| `AuthStore` | yes | yes | no | later |
| `RecordStore` | yes | yes | no | later |
| telemetry (`StorageAdapter`) | yes (exists) | yes (exists) | yes (exists, hidden from user docs for now) | later |

ClickHouse has no unique keys, no ordinary transactions and asynchronous `UPDATE`; it fits telemetry, not records
that several instances change. So it is a Concrete Strategy for telemetry only.

The example on the page has one method in its Strategy interface (`execute`). Step 2 of "How to Implement" asks for
an interface common to all variants of the algorithm; ours declare several methods, and every Concrete Strategy
implements all of them.

### Context

Following step 4 of "How to Implement": every Context has a field holding its strategy, receives it through the
constructor, and has a setter that replaces it. It works with the strategy only through the Strategy interface.

```ts
class Boards {
  constructor(private store: RecordStore) {}
  setStrategy(store: RecordStore): void { this.store = store }
  // every method calls this.store only through RecordStore
}
```

Today only **Settings → Database** replaces a strategy while the observer runs (telemetry).

## Configuration

The Client reads it. One setting for all three strategies:

```
OBSERVE_STORAGE=sqlite | postgres        (default sqlite)
OBSERVE_DATABASE_URL=postgresql://…      (required for postgres; e.g. the Supabase connection string)
```

Or a separate setting per strategy, which overrides the common one for that strategy:

```
OBSERVE_AUTH_STORAGE,      OBSERVE_AUTH_DATABASE_URL
OBSERVE_RECORDS_STORAGE,   OBSERVE_RECORDS_DATABASE_URL
OBSERVE_TELEMETRY_STORAGE, OBSERVE_TELEMETRY_DATABASE_URL      (telemetry also accepts clickhouse)
```

- The common `OBSERVE_STORAGE` accepts `sqlite` and `postgres` only. ClickHouse can be chosen only with
  `OBSERVE_TELEMETRY_STORAGE`.
- The per-strategy settings exist only because of ClickHouse, which keeps telemetry only: telemetry may go to ClickHouse
  while everything else stays in the one database. No area has a setting of its own: semantic data, for one, is
  records and goes where the records go.
- The page says the client "should be aware of the differences between strategies in order to make the right
  choice". So the Client checks the choice at startup: a database that has no Concrete Strategy for a strategy
  (ClickHouse for `AuthStore` or `RecordStore`), an unknown value, or `postgres` without a URL stops the start with a
  message naming the variable.
- SQLite keeps today's files and flags (`--trace-db`, `--auth-db`, `--semantic-db`, `OBSERVE_DATA_DIR`); file layout is
  a detail of the SQLite Concrete Strategies.
- The current `OBSERVE_POSTGRES_URL` and `OBSERVE_CLICKHOUSE_*` are replaced by these variables. Nobody runs the
  observer in production yet, so no compatibility layer is kept.

## AuthStore

Domain methods; each Concrete Strategy implements them with its own guarantees (transactions, unique keys, row locks).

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
first two `AuthStore` Concrete Strategies.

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

Rules for the Contexts:

- **No SQL in the logic.** Every read is `get`, `find` or `aggregate`.
- **A field that is filtered, sorted or grouped on is a plain field** of the record. A `json` field is stored and read
  back whole, never queried.
- **No joins.** The logic joins in code; the side it loads is either small (connections, selected workflows, browsers
  of the sessions on a page) or already narrowed by `where` and `limit`.
- **What a `Query` cannot express is computed in code** on rows already narrowed by the database: p95 latency,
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

## Coverage: every table today → strategy

Telemetry tables are not listed: they stay with the existing telemetry strategy, `StorageAdapter` (SQLite `traces`, `spans`,
`first_requests`, `meta`; PostgreSQL `observer_telemetry.traces`, `observer_telemetry.spans`,
`observer_telemetry.first_requests`, `observer_telemetry.metrics`, `observer_telemetry.metadata`; ClickHouse). Also
outside this work: `registrations` (the separate `registration-server`) and `migrate-traces` (reads an SQLite
snapshot). The PostgreSQL tables `observer_auth.owner`, `observer_auth.sessions`, `observer_auth.installation`,
`observer_auth.login_failures` are the current PostgreSQL `AuthStore`.

| Table | Module | Strategy | Key / unique | Operations | Becomes a plain field |
|---|---|---|---|---|---|
| `instance_owner` | `auth/owner-store.ts` | `AuthStore` | singleton | get, create once (1), update (3) | — |
| `owner_sessions` | `auth/owner-store.ts` | `AuthStore` | `token_hash` | insert (2), get by hash and expiry, delete expired, delete all (3) | — |
| `observer_installation` | `auth/owner-store.ts` | `AuthStore` | singleton | get, insert once, update activation | — |
| `mcp_keys` | `mcp/keys.ts` | `AuthStore` | `id`, unique `token_hash` | list, find by hash and expiry, add with limit (5), delete | — |
| `ai_settings` | `settings/ai.ts` | `RecordStore` | singleton | get, put (`json` value) | — |
| `ai_usage_turns` | `settings/ai.ts` | `RecordStore` | `id` | insert/increment (6), aggregate sums by scope/app/time, distinct apps | — |
| `telemetry_settings` | `settings/telemetry.ts` | `RecordStore` | singleton | get, put | — |
| `n8n_connections` | `settings/n8n.ts` | `RecordStore` | `id`, unique `(project, url)` | list by project, get, insert, update if unchanged (7) | selected workflows move to a collection `n8n_workflows` `(connectionId, workflowId, name, active)` instead of the `selection` JSON |
| `n8n_executions` | `settings/n8n-sync.ts`, `n8n-flow-report.ts` | `RecordStore` | `(connectionId, url, id)` | put, aggregate per workflow and time bucket, find durations for p95 (code) | — (already plain) |
| `n8n_failure_events` | `settings/n8n-sync.ts` | `RecordStore` | `(sourceId, url, runId)` | insert once, find, delete | — |
| `n8n_sync_progress` | `settings/n8n-sync.ts` | `RecordStore` | `(connectionId, url, workflowId)` | put, find, conditional commit (8) | — |
| `mqtt_connections` | `settings/mqtt.ts` | `RecordStore` | `id`, unique `(project, url, username)` | list, get, insert, update | — |
| `mqtt_topics` | `settings/mqtt-subscriber.ts` | `RecordStore` | `(connectionId, topic)` | insert else update, find, delete beyond the 500 newest; written through the `TopicWrites` Strategy (in memory: newest message per topic, every 2 s) | — |
| `ingest_rejections` | `settings/ingest-status.ts` | `RecordStore` | singleton (`id: 'last'`) | get, put at most once a minute per reason and instance | — |
| `alert_settings` | `alerts/telegram.ts` | `RecordStore` | singleton | get, put | — |
| `alert_deliveries` | `alerts/telegram.ts` | `RecordStore` | `id` | insert once, update status, find recent | — |
| `alert_rules` | `alerts/rules.ts` | `RecordStore` | `id` | find, insert once, update, delete | — |
| `boards` | `boards/sqlite-store.ts` | `RecordStore` | `id` | get, find, put with version (11), delete | — |
| `board_versions` | `boards/sqlite-store.ts` | `RecordStore` | `(id, version)` | put, find, delete old | — |
| `board_messages` | `boards/sqlite-store.ts` | `RecordStore` | time-ordered id (today auto-increment `seq`) | insert, find by board | — |
| `board_settings` | `boards/sqlite-store.ts` | `RecordStore` | `key` | get, put | — |
| `semantic_checkpoints` | `collector/semantic.ts`, `semantic-goals.ts` | `RecordStore` | `(app, session, seq)`, unique `(app, session, id)` | chained insert (9), find by session, aggregate sessions per time bucket, search | `reason`, `route`, `traceId`, `appVersion`, `actionType`, `interactionStatus`, `generatedStatus`, `prompt` (searched), `hasInteraction`, `componentCount`; the rest stays in `body` |
| `semantic_session_browsers` | `collector/semantic.ts` | `RecordStore` | `(app, session)` | insert once, find for sessions on a page (joined in code) | — |
| `semantic_session_sources` | `collector/semantic.ts` | `RecordStore` | `(app, session)` | insert once, find | — |
| `semantic_feedback` | `collector/semantic-feedback.ts` | `RecordStore` | `id` | insert, update, find by checkpoint and by session | `app`, `sessionId`, `checkpointId` (today `json_extract(body, …)`) |
| `semantic_tasks` | `collector/semantic-feedback.ts` | `RecordStore` | `id` | insert, update, find | — |
| `semantic_goals` | `collector/semantic-goals.ts` | `RecordStore` | `id` | put, find by app | — |
| `semantic_task_jobs` | `collector/semantic-task-jobs.ts` | `RecordStore` | `id`, unique `(task, action, target)` | queue once, claim, finish by token (10), expire leases | — |
| `check_settings` | `checks/management.ts` | `RecordStore` | `name` | find in `position` order; read, check and write in one transaction; put, delete | — |

29 tables: 4 `AuthStore`, 25 `RecordStore`.

## Order of work

Each step is one PR with its own spec, unit tests and a mutation check.

1. **Contract tests** (not part of the pattern: they check that every Concrete Strategy fulfils its Strategy the same
   way). One test suite per Strategy (`test/contract/auth.ts`, `test/contract/records.ts`): every method, the eleven
   atomic cases under concurrency, the `Query` operators, transactions that roll back. Run against an in-memory
   Concrete Strategy first.
2. **Concrete Strategies:** SQLite and PostgreSQL `RecordStore`; `AuthStore` from the current `OwnerData` plus the key
   methods. Both pass the contract suites (PostgreSQL in Docker; `OBSERVE_TEST_POSTGRES_URL`).
3. **Client and configuration** (the variables above, the startup checks). `OBSERVE_OWNER_STORE` and
   `OBSERVE_POSTGRES_URL` go.
4. **Modules become Contexts, one PR each** (field + constructor + `setStrategy`): assistant keys; AI settings and usage; telemetry settings; n8n; MQTT;
   Telegram and alert rules; boards; semantic (3a–3g: the collections one by one, then the Client gives semantic the
   chosen `RecordStore`); the Checks page's test settings (`check_settings`, until then a JSON file beside the traces).
5. **Serverless runtime** for Vercel (a request handler without `listen`, the static UI, background work on ingest and
   a cron endpoint).
6. **Acceptance:** an e2e that saves every kind of data through the API on two instances sharing one database,
   recreates them and finds everything; then the observer deployed on Vercel with Supabase, checked the same way.
7. **BullMQ for the Docker version:** a Concrete Strategy of `TopicWrites` on Redis, selected by `OBSERVE_REDIS_URL`.
   One job per topic with BullMQ deduplication (`replace`, 2 s) and a worker that writes to the `RecordStore`, so
   several observers write a message once; writes survive a restart and are retried. `deploy/observer` gets a compose
   file with Redis.

## Not now

- ClickHouse: its telemetry Concrete Strategy stays in code; user docs do not mention it until it returns, then only
  for `OBSERVE_TELEMETRY_STORAGE`.
- MongoDB: later Concrete Strategies for all three strategies, against the same contract suites.
