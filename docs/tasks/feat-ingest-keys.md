# Ingest keys created by the owner: the API (step B1 of 3)

Asked: "Возьмите ключ: … может создавать его прямо из обзервера в настройках ? и проверсять статус соединения с сайтом"
(step A, the connection status, is merged), then "любой" for the next step from the list.

## Why
Today the app's ingest key is only `OBSERVE_API_KEY`. The owner has to invent a long random value, set it on the
observer and redeploy before an app can send telemetry. Step B lets the owner create a key in Settings → Connect your
app, see it once, and revoke it. B is three PRs:

- **B1 (this one): the API.** Keys are kept in the chosen database, and ingest (`/v1/traces`, `/v1/metrics`) accepts them.
- **B2:** the Settings UI, with create, show once, list and revoke. Plus a docs page with a screenshot and the README line.
- **B3:** `OBSERVE_API_KEY` becomes optional on a public observer, and the Vercel button asks for 2 variables. The
  other app endpoints (semantic sessions, AI usage, external alerts) accept created keys too.

## What B1 does
- `IngestKeys` (a Context over `RecordStore`, like `IngestRejections`) manages the keys.
  - **Create:** a label (1–80 characters) gives a token `obs_ingest_<43 base64url characters>`, returned once.
  - **Storage:** only its SHA-256 is kept, with the id, the label and the creation time. At most 20 keys.
  - **List and revoke** work by id. The list never has the token or the hash.
- The keys are in a new collection, `ingest_keys`, in the settings database. This is an addition to the storage
  schema, it changes no existing table. It needs the owner, like the other settings.
- **Ingest:** a key is required when `OBSERVE_API_KEY` is set **or** at least one created key exists. A request passes
  with either one. With neither, ingest is open, as it is now.
- **Cache:** each instance keeps the set of hashes in memory for 30 s, so a request does not read the database.
  - Create and revoke refresh it at once on the instance that made them.
  - Other instances (Vercel) pick up a change within 30 s. A revoked key may still pass there for up to 30 s.
- **New API:** `GET /api/settings/ingest-keys` returns the list. `POST` takes `{action:'create',label}` and returns the
  list plus `token`, or `{action:'revoke',id}`. The owner only, same origin, like `/api/settings/mcp`.
- `GET /api/settings/connect`: `ingestKey` is `true` also when only created keys exist.

## Files
- `packages/next-observer/src/settings/ingest-keys.ts` — new: `IngestKeys` (create, list, revoke, accepts, required, the 30 s cache)
- `packages/next-observer/src/collector/server.ts` — the `ingestKeys` option, the ingest check, the new route, `ingestKey` in the connect view
- `packages/next-observer/src/cli.ts` — pass `new IngestKeys(records)` next to `IngestRejections`
- `packages/next-observer/test/ingest-keys.test.ts` — new: the Context and the HTTP API

## Out of scope
- The UI, the docs page and the README line (B2).
- Making `OBSERVE_API_KEY` optional at start, the Vercel template, and the other app endpoints (B3).
- `next-observe` (the APM agent): it already sends `OBSERVE_API_KEY` as `x-api-key`, and a created key is used the same way.
- Key expiry and "last used": not in B.

## Done when
- The Context tests pass:
  - create returns the token once and keeps only the hash;
  - the list has no token or hash;
  - revoke removes the key;
  - the 21st key is refused;
  - a wrong label is refused;
  - another instance sees a new key after 30 s (fake clock) and not before.
- The HTTP tests pass:
  - a created key passes `/v1/traces`; a revoked key, no key and a wrong key get 401;
  - `OBSERVE_API_KEY` still passes while created keys exist;
  - with no keys at all ingest stays open;
  - the routes answer 401 without the owner's session.
- The mutation checks fail the new tests: ingest ignores created keys; the cache never refreshes.
- `npm test` and `npm run typecheck` pass.
- e2e on the packed tarball (`collector --auth-db`, SQLite):
  - sign in, create a key through the API;
  - a trace with that key → 200; without it → 401;
  - revoke → 401;
  - the connect view says `ingestKey: true`, then `false` after the revoke.

## Later
- B2 and B3 above.
- The `/deploy` page TODO cards, Redis and BullMQ for Docker.

Max lines: 300
Status: approved
