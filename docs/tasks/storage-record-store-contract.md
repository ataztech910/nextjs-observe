# The `RecordStore` Strategy and its contract tests, part 1a: reading, proven on an in-memory Concrete Strategy

Asked: "сначала формируем аритектуру и проверяем … дальше тестами оборачиваем стратегию затем адаптеры пишем".
Step 1 of the order of work in `docs/STORAGE_ARCHITECTURE.md`. `RecordStore` is split in two PRs to stay under 400
lines (agreed): 1a reading (this one), 1b writing and transactions. `AuthStore` follows.

## Why

Every Concrete Strategy (SQLite, PostgreSQL, later MongoDB) must behave the same, or a Context works on one database
and breaks on another. The contract suite fixes that behaviour once, before any database code. It is proven on an
in-memory Concrete Strategy, which exists only for that and is not offered to users.

## Files

- `packages/next-observer/src/storage/record-store.ts`: new. The Strategy interface from the architecture doc, reading
  part: `Value`, `Condition`, `Where`, `Query`, `FieldType`, `CollectionSchema`, `Collection<T>` with `get`, `find`,
  `put`, and `RecordStore` with `collection`, `close`. Types only, nothing imports it yet.
- `packages/next-observer/test/contract/records.ts`: new. `recordStoreContract(name, open)`: one vitest suite any
  Concrete Strategy must pass. What it pins:
  - field types come back as written (`text`, `integer`, `real`, `boolean`, `json`); a field not set comes back
    null; a returned record is a copy; `get` of a missing key is undefined;
  - `find` with every `Condition` operator (`eq`, `ne` also matching null, `gt`, `gte`, `lt`, `lte`, `in`, `isNull`,
    `contains` case-insensitive and literal for `%` and `_`);
  - `orderBy` on several fields (nulls first ascending, last descending), `limit`, `offset`;
  - an unknown field in a record or a query, and a `json` field in a query, are refused.
- `packages/next-observer/test/contract/memory-record-store.ts`: new. The in-memory Concrete Strategy for these
  methods: a map per collection, copies on read and write, every call run in order through one queue.
- `packages/next-observer/test/record-store-contract.test.ts`: new. Runs the suite on the in-memory Concrete Strategy.

## Out of scope

- 1b: `aggregate`, `insert`, `update`, `increment`, `delete`, unique field sets, `transaction`, concurrency and the
  `close` test. `AuthStore` and its suite, the SQLite and PostgreSQL Concrete Strategies (step 2), the Client and the
  variables (step 3), any Context. No existing file changes.

## Done when

- `npx vitest run test/record-store-contract.test.ts` passes; `npm test` and `npm run typecheck` pass.
- Mutation checks, each must fail the suite: `contains` case-sensitive; `ne` not matching null; nulls last
  ascending; `get` returning the stored record instead of a copy.
- Scope check passes.

## Later

- 1b: writing, aggregates and transactions, as described in the agreed split.
- `AuthStore` interface, its contract suite, run on the current `SqliteOwnerData` / `PostgresOwnerData` plus key
  methods.
- SQLite and PostgreSQL `RecordStore` Concrete Strategies against this suite.

Max lines: 400
Status: approved
