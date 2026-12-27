# The owner store reads and writes through an async interface (no change in behaviour)

Asked: "Observer itself on Vercel/Netlify" (track B), then "ок" to the plan. Step B1.1a: the first half of moving the
owner account to PostgreSQL. B1.1b adds the PostgreSQL implementation.

## Why

On Vercel or Netlify the observer has no persistent disk, so the owner account, its sign-in sessions and the
installation's activation have to live in PostgreSQL. Today `OwnerAuthStore` (`src/auth/owner-store.ts`) reads them
synchronously from `node:sqlite`: `status(token)`, `installation()`, `ownerEmail`, `signOut(token)` and the transactions
inside `setup`, `signIn` and `resetPassword`. A PostgreSQL client only answers asynchronously, so these calls must
become async first, with their callers awaiting them. Doing that alone, on the existing SQLite data, keeps the next
step small: B1.1b only adds a second implementation of the same interface.

## Files

- `packages/next-observer/src/auth/owner-store.ts`: a small `OwnerData` interface (async: read the owner, the installation, check a session,
  create the owner with its first session, start a session, reset the password, end a session) and its SQLite
  implementation, with the SQL that is there today. `OwnerAuthStore` keeps the password hashing, validation, the
  setup code and the attempt limit, and calls `OwnerData`. `status`, `installation`, `activateInstallation`, `ownerEmail`
  (now a method) and `signOut` return promises. The settings stores (`telegramAlerts()`, `mcpKeys()`, …) keep the
  SQLite database as today.
- `packages/next-observer/src/collector/server.ts`: `await` the owner calls (`/api/auth/status`, the owner gate, sign-out).
- `packages/next-observer/src/cli.ts`: `await` the sign-out after provisioning the owner.
- `packages/next-observer/src/registration/client.ts`: read the installation id in `connect`, `await` the installation, the owner email and
  the activation.
- `packages/next-observer/test/owner-auth.test.ts`: `await` the calls that became async. No other test changes.

## Out of scope

- The PostgreSQL implementation and its switch (B1.1b)
- The settings stores in the same SQLite file (B1.2, B1.3)
- Changing any behaviour: the same SQL, the same responses, the same attempt limit (12 a minute, one at a time)

## Done when

- `npm test` and `npm run typecheck` pass in `packages/next-observer`, with only the `await` changes in the tests.
- The local e2e from step 1 (`deploy/observer`, image built from the packed tarball of this branch) passes: owner
  provisioned, sign-in, `/api/auth/status`, restart keeps the owner.
- Mutation check: in the SQLite `OwnerData`, a session check that ignores the expiry makes the expired-session test fail.

## Later

1. B1.1b: `OwnerData` on PostgreSQL, with an explicit switch so installations that already use `OBSERVE_POSTGRES_URL`
   for traces keep their owner; the attempt limit in the database
2. B1.2–B1.5: settings, Telegram/n8n/MQTT, alerts and boards, Semantic sessions in PostgreSQL
3. B2: the observer as a Vercel function and a Netlify server; background work on ingest and cron
4. B3: Deploy to Vercel and Deploy to Netlify buttons with a free Neon database

Max lines: 300
Status: approved
