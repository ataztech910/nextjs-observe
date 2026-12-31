# next-observer 0.3.85: one database and the observer on Vercel

Asked: "теперь мы готовы к проду ?" → item 1 of the list before a deploy button: publish the package the Vercel
template installs (`next-observer ^0.3.85`)

## Why

Acceptance passed: the droplet's observer runs on the user's Supabase with all data there (test 1), and an observer on
Vercel on the same database took the site's traces (test 2). npm has 0.3.84, built before the one-database work and
without `next-observer/serverless`, so `deploy/vercel` cannot install. The release takes the version the template
already names.

## Files

- `packages/next-observer/package.json`: version 0.3.85

## Out of scope

- Any code change: master (9277f22) already has the stores in the chosen database, `next-observer/serverless`, the
  Vercel template and its pooler/CA fix (#282–#290).
- The deploy button (item 5).

## Done when

- Published from master (`git log -1` = the merge of this PR). From the registry, 0.3.85 has `dist/serverless.js` and
  the `./serverless` export.
- `deploy/vercel` from master, unchanged (no tarball), deploys to the test project `next-observer-accept`: cold start
  answers, ingest with the key 200, cron 200.

Max lines: 4
Status: approved
