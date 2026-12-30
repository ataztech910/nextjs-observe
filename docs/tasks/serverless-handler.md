# The collector can answer requests without listening on a port

Asked: "Observer на Vercel использует ту же базу и получает данные с сайта" (acceptance stage 2; step 5 of
docs/STORAGE_ARCHITECTURE.md, first part)

## Why
On Vercel there is no long-running process: the platform calls a function with each request (`req`, `res`) and stops
it between requests. `startCollector` (`src/collector/server.ts`) always creates an HTTP server, calls `listen`, and
starts timers and connections (detector every 5 s, n8n sync, MQTT, goal alerts, heartbeat checks, SSE pings). None
of that can run in a function. The request routing itself (`route`) already works on any `IncomingMessage` /
`ServerResponse`, but it is only reachable through the server.

## Design
- `CollectorOptions.listen?: boolean`, default `true`. With `listen: false` `startCollector` creates no server, calls
  no `listen`, starts no timer, no n8n sync and no MQTT subscription.
- `Collector` gets `handle(req, res)`: the same routing and error answers the server uses (the callback of
  `createServer` becomes this function). With `listen: false`, `url` is `''` and `port` is `0`.
- `close()` with `listen: false` closes only what was opened (the SSE subscribers, alerts).
- With `listen: true` nothing changes.

## Files
- `packages/next-observer/src/collector/server.ts` — `listen` option, `handle`, no server or timers without it
- `packages/next-observer/test/collector-server.test.ts` — new test: `listen: false` answers ingest and queries through `handle` on a plain `node:http` server the test owns, and starts no timer

## Out of scope
- The CLI's composition (storage, auth, records, semantic from env) as a function for Vercel: step 5b.
- Background work without timers (on ingest, cron endpoint): step 5c.
- The Vercel project template, the static UI from the function, docs: step 5d.
- MQTT keeps a connection open; it stays a feature of the long-running observer (Docker, droplet).

## Done when
- `npm test` and `npm run typecheck` pass.
- New test: an observer with `listen: false` behind a test-owned `http.createServer(collector.handle)` takes an OTLP
  trace and returns it from `/api/traces`; a bad request gets the same error answer as with `listen: true`; with fake
  timers no interval is pending after start.
- Mutation: `listen: false` still starts the detector timer → the new test fails.

## Later
- 5b: `next-observer/serverless` export that builds the observer from env and returns the handler.
- 5c: background work on ingest (throttled) and a cron endpoint for Vercel Cron.
- 5d: Vercel project template (function, rewrites, cron, UI files), README section.

Max lines: 120
Status: approved
