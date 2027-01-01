# Docs: the Observer on Vercel page of the Deploy group

Asked: "так - так как сайт это документация то там нужно подробно все фичи и как их использовать со скриншотами".
Deploy group, as the owner chose: "Only what works" (Overview, Observer on Vercel, Observer with Docker, Your app on
Vercel). This page comes first; Overview comes last, when the pages it links to exist.

## Why
An owner wants the observer in the cloud without a server: one click on the Deploy button, a PostgreSQL database,
and the app pointed at it. The site has the button only on /deploy, and the steps, the variables, what runs on
Vercel and what does not live in `deploy/vercel/README.md`. There is no docs page for them.

## Files
- `website/docs/observer-on-vercel.md` — new page. What it is: one function (`next-observer/serverless`), every path rewritten to it, the UI shipped with it, all data in PostgreSQL. Before: a PostgreSQL database (Supabase: the transaction pooler with its CA and `sslmode=verify-full`), a long random ingest key, a cron secret. Deploy with the button: the three variables it asks for; without the button: a Vercel project from `deploy/vercel`. Variables table (`OBSERVE_DATABASE_URL`, `OBSERVE_STORAGE`, `OBSERVE_PUBLIC_URL` defaulting to the production URL, `OBSERVE_API_KEY`, `CRON_SECRET`). Right after the first deploy: `/setup` creates the owner (anyone can until then), then the activation (the existing `owner-setup.png` and `owner-activation.png`). Point the app at it: `OBSERVE_ENDPOINT` and `OBSERVE_API_KEY`, the proxy route (link to Install and configure), Settings → Connect your app (the existing `settings-connect.png`). AI models: mock until chosen in Settings → AI models, the key kept in the database (link to Models). What runs where: the timers' round after requests (at most every 5 s per instance) and by Vercel Cron once a day at 03:00 UTC (Hobby; Pro can shorten `schedule`), 300 s per function and investigation; not on Vercel: MQTT, scheduled checks from `observe.checks.ts`, reloading `observe.checks.*` / `observe.agents.*`, with a pointer to a server or Docker. Updating: the project depends on `next-observer@^0.3.86`, a redeploy takes the newest 0.3.
- `website/sidebars.ts` — a Deploy group after Production, with `observer-on-vercel`.

## Out of scope
- Any change to the observer, `deploy/vercel` or the /deploy page (its Railway, Render and Netlify cards are a
  suggestion in the PR).
- New screenshots: Vercel's own screens cannot be taken by the script; the observer screens already exist.
- Overview, Observer with Docker, Your app on Vercel (their own steps).

## Done when
- Every statement is checked against `deploy/vercel/README.md`, `vercel.json`, `package.json`, `api/observer.mjs`,
  `next-observer/src/serverless.ts`, `src/cli.ts` (`serverlessObserver`) and `website/src/components/DeployGroups.tsx`
  (the same button link).
- `npm run build` in `website/` passes. The page is checked in the browser: sidebar group and order, anchors, the
  images load, the button links to the same URL as /deploy.

## Later
- Observer with Docker; Your app on Vercel; Overview; Reference; The UI → Recorded traffic.
- The /deploy page still shows Railway, Render and Netlify cards that open a TODO dialog.

Max lines: 200
Status: approved
