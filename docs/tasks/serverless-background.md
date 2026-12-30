# Background work on a serverless observer: after requests and from Vercel Cron

Asked: "Observer на Vercel использует ту же базу и получает данные с сайта" (acceptance stage 2; step 5c of
docs/STORAGE_ARCHITECTURE.md). Chosen: `waitUntil` through Vercel's request context, as `@vercel/functions` reaches
it, without that package (it brings 17 packages, `execa` among them).

## Why
A serverless observer (5a, 5b) starts no timer, so nothing runs what the timers of the long-running observer run:
the detector's check every 5 s (anomalies, the AI agents' own investigations, incident alerts), the n8n sync every
5 s (executions, failure alerts) and the goal alerts every 60 s. Data comes in, but no anomaly, n8n run or alert
ever appears. On Vercel, work after the response is guaranteed to finish only when handed to `waitUntil()`; Vercel
Cron runs at most once a day on Hobby (once a minute on Pro) and calls with `Authorization: Bearer <CRON_SECRET>`.

## Design
- `server.ts`: `Collector.background(): Promise<void>` runs one round of what the timers run: the detector's check
  (the same `onAnomalies`), one n8n sync (`N8nSettings.syncOnce`), and the goal alerts when 60 s have passed since the
  last ones; it resolves when they and the investigations they started are done. Errors are logged as the timers log
  them. The goal-alert timer calls the same function as before; the long-running observer behaves the same.
- `settings/n8n.ts`: `syncOnce(onFailure)` runs one sync (`N8nSync.runOnce`), as `startSync` does every 5 s.
- `serverless.ts`:
  - after a request is answered, at most once every 5 s per function instance, `waitUntil(collector.background())`;
  - `GET /api/cron`: with `CRON_SECRET` set and the right bearer token, runs `background()` and answers
    `{"ran":true}` when it is done; a wrong or missing token gets 401; without `CRON_SECRET` the request goes to the
    collector (404).
- `waitUntil` is the three lines of `@vercel/functions` 4.0.9: `globalThis[Symbol.for('@vercel/request-context')]
  ?.get?.()?.waitUntil?.(promise)`. Outside Vercel there is no context: nothing is called and the work still runs.
  The symbol is not documented; if Vercel changes it, the round after requests stops being kept alive (the 5d e2e on
  Vercel shows it) and the cron endpoint still works. No new dependency.

## Files
- `packages/next-observer/src/collector/server.ts` — `background()`
- `packages/next-observer/src/settings/n8n.ts` — `syncOnce`
- `packages/next-observer/src/serverless.ts` — `waitUntil` after requests, `/api/cron`
- `packages/next-observer/test/collector-server.test.ts` — `background()` runs the detector's check without timers
- `packages/next-observer/test/serverless.test.ts` — `waitUntil` once per 5 s, `/api/cron` with and without the token

## Out of scope
- Scheduled checks (`observe.checks.ts`) on serverless.
- Detector windows and the investigation budget are per function instance (in memory), not shared.
- MQTT heartbeats (no MQTT on serverless).
- The Vercel template with `vercel.json` (`crons`) and the README: 5d.

## Done when
- `npm test` and `npm run typecheck` pass.
- Tests: a `listen: false` collector with a detector whose `check` returns an anomaly broadcasts it on `background()`
  (the SSE stream gets it) and starts no timer; on the test PostgreSQL, behind a fake Vercel request context, two
  requests within 5 s hand one promise to `waitUntil`, a request after 5 s another; `/api/cron` answers 401 without
  or with a wrong token and `{"ran":true}` with the right one.
- Mutation: `background()` skips the detector's check → the collector test fails; the 5 s throttle removed → the
  serverless test fails.
- e2e on the packed tarball, the serverless e2e of #286 with `CRON_SECRET`: error traffic sent, then `/api/cron`
  with the token; the anomaly is in the chat events.

## Later
- 5d: Vercel project template (`vercel.json` with rewrites and a cron), README, deploy with the user's Supabase.

Max lines: 200
Status: approved
