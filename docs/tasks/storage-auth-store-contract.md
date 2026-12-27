# The `AuthStore` Strategy and its contract tests, proven on an in-memory Concrete Strategy

Asked: "сначала формируем аритектуру и проверяем … дальше тестами оборачиваем стратегию затем адаптеры пишем";
"нужно архитектурно добавить слой авторизации отдельно". Step 1 of the order of work in `docs/STORAGE_ARCHITECTURE.md`,
the `AuthStore` half (`RecordStore`: #238, #239).

## Why

The owner account, its sessions, the sign-in limit, the installation and the assistant keys are a separate strategy,
`AuthStore`. Every Concrete Strategy of it (SQLite, PostgreSQL, later MongoDB) must behave the same, including the
atomic places 1–5 of the architecture doc. The contract suite fixes that before the Concrete Strategies are changed.

## Files

- `packages/next-observer/src/storage/auth-store.ts`: new. `AuthStore extends OwnerData` (the existing interface in
  `auth/owner-store.ts`, unchanged) with the key methods from the architecture doc: `listKeys()`,
  `keyProject(tokenHash, now)`, `addKey(key, now, limit)` (removes expired keys, then adds unless `limit` keys remain;
  false at the limit), `deleteKey(id)` (false when it does not exist); `McpKeyRow` = `McpKeyView` + `tokenHash`.
  Types only, nothing imports it yet.
- `packages/next-observer/test/contract/auth.ts`: new. `authStoreContract(name, open)`. What it pins:
  - no owner at first; `createOwner` true once and then false, the first owner and only its session kept;
  - a session counts until `expiresAt`, `endSession` ends it, `replaceHash` ends the replaced one;
  - `startSession` only with the current password hash; `resetPassword` changes it and ends every session;
  - the installation id is stable; `activateInstallation` stores the key;
  - failures count inside the window that started at the first failure, start again after it, `clearFailures`
    resets them;
  - keys: listed newest first; `keyProject` only for a stored, unexpired hash; at the limit `addKey` is false, an
    expired key frees its slot; `deleteKey` true once;
  - concurrency: of two concurrent `createOwner`s exactly one is true; 10 concurrent `addFailure`s count 10;
    `limit + 5` concurrent `addKey`s add exactly `limit`.
- `packages/next-observer/test/contract/memory-auth-store.ts`: new. The in-memory Concrete Strategy, test only, not
  offered to users.
- `packages/next-observer/test/auth-store-contract.test.ts`: new. Runs the suite on it.

## Out of scope

- Making `SqliteOwnerData` and `PostgresOwnerData` Concrete Strategies of `AuthStore` (with the key methods) and running
  this suite on them: step 2. `McpKeys`, `OwnerAuthStore`, the Client, any Context. No existing file changes.

## Done when

- `npx vitest run test/auth-store-contract.test.ts` passes; `npm test` and `npm run typecheck` pass.
- Mutation checks, each must fail the suite: `createOwner` replacing an existing owner; `resetPassword` keeping the
  sessions; the failure window not restarting; `addKey` yielding between the count and the insert (limit exceeded).
- Scope check passes.

## Later

- Step 2: the SQLite and PostgreSQL Concrete Strategies of `RecordStore` and `AuthStore` against these suites.

Max lines: 400
Status: approved
