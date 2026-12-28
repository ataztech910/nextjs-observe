# Records can be counted by time bucket (step 3a of the semantic move to `RecordStore`)

Asked: "1 надежнее наверное" (the choice of how the Overview's visits chart counts by time on `RecordStore`: in the
database, by a new aggregation of the contract, not in JavaScript).

## Why
The Overview's visits chart counts, for each time bucket, the visits that had a checkpoint in it and their browsers.
Today it is one SQLite query: `GROUP BY CAST((timestamp - from) / size AS INTEGER)`. `RecordStore.aggregate` groups by
plain fields only, so on `RecordStore` the chart would have to read every checkpoint of the window into JavaScript.
On Supabase that can be hundreds of thousands of rows. The database should count them, as it does now.

## Design
- `Aggregation` gets an optional `bucket: { field, fromMs, sizeMs, count }`.
  - `field` is an `integer` or `real` field.
  - Only records with `fromMs <= field <= fromMs + count * sizeMs` are aggregated.
  - Each row of the result carries `bucket`, the bucket's number from `0` to `count - 1`, computed as
    `floor((field - fromMs) / sizeMs)`. A value on the end of the window falls in the last bucket, as in today's chart.
  - It combines with `groupBy`, `where`, `orderBy` (by `bucket` too), `limit` and `offset`.
  - The call is refused for a text, boolean or json field; a `sizeMs` that is not positive; a `count` that is not a
    positive integer; and a collection that has its own field named `bucket`.
- Concrete Strategies: SQLite and PostgreSQL compute the bucket in SQL. The in-memory test store does it in code.
- Nothing calls it yet. The checkpoints move in step 3b.

## Files
- `packages/next-observer/src/storage/record-store.ts` — `bucket` in `Aggregation`, documented
- `packages/next-observer/src/storage/sqlite-record-store.ts` — the bucket in SQL
- `packages/next-observer/src/storage/postgres-record-store.ts` — the bucket in SQL
- `packages/next-observer/test/contract/memory-record-store.ts` — the bucket in code
- `packages/next-observer/test/contract/records.ts` — contract tests: buckets alone and with `groupBy`, a fractional
  `sizeMs`, the end of the window in the last bucket, records outside the window and nulls left out, the refusals

## Out of scope
- The semantic code: checkpoints, sessions and the chart stay on the `--semantic-db` file until step 3b.
- Other aggregations: percentiles, joins.

## Done when
- `npm test` and `npm run typecheck` pass in `packages/next-observer`. The contract suite runs on the memory store and
  on SQLite, and on PostgreSQL against a disposable test server (`OBSERVE_TEST_POSTGRES_URL`).
- Mutation check: SQLite without the clamp to `count - 1` → the "end of the window falls in the last bucket" contract
  test fails.
- No e2e on the tarball: there is no user-facing change yet (step 3b has the e2e of the chart).
- `node scripts/scope/check-pr.mjs` passes.

## Later
- Step 3b: checkpoints, browsers and session sources on `RecordStore` (the browser is written onto each checkpoint at
  `append`, so the chart needs no join); the visits chart counts with `bucket`.
- Steps 4–7 as in docs/tasks/storage-semantic-records.md.

Max lines: 160
Status: approved
