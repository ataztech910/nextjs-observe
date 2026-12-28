# Boards live in the chosen records database

Asked: "переедут в адбстракцию а не супабазу" (step 4 of docs/STORAGE_ARCHITECTURE.md: modules become Contexts; boards,
part 2 of 2, after #265).

## Why
Boards are in the `--trace-db` file or in memory, behind their own `BoardStore`. An observer on Vercel next to the
DigitalOcean one on the same database does not see the boards made on the other.

## Design
- `Boards(store: RecordStore, now)` is a Context of the `RecordStore` Strategy with `setStrategy`. Collections, named
  apart from the old SQLite board tables, so a `--trace-db` file that has those keeps them unused instead of breaking
  the new ones:
  - `board_docs`: key `id`; `updatedAt`, `board` (json);
  - `board_doc_versions`: key `(id, version)`; `board` (json); the last 100 per board;
  - `board_chat`: key `id` (random), `boardId`, `order` (start time plus a per-observer fraction), `message`
    (json); index `(boardId, order)`; the last 200 per board;
  - `board_options`: key `key`; `value` (json) — the Overview tab setting.
- A change reads the board, checks its version and saves the board and its version in one transaction, so two
  observers changing one board at once cannot overwrite each other: the second gets 409.
- `BoardStore`, `MemoryBoardStore` and `SqliteBoardStore` (`boards/sqlite-store.ts`) go.
- The Client (`cli.ts`): boards use the chosen `RecordStore`. Without one (no auth file: `--ui-password`, `--demo`),
  they use a SQLite `RecordStore` on the `--trace-db` file, as today, and with no file one in memory. The collector's
  default (tests) is a SQLite `RecordStore` in memory.
- Boards already in a `--trace-db` file of an observer with an auth file are not moved (no live installs).

## Files
- `packages/next-observer/src/boards/store.ts` — `Boards` on `RecordStore`, `setStrategy`; `BoardStore` and `MemoryBoardStore` go
- `packages/next-observer/src/boards/sqlite-store.ts` — deleted
- `packages/next-observer/src/cli.ts` — boards get the `RecordStore`
- `packages/next-observer/src/collector/server.ts` — default boards in memory on `RecordStore`
- `packages/next-observer/test/boards.test.ts` — runs on the memory and SQLite `RecordStore`; new: `setStrategy`
- `packages/next-observer/test/board-builder.test.ts` — boards on a memory `RecordStore`
- `packages/next-observer/test/cli.test.ts` — with an auth file the start line says boards are kept with the settings

## Out of scope
- The semantic data (next step).
- Moving boards from an old `--trace-db` file.

## Done when
- `npm test` and `npm run typecheck` pass in `packages/next-observer`; the board tests pass on the memory and the
  SQLite `RecordStore`.
- New tests:
  - `setStrategy` moves the boards to another store;
  - boards, their versions and the Overview setting survive a restart on a SQLite file.
- Mutation check: `setStrategy` that keeps the cached collections: the strategy test fails.
- e2e on the packed tarball: two observers on one PostgreSQL; a board made on A is listed on B and is in
  `observer_records.board_docs`; no `board*` table in either SQLite file. A `--trace-db` file with the old `boards`
  table (no auth file) still lists, makes and changes boards.
- `node scripts/scope/check-pr.mjs` passes.

## Later
- The concurrency test, split off to keep this PR in budget (next PR): two `Boards` on one store, two changes made at
  once on the same version: one is saved, the other gets 409; mutation: the version check outside the transaction.
- Semantic data in the `RecordStore` (two PRs).

Max lines: 390
Status: approved
