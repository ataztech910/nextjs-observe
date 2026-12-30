# A `contains` search ignores case in every alphabet on SQLite

Asked: "1" (fix the SQLite `contains` in its own PR before step 3f3 goes on).

## Why
The Sessions page finds a session by a prompt in any case: "биткоин" finds "Покажи БИТКОИН". Today that works through
the semantic store's own SQLite function `semantic_contains`. In 3f3 the search moves to the `RecordStore` contract's
`contains`, which promises a case-insensitive match. The SQLite Concrete Strategy breaks that promise:
- it builds `instr(lower(column), lower(?))`;
- SQLite's `lower()` changes ASCII letters only, so "биткоин" doesn't find "БИТКОИН".
The in-memory store (JavaScript `toLowerCase`) and PostgreSQL (`lower()` with the database's locale) match it.

## Design
- Each SQLite connection a `SqliteRecordStore` works on, opened or given to `over(db)`, gets the deterministic function
  `record_contains(value, part)`. It is 1 when both are text and `value.toLowerCase()` includes `part.toLowerCase()`,
  as the in-memory store does.
- `contains` in `sqlite-sql.ts` becomes `record_contains(column, ?)`. The function name is exported from there.
- A literal substring, as before: `%` and `_` are plain characters.

## Files
- `packages/next-observer/src/storage/sqlite-sql.ts` — `contains` through `record_contains`
- `packages/next-observer/src/storage/sqlite-record-store.ts` — the function on each connection
- `packages/next-observer/test/sqlite-sql.test.ts` — the SQL text of `contains`
- `packages/next-observer/test/contract/records.ts` — contract test: Cyrillic and accented text found in any case

## Out of scope
- The semantic search itself (3f3).
- Accent-insensitive or normalized matching: "ecole" still doesn't find "École".

## Done when
- `npm test` and `npm run typecheck` pass in `packages/next-observer`. The contract suite runs on the memory store, on
  SQLite and on PostgreSQL against the disposable test server (`OBSERVE_TEST_POSTGRES_URL`).
- Mutation check: `contains` back to `instr(lower(…), lower(?))` → the new contract test fails on SQLite.
- No e2e: nothing user-facing calls the contract's `contains` with such text yet.
- `node scripts/scope/check-pr.mjs` passes.

## Later
- 3f3 goes on: sessions, visits and the visits chart on the checkpoints collection.

Max lines: 80
Status: approved
