# next-observer 0.3.86: serverless defaults for the deploy button

Asked: the deploy button plan ("ok"): publish the serverless defaults (#292), then the button installs them

## Why

#292 lets a serverless observer start with only `OBSERVE_DATABASE_URL`, `OBSERVE_API_KEY` and `CRON_SECRET`
(PostgreSQL by default, the public URL from `VERCEL_PROJECT_PRODUCTION_URL`). npm has 0.3.85, without them, and a
"Deploy to Vercel" button can only ask for variables, so the button needs a published package with the defaults.

## Files

- `packages/next-observer/package.json`: version 0.3.86

## Out of scope

- Any code change: master (8bcbe40) already has #292.
- The button, the Supabase CA file and `next-observer ^0.3.86` in `deploy/vercel` (the next step).

## Done when

- Published from master (`git log -1` = the merge of this PR). From the registry, 0.3.86's `dist/cli.js` reads
  `VERCEL_PROJECT_PRODUCTION_URL`.
- `deploy/vercel` from master deploys to the test project `next-observer-accept` without `OBSERVE_STORAGE` and
  `OBSERVE_PUBLIC_URL` and installs 0.3.86: cold start answers, ingest with the key 200, cron 200.

Max lines: 4
Status: approved
