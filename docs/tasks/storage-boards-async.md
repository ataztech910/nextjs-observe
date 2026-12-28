# The boards API is async, ready for the records database

Asked: "переедут в адбстракцию а не супабазу" (step 4 of docs/STORAGE_ARCHITECTURE.md: modules become Contexts; boards,
part 1 of 2); "дроби на 2" (moving the boards to the `RecordStore` and making every caller await does not fit one PR).

## Why
Boards live in the `--trace-db` file or in memory, behind a synchronous `BoardStore`. The `RecordStore` they move to
(part 2) is async, so every call into `Boards` has to be awaited. Doing that first, with no change in where boards are
kept, keeps part 2 down to the storage itself.

## Design
- Every `Boards` method is async: `list`, `get`, `create`, `remove`, `home`, `changeHome`, `change`.
- `Boards` gets `messages(id)`, `addMessage(id, message)` and `versions(id)`; callers and tests stop reaching into
  `boards.store`, so part 2 can replace the store without touching them again.
- `BoardStore`, `MemoryBoardStore` and `SqliteBoardStore` stay as they are (part 2 removes them).
- No behaviour change: same routes, answers and storage.

## Files
- `packages/next-observer/src/boards/store.ts` — `Boards` async; `messages`, `addMessage`, `versions`
- `packages/next-observer/src/boards/routes.ts` — awaits `Boards`
- `packages/next-observer/src/boards/builder.ts` — awaits `Boards`
- `packages/next-observer/test/boards.test.ts` — awaits
- `packages/next-observer/test/board-builder.test.ts` — awaits

## Out of scope
- Where boards are stored (part 2).

## Done when
- `npm test` and `npm run typecheck` pass in `packages/next-observer`; the board tests pass unchanged apart from
  `await`, on both the memory and the SQLite store.
- No new test: nothing new to pin. Mutation check: none (no new behaviour); the existing board tests are the check.
- `node scripts/scope/check-pr.mjs` passes.

## Later
- Part 2: `Boards` becomes a Context of the `RecordStore` Strategy (`boards`, `board_versions`, `board_messages`,
  `board_settings` collections, a change and its version in one transaction, `setStrategy`); `BoardStore`,
  `MemoryBoardStore` and `SqliteBoardStore` go; a test with two observers on one store.

Max lines: 380
Status: approved
