# The owner account and its sessions can live in PostgreSQL (OBSERVE_OWNER_STORE=postgres)

Asked: "Observer itself on Vercel/Netlify" (track B), then "ок" to the plan. Step B1.1b, after the async owner store
interface (#233).

## Why

On Vercel or Netlify the observer has no persistent disk: the SQLite owner database (`traces.sqlite.auth.sqlite`)
is lost on every cold start, and every instance has its own. The owner would have to be provisioned again each time,
sessions would not survive, and a sign-in on one instance would not be known to the next. With
`OBSERVE_OWNER_STORE=postgres` the owner, the sessions and the installation id are kept in the PostgreSQL database
from `OBSERVE_POSTGRES_URL`, shared by every instance.

The switch is explicit: people who already use `OBSERVE_POSTGRES_URL` for traces keep their owner in SQLite, exactly
as today. Without the switch nothing changes.

## Files

- `packages/next-observer/src/auth/postgres-owner-data.ts`: new. `PostgresOwnerData implements OwnerData`: schema
  `observer_auth` (tables `owner`, `sessions`, `installation`, created under an advisory lock like the telemetry
  schema), a small `pg` pool, the same rules as SQLite: one owner row, sessions with expiry, expired ones removed
  when a session is created; `createOwner` and `startSession` in one transaction, `startSession` locks the owner row
  (`FOR UPDATE`) to compare the password hash; `close()` ends the pool.
- `packages/next-observer/src/auth/owner-store.ts`: `OwnerData` gets `close()`. `OwnerAuthStore.open(path, { postgresUrl })`
  (async): the owner data from PostgreSQL, the setup code only when it has no owner yet. The settings stores keep the
  SQLite database at `path`. `close()` returns a promise.
- `packages/next-observer/src/cli.ts`: read `OBSERVE_OWNER_STORE` (`sqlite`, the default, or `postgres`; `postgres`
  needs `OBSERVE_POSTGRES_URL`, other values are an error) for `start`/`dev`/`collector` and for
  `owner reset-password` (which then needs no existing SQLite file). Provisioning from `OBSERVE_OWNER_EMAIL`: a 409
  because another instance created the owner a moment earlier is not an error. `await` the owner store's `close()`.
- `packages/next-observer/test/owner-postgres.test.ts`: new, runs only with `OBSERVE_TEST_POSTGRES_URL` (a disposable
  server; each run uses its own database and drops it): restart keeps the owner and the session; an expired
  session is rejected; a session from one store is valid in a second store on the same database (two instances);
  two stores provisioning at the same time end with one owner; reset password ends the sessions in both.
- `packages/next-observer/test/cli.test.ts`: `OBSERVE_OWNER_STORE=postgres` without `OBSERVE_POSTGRES_URL`, and an
  unknown value, fail with a clear message.
- `packages/next-observer/README.md`: `OBSERVE_OWNER_STORE` in the variables table and two sentences under the
  PostgreSQL section: what moves, what stays in the local SQLite file for now (settings).

## Out of scope

- The sign-in attempt limit stays in memory per instance (B1.1c moves it to the database).
- Settings (AI, telemetry, MCP keys, Telegram, n8n, MQTT), alerts, boards and the semantic store stay in SQLite
  (B1.2–B1.5).
- No migration of an existing SQLite owner to PostgreSQL: switching means provisioning the owner again.
- No serverless handler, no deploy buttons (B2, B3). No change to the Docker image or `start.sh`.

## Done when

- `npm test` and `npm run typecheck` pass in `packages/next-observer` (the PostgreSQL test is skipped without the
  variable) and `test/owner-postgres.test.ts` passes against a local PostgreSQL in Docker.
- Mutation checks: `hasSession` in `PostgresOwnerData` ignoring the expiry makes the expired-session test fail;
  `createOwner` without `ON CONFLICT DO NOTHING`/row count makes the parallel provisioning test fail.
- Docker e2e on an image built from this branch's packed tarball, PostgreSQL, no volume, `OBSERVE_OWNER_STORE=postgres`:
  two containers started at the same time against the same database both come up healthy with one owner; a login
  cookie from container A is accepted by container B (`/api/auth/status` shows the email); after both are removed
  and a new one starts, the owner and the cookie are still valid; `owner reset-password` in a container ends the
  session. Without the switch, the step 1 e2e still passes (owner in SQLite).

## Later

- B1.1c: the sign-in attempt limit in the database, shared by all instances.
- B1.2–B1.5: settings, integrations, alerts and boards, semantic store in PostgreSQL.

Max lines: 380
Status: approved
