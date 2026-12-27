# The `RecordStore` Strategy, part 1b: writing, aggregates and transactions, in the contract suite

Asked: "сначала формируем аритектуру и проверяем … дальше тестами оборачиваем стратегию затем адаптеры пишем".
Step 1 of the order of work in `docs/STORAGE_ARCHITECTURE.md`, second of the two agreed PRs (1a, #238, did reading).

## Why

The Contexts need conditional writes, counters, unique keys and transactions (the eleven atomic places in the
architecture doc). The contract suite fixes their behaviour once, before any database code, so every Concrete Strategy
(SQLite, PostgreSQL, later MongoDB) behaves the same.

## Files

- `packages/next-observer/src/storage/record-store.ts`: add `AggregateOp`, `Aggregation`, `CollectionSchema.unique`,
  `Collection.aggregate`, `insert`, `update`, `increment`, `delete`, `put` refusing a unique conflict, and
  `RecordStore.transaction`.
- `packages/next-observer/test/contract/records.ts`: add to the suite:
  - `aggregate` with and without `groupBy`: `count`, `sum`, `min`, `max`, `countDistinct`; over no rows `count` and
    `countDistinct` are 0 and the others null; with `groupBy` and no rows, no groups; ordered by an aggregate name;
  - `put` replaces by key and throws on a unique conflict with another key; `insert` false on a key or unique
    conflict, nothing changed; a unique set with a null field does not conflict;
  - `update` returns the matched count; a key field throws; two matched records set to one unique value throw and
    change nothing; `increment` adds (null counts as 0); `delete` returns the count;
  - concurrency: of two concurrent `insert`s with one key exactly one is true; of two concurrent conditional `update`s
    on the same old value exactly one matches; 20 concurrent `increment`s add 20;
  - `transaction`: returns its result, commits all writes, a throw rolls back every write in it; two concurrent
    read-then-write transactions on one counter end at +2 (serializable; the PostgreSQL Concrete Strategy will need
    e.g. a transaction-level lock);
  - after `close()` every call throws.
- `packages/next-observer/test/contract/memory-record-store.ts`: the same methods in the in-memory Concrete Strategy;
  transactions run whole through the queue and roll back from a snapshot.

## Out of scope

- `AuthStore` and its suite (next PR), the SQLite and PostgreSQL Concrete Strategies (step 2), the Client and the
  variables (step 3), any Context. No other file changes.

## Done when

- `npx vitest run test/record-store-contract.test.ts` passes; `npm test` and `npm run typecheck` pass.
- Mutation checks, each must fail the suite: `insert` true on a conflict; no rollback on a throw; transactions not
  serialized (counter ends at +1); `update` checking unique sets only against the table, not the other changed records.
- Scope check passes.

## Later

- `AuthStore` interface and its contract suite, run on the current `SqliteOwnerData` / `PostgresOwnerData` plus key
  methods.

Max lines: 400
Status: approved
