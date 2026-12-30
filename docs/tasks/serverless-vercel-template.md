# A Vercel project template for the observer

Asked: "Observer на Vercel использует ту же базу и получает данные с сайта" (acceptance stage 2; step 5d of
docs/STORAGE_ARCHITECTURE.md, the last part of step 5)

## Why
5a–5c made `next-observer/serverless` a handler that runs on Vercel, but there is nothing to deploy: no function
file, no routing of every path to it, no cron for the background round, no list of the variables it needs. The owner
has to work all of that out from the code.

## Design
`deploy/vercel/` next to `deploy/observer/` (Docker):
- `package.json`: private, `"type": "module"`, Node 22, one dependency `next-observer` (`^0.3.85`: the first release
  with `next-observer/serverless`; nothing is published before the acceptance passes).
- `api/observer.mjs`: `export default createHandler()` from `next-observer/serverless`.
- `vercel.json`:
  - `rewrites`: every path to `/api/observer` (the observer routes by the original path, as an Express app on Vercel
    does);
  - `functions["api/observer.mjs"]`: `includeFiles` `node_modules/next-observer/dist/ui/**` (the UI is read from disk
    at run time, file tracing does not see it), `maxDuration` 300 (the Hobby maximum; AI investigations run in it);
  - `crons`: `/api/cron` once a day (`0 3 * * *`, the Hobby limit; Pro may run it every minute).
- `README.md`: deploy steps and the variables: `OBSERVE_STORAGE=postgres`, `OBSERVE_DATABASE_URL` (Supabase: the
  session pooler string, Vercel has no IPv6), `OBSERVE_PUBLIC_URL`, `OBSERVE_API_KEY`, `CRON_SECRET`, `OBSERVE_AI`
  and the model keys; the owner is created on the first visit to `/setup`, activation as on a server; what does not
  run on Vercel (MQTT, scheduled checks, `observe.*` reloads).
- `packages/next-observer/README.md`: a short "On Vercel" section that points to `deploy/vercel/` (the README stays
  under 64 000 characters).

## Files
- `deploy/vercel/package.json` — new
- `deploy/vercel/vercel.json` — new
- `deploy/vercel/api/observer.mjs` — new
- `deploy/vercel/README.md` — new
- `packages/next-observer/README.md` — "On Vercel" section

## Out of scope
- The deploy itself, with the user's Vercel account and Supabase: step 6 (acceptance stage 2), after the user's OK.
- Publishing `next-observer` to npm (the user, after the acceptance).

## Done when
- `vercel.json` and `package.json` parse; the package README stays under 64 000 characters.
- Local check: a copy of `deploy/vercel/` with `next-observer` from the packed tarball; `api/observer.mjs`'s default
  export served by `node:http` on the disposable test PostgreSQL with the README's variables: ingest with the key,
  owner setup on `/setup`, the UI's `index.html` served from `dist/ui`, `/api/cron` with the token.
- No unit tests: no package code changes.

## Later
- Step 6: two instances on one database e2e; then the deploy on Vercel with Supabase, checked the same way.

Max lines: 140
Status: approved
