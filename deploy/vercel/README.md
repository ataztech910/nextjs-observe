# Observer on Vercel

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fataztech910%2Fnextjs-observe%2Ftree%2Fmaster%2Fdeploy%2Fvercel&project-name=next-observer&repository-name=next-observer&env=OBSERVE_DATABASE_URL,OBSERVE_API_KEY,CRON_SECRET&envDescription=The%20PostgreSQL%20connection%20string%20%28on%20Supabase%3A%20the%20transaction%20pooler,%20with%20%3Fsslmode%3Dverify-full%26sslrootcert%3D%2Fvar%2Ftask%2Fsupabase-ca.crt%29,%20the%20ingest%20key%20your%20app%20sends,%20and%20a%20secret%20for%20Vercel%20Cron.&envLink=https%3A%2F%2Fgithub.com%2Fataztech910%2Fnextjs-observe%2Ftree%2Fmaster%2Fdeploy%2Fvercel%23deploy)

The button copies this folder into a new repository of yours, asks for the three required variables below and deploys; then
continue with step 4. Without the button, follow all the steps.

This folder is a Vercel project that runs the observer (`next-observer`) as one function:

- `api/observer.mjs` exports `createHandler()` from `next-observer/serverless`;
- `vercel.json` sends every path to that function, ships the UI files with it, and calls `/api/cron` once a day.

Vercel keeps nothing on disk, so all data goes to PostgreSQL: owner, settings, boards, semantic sessions, traces
and metrics.

## Deploy

1. Create a PostgreSQL database. On Supabase, copy the **transaction pooler** connection string (port 6543):
   Vercel functions have no IPv6, which Supabase's direct connection uses, and the session pooler allows only
   `pool_size` clients (15 in our test project) for the whole database, while every function instance opens up to
   16 connections. The observer needs no session features, so transaction mode is enough.
   Supabase signs its certificate with its own root CA ("Supabase Root 2021 CA"): it is in this folder as
   `supabase-ca.crt` (`vercel.json` ships it with the function), so add
   `?sslmode=verify-full&sslrootcert=/var/task/supabase-ca.crt` to the connection string. Another database ignores
   the file.
2. Create a Vercel project from this folder (`vercel` in it, or import it from your repository with this folder as
   the root directory).
3. Set the environment variables below for the project, then deploy (`vercel --prod`).
4. Open `https://<your-project>.vercel.app/setup` right after the first deploy and create the owner: until then
   anyone who opens the page can. Then request the free activation key from the activation screen.
5. Point the app's APM agent (`next-observe`) at the observer: in the app's environment set `OBSERVE_ENDPOINT` to
   the observer's URL (at `next build` time) and `OBSERVE_API_KEY` to the ingest key: the value you set as
   `OBSERVE_API_KEY` in the table below (Project → Settings → Environment Variables). The observer does not make one.

| Variable | Value |
|---|---|
| `OBSERVE_DATABASE_URL` | the connection string from step 1 |
| `OBSERVE_STORAGE` | optional: `postgres`, the default when `OBSERVE_DATABASE_URL` is set |
| `OBSERVE_PUBLIC_URL` | optional: defaults to the production URL (`VERCEL_PROJECT_PRODUCTION_URL`); set it for another domain |
| `OBSERVE_API_KEY` | a long random ingest key; the app sends it with its telemetry |
| `CRON_SECRET` | a long random string; Vercel Cron sends it to `/api/cron` |

The AI agents use the mock model until you choose one in **Settings → AI models**; the key you enter there is kept
in the database. `OBSERVE_AI=real` with the provider's variables works too.

## What runs where

After a request, at most every 5 s per function instance, the observer runs what a long-running observer runs on
timers: the anomaly detector, the AI agents' own investigations, the n8n sync and the goal alerts. Vercel Cron
runs the same round once a day (the Hobby limit; on Pro set a shorter `schedule` in `vercel.json`). A function
runs for up to 300 s (`maxDuration`, the Hobby maximum), and so does an investigation.

Not on Vercel: MQTT (it keeps a connection open), scheduled checks from `observe.checks.ts`, and reloading
`observe.checks.*` / `observe.agents.*`. Run the observer on a server or in Docker (`deploy/observer`) for those.
