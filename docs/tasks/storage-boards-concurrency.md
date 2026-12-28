# Two observers changing one board at once: one change is saved, the other gets 409

Asked: "нет и хватит это спрашивать - дроби на 2" (the concurrency test split off #266, boards on `RecordStore`).

## Why
Since #266 a board change reads the board, checks its version and saves it in one transaction, so two observers on one
database cannot overwrite each other. No test pins that yet: with the version check moved out of the transaction, every
test still passes.

## Files
- `packages/next-observer/test/boards.test.ts` — new: a store with slow board reads, and a test with two `Boards` on one
  store making two changes at once on the same version

## Out of scope
- Any change to `src/`.
- Two processes on one SQLite file (one process with two connections blocks its own event loop on the busy wait); the
  two-process case is the PostgreSQL e2e of #266.

## Done when
- `npm test` passes in `packages/next-observer`; the new test passes on the memory and the SQLite `RecordStore`, five
  runs in a row.
- The test: a board made on A is listed on B; two renames at once on the same version: one is saved, the other gets
  409; the board ends one version up.
- Mutation check: the version check outside the transaction (`apply` on the cached collections, no transaction): the
  test fails on both stores.
- `node scripts/scope/check-pr.mjs` passes.

## Later
- Semantic data in the `RecordStore` (two PRs).

Max lines: 60
Status: approved
