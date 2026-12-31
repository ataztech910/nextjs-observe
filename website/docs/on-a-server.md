---
title: On a server
---

# On a server

Locally the observer runs next to `next dev`. Once the app is deployed, the observer needs a home of its own that the
app can reach: a small Linux server is enough. This page runs it there behind HTTPS, connects the app and checks that
traces arrive. For Docker and Vercel, see [Other ways to run it](#other-ways-to-run-it).

## Install and start

On the server, with Node.js 22.18 or later:

```bash
npm install next-observer
npx next-observer start
```

`start` listens on `127.0.0.1:4318` and keeps everything in `~/.next-observer` (or `OBSERVE_DATA_DIR`):
`traces.sqlite`, the owner's file `traces.sqlite.auth.sqlite` and `semantic.sqlite`. The proxy below makes it public.

| Variable | Default | |
|---|---|---|
| `OBSERVE_PUBLIC_URL` | — | the HTTPS address people and the app use, e.g. `https://observer.example.com` |
| `OBSERVE_API_KEY` | — | the ingest key: traces, metrics and app events without it are refused |
| `OBSERVE_DATA_DIR` | `~/.next-observer` | where the files above live |
| `OBSERVE_HOST`, `OBSERVE_PORT` | `127.0.0.1`, `4318` | where it listens; keep loopback behind a proxy on the same host |
| `OBSERVE_TRACE_RETENTION_DAYS` | `14` | how long traces are kept, and so how far back versions can be compared |

A public HTTPS address needs an ingest key: without `OBSERVE_API_KEY` the observer refuses to start with one. Pick a
long random key, for example `openssl rand -base64 32`.

## The first owner

Until an owner exists, the observer shows a setup form at `/setup` to whoever opens it first. On a public address,
create the owner at startup instead, so nobody else can claim it:

```dotenv
OBSERVE_OWNER_EMAIL=you@example.com
OBSERVE_OWNER_PASSWORD_FILE=/etc/next-observer/owner-password
```

The password file holds the initial password. It is read only while there is no owner; later starts keep the existing
account. After signing in, `start` asks for a free activation key, which is emailed to the owner's address.

## Run it as a service

An env file, readable only by root:

```bash
sudo install -d -m 0755 /etc/next-observer
sudo install -m 0600 /dev/null /etc/next-observer/env
sudoedit /etc/next-observer/env
```

```dotenv
OBSERVE_PUBLIC_URL=https://observer.example.com
OBSERVE_API_KEY=replace-with-a-long-random-key
OBSERVE_DATA_DIR=/var/lib/next-observer
OBSERVE_OWNER_EMAIL=you@example.com
OBSERVE_OWNER_PASSWORD_FILE=/etc/next-observer/owner-password
```

And a unit, `/etc/systemd/system/next-observer.service` (use the path of `command -v node` in `ExecStart`, and make the
password file readable by the `observer` user):

```ini
[Unit]
Description=next-observer
After=network.target

[Service]
User=observer
WorkingDirectory=/opt/next-observer
EnvironmentFile=/etc/next-observer/env
StateDirectory=next-observer
ExecStart=/usr/bin/node /opt/next-observer/node_modules/next-observer/dist/bin.js start
Restart=on-failure

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now next-observer
curl -fsS http://127.0.0.1:4318/health
```

`StateDirectory` creates `/var/lib/next-observer` for the `observer` user.

## Put HTTPS in front

With `OBSERVE_PUBLIC_URL` on HTTPS, the owner's sign-in cookie is HTTPS-only, and every change in the UI must come from
that address. The proxy must keep the public `Host` header and set `X-Forwarded-Proto: https`. Caddy does both and gets the certificate itself:

```txt
observer.example.com {
  reverse_proxy 127.0.0.1:4318
}
```

With nginx (the certificate lines left out):

```nginx
server {
  listen 443 ssl;
  server_name observer.example.com;
  location / {
    proxy_pass http://127.0.0.1:4318;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto https;
    proxy_buffering off;  # the chat with the AI agents streams its answers
  }
}
```

## Connect the app

The app with [next-observe](./getting-started.md) needs two variables:

```dotenv
OBSERVE_ENDPOINT=https://observer.example.com
OBSERVE_API_KEY=the-same-key-as-the-observer
```

The app's server sends its spans with the key. The browser's spans go to the app's own `/__observe` first, and by
default that is a plain rewrite to `OBSERVE_ENDPOINT`. A rewrite can't add the key, so the observer refuses those spans.
With an ingest key, add the proxy route, which forwards them from the app's server with the key:

```ts
// app/api/next-observe/[...path]/route.ts   (or src/app/…)
export { POST } from 'next-observe/proxy'
```

`npx next-observer init --proxy` writes this file. With the route, both variables are read when the app runs, and the
key never reaches the browser. Without the route, `OBSERVE_ENDPOINT` must also be set when the app is **built**
(`next build`), because the rewrite's destination is fixed then.

Redeploy the app with both variables.

## Check it

**Settings → Connect your app** shows what the app should use and what has arrived:

![Settings → Connect your app: the variables for the app, the ingest key set, the last request refused for a wrong key, and the shop service receiving](/img/docs/settings-connect.png)

- **Address**: the two variables, with this observer's address. **Copy variables** copies them; the key stays a
  placeholder.
- **Ingest key**: whether one is set, and the last request refused for it: "no key" or "wrong key". A refused
  request here usually means the app was deployed with an old key or none.
- **Telemetry from your app**: every service that has sent spans, with its span count. It says **Receiving** while
  spans keep coming, and "Quiet since …" five minutes after the last one.

For uptime checks, `/health` answers without sign-in.

## Data and backups

Everything lives in the data folder: the traces, the owner and sessions, the settings, boards, checks and alert rules,
and Semantic visits. Back up the whole folder. Traces older than the retention are deleted; the rest stays. To keep
traces in PostgreSQL instead, see **Settings → Database**.

## Other ways to run it

- **Docker**: the image `ghcr.io/ataztech910/next-observer`, see
  [`deploy/observer`](https://github.com/ataztech910/nextjs-observe/tree/master/deploy/observer).
- **Vercel**: one function with all data in PostgreSQL, see
  [`deploy/vercel`](https://github.com/ataztech910/nextjs-observe/tree/master/deploy/vercel).
