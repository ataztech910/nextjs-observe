# Docs: the On a server page, with a screenshot of Settings → Connect your app

Asked: "так - так как сайт это документация то там нужно подробно все фичи и как их использовать со скриншотами".
First page of the design's Production group (On a server, Owner and sign-in, Databases, Run archives).

## Why
A developer has tried the observer locally and now wants it on a server, so the deployed app can send its traces.
The site has no page on that. Missing are: `next-observer start` and where it keeps data, the variables, the HTTPS
reverse proxy and what it must pass, the first owner, a systemd unit, the app's two variables (the endpoint at
build time), checking the link in **Settings → Connect your app**, `/health`, and backups. The facts are only in the
package README.

## Files
- `website/scripts/screenshots.mjs` — a `settings-connect` shot: **Settings → Connect your app** with the address
  and variables, the ingest key set, the last refused request (one span sent with a wrong key), and the services
  receiving. It reuses the throwaway ingest key of the alerts shots: shots that need it carry `ingest: true`
  (the alerts shots move from `alerts` to `ingest`). The shot needs no stand.
- `website/docs/on-a-server.md` — new page:
  - **Install and start:** `npm install next-observer`, then `npx next-observer start`.
    - Defaults: loopback `127.0.0.1:4318`, and `~/.next-observer` (or `OBSERVE_DATA_DIR`) with `traces.sqlite`,
      the auth file and `semantic.sqlite`.
    - Variables: `OBSERVE_PUBLIC_URL`, `OBSERVE_API_KEY`, `OBSERVE_DATA_DIR`, `OBSERVE_HOST`, `OBSERVE_PORT`,
      `OBSERVE_TRACE_RETENTION_DAYS`.
    - A public HTTPS address requires an ingest key.
  - **The first owner:** the setup form until an owner exists, or `OBSERVE_OWNER_EMAIL` +
    `OBSERVE_OWNER_PASSWORD_FILE`.
  - **A systemd unit** and an env file (mode 0600).
  - **The reverse proxy:** Caddy and nginx examples that keep the public Host and set `X-Forwarded-Proto: https`.
  - **Connect the app:** `OBSERVE_ENDPOINT` set at `next build` time (the browser proxy is a rewrite) and
    `OBSERVE_API_KEY` on the app's server only.
  - **Check it:** Connect your app (the screenshot), `/health`.
  - **Data and backups:** the data folder, retention.
  - **Other ways:** links to Docker and Vercel in `deploy/` on GitHub until the Deploy pages exist.
- `website/sidebars.ts` — `on-a-server` first in Production, before Run archives (the design's order).
- `website/static/img/docs/settings-connect.png` — new

## Out of scope
- The Owner and sign-in page (password reset, activation, migrating from a shared password) and the Databases page.
- The Deploy pages.
- Any change to the observer.
- Retaking the other shots.

## Done when
- `npm run screenshots -- settings-connect` writes the PNG and leaves no observer, no shop and no temp folder.
- With the stand up, the alerts shots still pass with the renamed flag.
- Every statement on the page is checked against the code (`cli.ts`, `collector/server.ts`, `auth/protocol.ts`,
  `connect-settings.tsx`, next-observe's config and exporter).
- `npm run build` in `website/` passes. The page is checked in the browser and the image loads.

## Later
- Owner and sign-in, Databases; APM agent, Deploy, Reference pages.

Max lines: 240
Status: approved
