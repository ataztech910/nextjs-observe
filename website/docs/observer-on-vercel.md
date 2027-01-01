---
title: Observer on Vercel
---

# Observer on Vercel

The observer can run on Vercel without a server of yours. The project in
[`deploy/vercel`](https://github.com/ataztech910/nextjs-observe/tree/master/deploy/vercel) runs it as one function:

- `api/observer.mjs` exports `createHandler()` from `next-observer/serverless`;
- `vercel.json` sends every path to that function, ships the UI files with it, and calls `/api/cron` once a day.

Vercel keeps nothing on disk, so all data goes to PostgreSQL: the owner, the settings, boards, Semantic sessions,
traces and metrics. Without a database URL the function does not start.

## Before you deploy

You need three values.

1. **A PostgreSQL connection string.** On Supabase, copy the **transaction pooler** string (port 6543). Vercel
   functions have no IPv6, which Supabase's direct connection uses. The session pooler allows only `pool_size` clients
   for the whole database, while every function instance opens up to 16 connections. The observer needs no session
   features, so transaction mode is enough.

   Supabase signs its certificate with its own root CA. The project ships it as `supabase-ca.crt`, so add this to the
   string:

   ```text
   ?sslmode=verify-full&sslrootcert=/var/task/supabase-ca.crt
   ```

   Another database ignores the file. [Databases](./databases.md#supabase) has more on Supabase.
2. **An ingest key**: a long random string. Your app sends it with its telemetry; the observer refuses telemetry
   without it. The observer does not make one; you choose it.
3. **A cron secret**: another long random string. Vercel Cron sends it to `/api/cron`.

For example, `openssl rand -hex 32` twice gives the key and the secret.

## Deploy with the button

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fataztech910%2Fnextjs-observe%2Ftree%2Fmaster%2Fdeploy%2Fvercel&project-name=next-observer&repository-name=next-observer&env=OBSERVE_DATABASE_URL,OBSERVE_API_KEY,CRON_SECRET&envDescription=The%20PostgreSQL%20connection%20string%20%28on%20Supabase%3A%20the%20transaction%20pooler,%20with%20%3Fsslmode%3Dverify-full%26sslrootcert%3D%2Fvar%2Ftask%2Fsupabase-ca.crt%29,%20the%20ingest%20key%20your%20app%20sends,%20and%20a%20secret%20for%20Vercel%20Cron.&envLink=https%3A%2F%2Fgithub.com%2Fataztech910%2Fnextjs-observe%2Ftree%2Fmaster%2Fdeploy%2Fvercel%23deploy)

The button copies `deploy/vercel` into a new repository of yours, named `next-observer`, and asks for three variables:

| Variable | Value |
|---|---|
| `OBSERVE_DATABASE_URL` | the connection string |
| `OBSERVE_API_KEY` | the ingest key |
| `CRON_SECRET` | the cron secret |

Then it deploys. Continue with [Create the owner](#create-the-owner).

## Deploy without the button

1. Create a Vercel project from `deploy/vercel`: run `vercel` in that folder, or import your copy of the repository
   with `deploy/vercel` as the root directory.
2. Set the variables below in **Project → Settings → Environment Variables**.
3. Deploy: `vercel --prod`.

| Variable | Value |
|---|---|
| `OBSERVE_DATABASE_URL` | the connection string |
| `OBSERVE_STORAGE` | optional: `postgres`, the default when `OBSERVE_DATABASE_URL` is set |
| `OBSERVE_PUBLIC_URL` | optional: defaults to the production URL (`VERCEL_PROJECT_PRODUCTION_URL`); set it for another domain |
| `OBSERVE_API_KEY` | the ingest key |
| `CRON_SECRET` | the cron secret |

## Create the owner

Open `https://<your-project>.vercel.app/setup` right after the first deploy and create the owner. Until then anyone
who opens the page can, so do it before you share the address.

![Create the instance owner: email, a password with its strength bar and the rules it meets](/img/docs/owner-setup.png)

After the first sign-in, the observer asks for a free activation key. **Send me a free key** emails it to the owner's
address; paste it into **Activation key** and choose **Activate**.

![Activate your free copy: Send me a free key, and the field for the key from the email](/img/docs/owner-activation.png)

[Owner and sign-in](./owner-and-sign-in.md) covers the password, sign-in and resets.

## Point your app at it

In the app's environment set:

```dotenv
OBSERVE_ENDPOINT=https://<your-project>.vercel.app
OBSERVE_API_KEY=<the ingest key>
```

With an ingest key, the browser's spans need the proxy route in the app
(`npx next-observer init --proxy` writes it). Without the route, `OBSERVE_ENDPOINT` must also be set when the app is
built. [Install and configure](./install-and-configure.md#in-production) explains both.

Redeploy the app, then check **Settings → Connect your app** in the observer:

![Settings → Connect your app: the variables for the app, the ingest key set, the last request refused for a wrong key, and the shop service receiving](/img/docs/settings-connect.png)

It shows the two variables with this observer's address, whether a request was refused for a missing or wrong key,
and every service that has sent spans.

## AI models

The AI agents use the mock model until you choose one in **Settings → AI models**. The key you enter there is kept in
the database. `OBSERVE_AI=real` with the provider's variables works too. See [Models](./models.md).

## What runs where

A long-running observer runs a round on timers: the anomaly detector, the AI agents' own investigations, the n8n
sync and the goal alerts. On Vercel there are no timers, so the same round runs:

- **after a request**, at most every 5 s per function instance;
- **by Vercel Cron**, once a day at 03:00 UTC (`0 3 * * *`, the Hobby limit). On Pro, set a shorter `schedule` in
  `vercel.json`.

A function runs for up to 300 s (`maxDuration`, the Hobby maximum), and so does an investigation.

Not on Vercel:

- [MQTT](./mqtt.md): it keeps a connection open;
- [scheduled checks](./scheduled-checks.md) from `observe.checks.ts`;
- reloading `observe.checks.*` and `observe.agents.*` when they change.

For those, run the observer [on a server](./on-a-server.md) or in Docker
([`deploy/observer`](https://github.com/ataztech910/nextjs-observe/tree/master/deploy/observer)).

## Update

The project depends on `next-observer@^0.3.86`. A new deploy installs the newest 0.3 release: in Vercel, open the
latest deployment and choose **Redeploy** without the build cache, or run `vercel --prod` again.
