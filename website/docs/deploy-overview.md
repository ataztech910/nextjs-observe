---
title: Overview
---

# Deploy

In production two things run in two places: your app, with the APM agent (next-observe) in it, and one observer on an
HTTPS address that the app can reach.

```text
visitors ──► your app (Vercel or any host) ──── spans + ingest key ───► observer (https://…) ──► UI, AI agents, alerts
   └── browser spans ──► the app's /__observe proxy route ──┘
```

The app's server sends its spans with the ingest key. The browser's spans go to the app first, and its proxy route
adds the key. You choose where the observer runs; the app stays where it is.

## Where the observer runs

| | [On a server](./on-a-server.md) | [With Docker](./observer-with-docker.md) | [On Vercel](./observer-on-vercel.md) |
|---|---|---|---|
| What runs | `next-observer start` as a service | the same `next-observer start` in a container | one function, `next-observer/serverless` |
| Data | SQLite files in the data folder, or PostgreSQL | a volume on `/data`, or PostgreSQL | PostgreSQL only |
| Detector, AI agents' own investigations, n8n sync, goal alerts | on timers | on timers | after requests (at most every 5 s per instance) and once a day by Vercel Cron |
| MQTT | yes | the same process as on a server | no |
| Scheduled checks from `observe.checks.ts` | yes | needs the app's file in the container, not covered yet | no |
| Reload of `observe.checks.*` / `observe.agents.*` | on change | the same process as on a server | no |
| HTTPS | your reverse proxy (Caddy, nginx) | your reverse proxy, or the platform's | Vercel's |

**How to choose.** A lasting process that keeps connections open and runs on its own schedule is a server or Docker:
take one if you use MQTT, scheduled checks or want the detector to react within seconds when no one is looking. With no
server to run, take Vercel: a PostgreSQL database (Supabase works) and one click.

Every variant keeps the same owner, settings and traces when its data lives in PostgreSQL, so you can move later.
[Databases](./databases.md) shows how.

## Point the app at it

The app needs the observer's address and its ingest key, and for the browser's spans the proxy route:

- on Vercel: [Your app on Vercel](./app-on-vercel.md);
- on any other host: [Install and configure → In production](./install-and-configure.md#in-production).

Then the observer's **Settings → Connect your app** shows each service that sends, and the last request refused for a
missing or wrong key.

## The buttons

The [Deploy page](/deploy) has the **Deploy with Vercel** button for the observer and the `docker run` command.
