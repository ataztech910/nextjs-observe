# The sign-in attempt limit is shared by every instance when the owner lives in PostgreSQL

Asked: "Observer itself on Vercel/Netlify" (track B), then "ок" to the plan. Step B1.1c, after #234
(`OBSERVE_OWNER_STORE=postgres`).

## Why

After 12 failed sign-ins or setup codes within a minute the observer answers 429 for the rest of that minute. The
counter lives in the memory of one process. On Vercel or Netlify every instance, and every cold start, has its own
counter, so a password guesser gets 12 tries per instance instead of 12 in all. With the owner in PostgreSQL the
counter moves to the same database and is shared; with SQLite it stays in memory, as today.

## Files

- `packages/next-observer/src/auth/owner-store.ts`: `OwnerData` gets `failures(now, windowMs)`, `addFailure(now,
  windowMs)` and `clearFailures()`. `SqliteOwnerData` keeps the counter in memory. `OwnerAuthStore` asks `OwnerData`
  instead of its own fields; the in-process "one attempt at a time" check stays. The window starts at the first
  failure (today it starts at the first attempt after the previous window), the same in both stores.
- `packages/next-observer/src/auth/postgres-owner-data.ts`: table `observer_auth.login_failures` (one row: window
  start, count). `addFailure` is one atomic `INSERT … ON CONFLICT DO UPDATE` that starts a new window when the old one
  is over; `failures` reads the count of a window that is not over; `clearFailures` deletes the row.
- `packages/next-observer/test/owner-auth.test.ts`: new test: 12 wrong passwords, then the right one gets 429; a minute
  later it signs in; a success clears the count.
- `packages/next-observer/test/owner-postgres.test.ts`: new test: 6 wrong passwords on one instance and 6 on another,
  then the right password gets 429 on both; a minute later it signs in.

## Out of scope

- The limit itself (12 per minute) and the 429 message do not change.
- The in-process check that allows one sign-in at a time stays per instance.
- No per-IP limits, no lockout notifications.
- Settings, integrations, alerts, boards, semantic store (B1.2–B1.5).

## Done when

- `npm test` and `npm run typecheck` pass in `packages/next-observer`; `test/owner-postgres.test.ts` passes against
  a local PostgreSQL in Docker.
- Mutation checks: `PostgresOwnerData.failures` returning 0 makes the shared-limit test fail; the SQLite store not
  counting failures makes the new SQLite test fail.
- Docker e2e on an image built from this branch's packed tarball, two containers on one database with
  `OBSERVE_OWNER_STORE=postgres`: 12 wrong logins on A, then the right login on B gets 429; the #234 e2e still passes.

## Later

- B1.2–B1.5: settings, integrations, alerts and boards, semantic store in PostgreSQL.

Max lines: 200
Status: approved
