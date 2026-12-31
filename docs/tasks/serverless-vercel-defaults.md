# Serverless defaults: PostgreSQL from OBSERVE_DATABASE_URL, the public URL from Vercel

Asked: "ok" to the recommendations for the deploy button (item 5 of the list before production): on a serverless
platform `OBSERVE_STORAGE` defaults to postgres when `OBSERVE_DATABASE_URL` is set, and `OBSERVE_PUBLIC_URL` defaults to
Vercel's production URL.

## Why
A "Deploy to Vercel" button can only ask for variables, never fill them in, and it asks before the project has a URL.
Today a serverless observer needs `OBSERVE_STORAGE=postgres`, the only choice that works there (anything else stops
it with "the disk does not last"), and `OBSERVE_PUBLIC_URL`, which nobody knows before the first deploy. With the
defaults the button asks only for what the person must decide: the database URL, the ingest key and the cron secret.

## Design
- `src/cli.ts`, `serverlessObserver(env)` only, so `next-observer start`, `dev` and `collector` do not change:
  - `OBSERVE_STORAGE` unset and `OBSERVE_DATABASE_URL` set → the env the observer is built from gets
    `OBSERVE_STORAGE=postgres`. A set `OBSERVE_STORAGE` is kept as it is.
  - `OBSERVE_PUBLIC_URL` unset and `VERCEL_PROJECT_PRODUCTION_URL` set (Vercel's system variable: the production
    domain without a scheme) → `publicUrl` is `https://<that domain>`. A set `OBSERVE_PUBLIC_URL` wins.
- `deploy/vercel/README.md`: the variables table marks `OBSERVE_STORAGE` and `OBSERVE_PUBLIC_URL` optional, with
  their defaults; `OBSERVE_PUBLIC_URL` is still needed for a domain that is not the production one.
- `README.md` (package), "On Vercel": one line on the two defaults.

## Files
- `packages/next-observer/src/cli.ts` — the two defaults in `serverlessObserver`
- `packages/next-observer/test/serverless.test.ts` — new test on PostgreSQL: without `OBSERVE_STORAGE` and
  `OBSERVE_PUBLIC_URL`, with `VERCEL_PROJECT_PRODUCTION_URL`, ingest is 200 and the owner signs in from that origin
- `packages/next-observer/README.md` — the line in "On Vercel"
- `deploy/vercel/README.md` — the variables table

## Out of scope
- The button itself and the Supabase CA file in `deploy/vercel` (the next step, after 0.3.86 is published).
- Other platforms' system variables (Netlify `URL` and so on): no Netlify entry exists yet.
- The defaults for `next-observer start` (Docker, droplet).

## Done when
- The new test passes on the test PostgreSQL; the other serverless tests still pass.
- Mutation checks: without the storage default the new test fails; without the URL default it fails.
- `npm test` and `npm run typecheck` in `packages/next-observer` pass; scope check passes.
- e2e: the packed tarball deployed to the test project `next-observer-accept` with `OBSERVE_STORAGE` and
  `OBSERVE_PUBLIC_URL` removed: cold start answers, ingest with the key 200, cron 200, `/api/auth/status` from the
  production origin answers.

## Later
- The deploy button with the CA file (next step).

Max lines: 80
Status: approved
