# Settings → "Connect your app": the observer's address, the key's state and whether the site's telemetry arrives

Asked: "может создавать его прямо из обзервера в настройках ? и проверсять статус соединения с сайтом" → the owner
chose: first the status (this step, A), then keys created in Settings (step B).

## Why
After deploying the observer, the owner has to give the app two values and then find out whether it works. Today the
observer shows neither: its address and ingest key live only in the deploy's variables, and when the app sends with a
wrong or missing key the requests are refused (401) where nobody sees them. The only sign is an empty Traces page.

## Design
- New Settings section **Connect your app** (`/settings?section=connect`), owner only like the other sections:
  - **Address**: the observer's public origin (`OBSERVE_PUBLIC_URL`, or the origin the page was opened at), with a copy
    block for the app: `OBSERVE_ENDPOINT=<address>` and `OBSERVE_API_KEY=<the value of OBSERVE_API_KEY>` (the key itself
    is never sent to the browser).
  - **Ingest key**: "set" or "not set" (then anyone who reaches the observer can send telemetry).
  - **Telemetry from your app**: per service (`getServices()`: server and `…-browser` are separate services) the time
    of its last span and its span count; "Receiving" when the last span is under 5 minutes old, "Quiet since …" when
    older, "No telemetry yet" without services.
  - **Last rejected request**: time and reason, "no key" or "wrong key", or "none".
- `GET /api/settings/connect` returns `{ endpoint, ingestKey: boolean, services: [{ name, lastSeenMs, spanCount }],
  rejected: { at, reason: 'missing' | 'wrong' } | null }`.
- Rejected requests are kept in the chosen database, so every function instance on Vercel sees them: a `RecordStore`
  collection `ingest_rejections` with one row (`id: 'last'`, `at`, `reason`). Ingest writes it when it answers 401 for
  the key, at most once a minute per reason and instance (per reason: a "no key" right after a "wrong key" is news), so
  refused traffic cannot turn into a database write per request.
- `src/settings/ingest-status.ts`: `IngestRejections` (a Context of `RecordStore`, as `MqttSettings`): `record(reason)`
  with the throttle, `last()`. Built in `cli.ts` next to n8n/MQTT and passed to the collector as `ingestRejections`.

## Files
- `packages/next-observer/src/settings/ingest-status.ts` — new: `IngestRejections`
- `packages/next-observer/src/collector/server.ts` — record a 401 for the key; `GET /api/settings/connect`
- `packages/next-observer/src/cli.ts` — build `IngestRejections` from the records store
- `packages/next-observer/test/ingest-status.test.ts` — new: record, throttle, last; the endpoint (key set/not set, services, wrong/missing key)
- `packages/next-observer/ui/src/api.ts` — the view type and `api.connectSettings`
- `packages/next-observer/ui/src/pages/connect-settings.tsx` — new: the section
- `packages/next-observer/ui/src/pages/settings-page.tsx` — the section in the tabs
- `packages/next-observer/ui/src/router.tsx` — `section=connect` in the search
- `packages/next-observer/README.md` — one line under Settings
- `docs/STORAGE_ARCHITECTURE.md` — the `ingest_rejections` row; 29 tables, 25 `RecordStore`

## Out of scope
- Creating or revoking keys in Settings, `OBSERVE_API_KEY` optional (step B).
- A history of rejections or of accepted batches; per-service rejections (a refused request names no service we trust).
- Metrics ingest status (traces only, as the services list).

## Done when
- Unit tests: one rejection recorded and read back; a second within a minute is not written; "missing" vs "wrong";
  the endpoint answers the key state, services and the last rejection, and refuses without an owner session.
- Mutation checks: without the record call the endpoint test fails; without the throttle the throttle test fails.
- `npm test`, `npm run typecheck` (package + UI) pass; scope check passes.
- e2e on the packed tarball (local observer with a key): send a span with the right key, one with a wrong key, one with
  none; the section shows the service "Receiving", the key "set" and the last rejection "no key"; screenshot in the PR.

## Later
- Step B: keys created and revoked in this section, shown once, only a hash kept; `OBSERVE_API_KEY` optional.

Max lines: 360
Status: approved
