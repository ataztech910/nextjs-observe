# Records can be searched with "or", counted with a filter and kept by their aggregates (step 3f2 of the semantic move)

Asked: "1" (the choice of how the session list's search works on `RecordStore`: extend the contract with `or`, a
filtered count and `having`, instead of a summary collection).

## Why
The Sessions page lists sessions newest first and finds them by text. Today it is one SQLite query over the
checkpoints, per session: the session is kept when it was updated since a time and its id, a prompt or a route contains
the text. `RecordStore.aggregate` can't do that yet:
- `Where` is AND-only, so it can't say "the id, the prompt or the route contains";
- `count` counts every record of a group, so it can't count only the matching checkpoints;
- nothing keeps or drops a group by its aggregates.
Without these the list would read every checkpoint into JavaScript. On Supabase that is the whole table.

## Design
- `Query` gets `or?: Where[]`. A record must match `where` and at least one of the `or` items; an empty list matches
  nothing. It works in `find` and `aggregate`. `update`, `increment` and `delete` keep `Where` only.
- `count` gets an optional filter: `{ count: true, where?: Where, or?: Where[] }` counts only the records of the group
  that match it, with the same rules. Over no matching records it is 0.
- `Aggregation` gets `having?: Record<string, Condition>`.
  - It keeps only the result rows whose aggregates match.
  - Its keys are aggregate names of the same call.
  - The operators are `eq`, `ne`, `gt`, `gte`, `lt`, `lte` and `isNull`, or a plain value.
  - An unknown name or another operator is refused.
  - It is applied before `orderBy`, `limit` and `offset`.
- Concrete Strategies:
  - SQLite and PostgreSQL:
    - `or` becomes `(… OR …)` in `WHERE`;
    - the filtered count is `COUNT(*) FILTER (WHERE …)`;
    - `having` becomes `HAVING` with the aggregate expressions repeated.
  - The in-memory test store does it in code.
  - The SQL helpers get one shared function for a `where` plus `or` condition; `whereSql` uses it.
- The session list's query would then be:
  - `where` app, session and automated;
  - `groupBy` app and session;
  - aggregates count, min and max timestamp, and `matches` = the count of checkpoints whose session, prompt or route
    contains the text;
  - `having` max timestamp `gte` since and `matches` `gt` 0.
- Nothing calls these yet. The session list moves in 3f3.

## Files
- `packages/next-observer/src/storage/record-store.ts` — `or` in `Query`, the filtered `count`, `having`, documented
- `packages/next-observer/src/storage/sqlite-sql.ts` — the shared `where` plus `or` condition
- `packages/next-observer/src/storage/sqlite-record-store.ts` — `or`, the filtered count and `having` in SQL
- `packages/next-observer/src/storage/postgres-sql.ts` — the shared `where` plus `or` condition
- `packages/next-observer/src/storage/postgres-record-store.ts` — `or`, the filtered count and `having` in SQL
- `packages/next-observer/test/contract/memory-record-store.ts` — the same in code
- `packages/next-observer/test/contract/records.ts` — contract tests:
  - `or` in `find` and `aggregate`, together with `where`, and the empty list;
  - the filtered count with `where` and with `or`, a group with no matching records gives 0;
  - `having` on a count and on a max, with `orderBy`, `limit` and `offset`, and with `bucket`;
  - the refusals: an unknown name, another operator, a json field in a filter.

## Out of scope
- The semantic code: the session list and the other semantic queries move in 3f3 and 3f4.
- `or` in `update`, `increment` and `delete`; nested `or`; `having` on group fields.

## Done when
- `npm test` and `npm run typecheck` pass in `packages/next-observer`. The contract suite runs on the memory store and
  on SQLite, and on PostgreSQL against the disposable test server (`OBSERVE_TEST_POSTGRES_URL`).
- Mutation checks, each on SQLite:
  - `or` joined with AND → the `or` contract test fails;
  - the count filter left out → the filtered count test fails;
  - `having` left out → the `having` test fails.
- No e2e on the tarball: there is no user-facing change yet (3f3 has the e2e of the session list).
- `node scripts/scope/check-pr.mjs` passes.

## Later
- 3f3: applications, visits, the chart (with `bucket`), the session list and its index on `RecordStore`.
- 3f4: activity and goal evidence in JavaScript, goal sessions on the collection, `DatabaseSync` leaves `SemanticGoals`.
- 3g: the Client gives semantic the chosen `RecordStore`.

Max lines: 300
Status: approved
