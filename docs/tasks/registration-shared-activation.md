# An activation on one observer counts for every observer on the same database

Asked: "Observer на Vercel использует ту же базу" (acceptance stage 2; found in the e2e of #286)

## Why
Two observers share one database (two Vercel function instances, or the two-instance acceptance of step 6). The
owner activates the installation on B. A still answers `registrationRequired: true` and keeps every page and API
locked behind `/activation`: `InstallationRegistration` (`src/registration/client.ts`) reads the stored activation key
once, in `connect`, and from then on only remembers what this process applied itself. A stays locked until it
restarts; on Vercel, until its function instance is recycled.

## Design
- `required` becomes `async required(): Promise<boolean>`. Once activated it answers `false` from memory, as now.
  Until then it reads the stored key and the owner's email again and verifies them, so a key applied by another
  observer counts at once. `connect` uses it too.
- `sendKey` and `apply` ask it the same way.
- `server.ts`: the four checks of `registration?.required` await `registration?.required()`.

## Files
- `packages/next-observer/src/registration/client.ts` — `required()` re-reads the stored key until activated
- `packages/next-observer/src/collector/server.ts` — await `required()`
- `packages/next-observer/test/registration.test.ts` — `required()` awaited; new test: two observers on one owner database, the key applied on one unlocks the other

## Out of scope
- Revoking an activation (once activated, an observer stays activated until restart, as now).

## Done when
- `npm test` and `npm run typecheck` pass.
- New test: two `OwnerAuthStore`s on one SQLite file, each with its `InstallationRegistration` connected before the
  activation; the key applied through one; the other answers `required()` false without reconnecting.
- Mutation: `required()` answers from memory only → the new test fails.
- e2e: the serverless e2e of #286 (two instances on the test PostgreSQL): after activating on B, A answers
  `registrationRequired: false` and lists the traces.

## Later
- 5c: background work on ingest and a cron endpoint.

Max lines: 80
Status: approved
