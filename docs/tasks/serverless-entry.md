# `next-observer/serverless`: the observer as a request handler built from env

Asked: "Observer на Vercel использует ту же базу и получает данные с сайта" (acceptance stage 2; step 5b of
docs/STORAGE_ARCHITECTURE.md)

## Why
A Vercel function needs one thing from the package: a `(req, res)` handler. Today the observer is built only by the
CLI (`start()` / `startWith()` in `src/cli.ts`): it reads env, opens the chosen database, the owner store, the
records, telemetry, AI settings, semantic data, boards and checks, then listens on a port, starts the checks runner
and watches `observe.checks.*` / `observe.agents.*`. 5a made the collector answer without a port; nothing yet builds
the whole observer that way.

## Design
- `src/serverless.ts`, exported as `next-observer/serverless`: `createHandler(env = process.env)` returns
  `async (req, res) => …`. The first request builds the observer once per function instance (a failed build is tried
  again on the next request); every request goes to `collector.handle` and the promise resolves when the response is
  finished. When the observer cannot be built, the request gets a 500 with `observer could not start`, the reason goes
  to `console.error`.
- `src/cli.ts`: `serverlessObserver(env)` runs the same `start()` / `startWith()` as `next-observer start` with
  `CliArgs.serverless: true`:
  - every area on PostgreSQL, or a `CliError`: "On a serverless platform the disk does not last: set
    OBSERVE_STORAGE=postgres and OBSERVE_DATABASE_URL.";
  - owner authentication and semantic data on (in the records database); no data directory, no file, no `mkdir`;
  - `host` is `0.0.0.0` (the observer is public), so `OBSERVE_PUBLIC_URL` (HTTPS) and `OBSERVE_API_KEY` are required
    by the checks that already exist;
  - `startCollector({ listen: false })`; the checks runner is not started, project files are not watched, no demo.
- `package.json`: the `./serverless` entry in `exports`.

## Files
- `packages/next-observer/src/serverless.ts` — new: `createHandler`
- `packages/next-observer/src/cli.ts` — `serverlessObserver`, `CliArgs.serverless`
- `packages/next-observer/package.json` — `./serverless` export
- `packages/next-observer/test/serverless.test.ts` — new

## Out of scope
- Background work without timers (detector, n8n sync, goal and heartbeat alerts on ingest, cron endpoint): 5c. Until
  then the detector sees spans but raises nothing on a serverless observer.
- The Vercel project template, the UI from the function, README: 5d.
- MQTT (needs a long-running process), the checks runner, `observe.*` reloads: not on serverless.

## Done when
- `npm test` and `npm run typecheck` pass.
- Tests (`test/serverless.test.ts`): without PostgreSQL the handler answers 500 `observer could not start` and logs
  the reason; with `OBSERVE_TEST_POSTGRES_URL` on the disposable test PostgreSQL, behind a test-owned `http` server:
  an OTLP trace with the API key is accepted, the owner setup is required, after setup the trace is listed; a second
  handler (another instance) on the same database sees the owner; no timer is left after the build.
- Mutation: `serverless` still calls `listen` → the test fails.
- e2e on the packed tarball: a small script imports `next-observer/serverless` from the installed package and serves
  it with `node:http`, on the test PostgreSQL: setup, sign-in, ingest and the traces page API answer.

## Later
- 5c: background work on ingest (throttled) and a cron endpoint.
- 5d: Vercel project template, README section, deploy to Vercel with the user's Supabase.

Max lines: 200
Status: approved
