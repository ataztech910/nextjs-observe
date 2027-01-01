---
title: Observer with Docker
---

# Observer with Docker

The observer comes as a container image for any Docker host: your own server, or a platform that runs images.

## The image

`ghcr.io/ataztech910/next-observer`, for amd64 and arm64. It is built from
[`deploy/observer`](https://github.com/ataztech910/nextjs-observe/tree/master/deploy/observer) for every npm release of
`next-observer` and tagged three ways:

| Tag | Moves to |
|---|---|
| `0.3.86`, … | nothing: one release |
| `0.3` | the newest 0.3 release |
| `latest` | the newest release |

In the container the observer:

- runs `next-observer start` as the unprivileged `node` user;
- listens on the platform's `PORT`, or on 4318;
- keeps its data in `/data`;
- answers `/health` without sign-in, which the image's healthcheck calls every 30 s.

## Run it

```bash
docker run -d --name next-observer -p 4318:4318 -v observer-data:/data \
  -e OBSERVE_PUBLIC_URL=https://observer.example.com \
  -e OBSERVE_API_KEY=replace-with-ingest-key \
  -e OBSERVE_OWNER_EMAIL=you@example.com \
  -e OBSERVE_OWNER_PASSWORD=replace-with-initial-password \
  ghcr.io/ataztech910/next-observer:0.3
```

| Variable | What it does |
|---|---|
| `OBSERVE_PUBLIC_URL` | the observer's public HTTPS address. Required: the container listens on all interfaces. On Render and Railway the image takes the platform's address when it is not set. |
| `OBSERVE_API_KEY` | the ingest key, a long random string (`openssl rand -hex 32`). Also required: the app sends it with its telemetry, and the observer refuses telemetry without it. |
| `OBSERVE_OWNER_EMAIL`, `OBSERVE_OWNER_PASSWORD` | create the owner on the first start, so nobody else can claim the address |

The image writes the password to a file only the observer can read, passes it as `OBSERVE_OWNER_PASSWORD_FILE` and
removes `OBSERVE_OWNER_PASSWORD` from the observer's environment. You can mount a file of your own and set
`OBSERVE_OWNER_PASSWORD_FILE` instead. The password is used only while there is no owner: a later start with another
password keeps the existing account. Without these two variables, whoever opens `/setup` first creates the owner.

Other `OBSERVE_*` variables work as they do [on a server](./on-a-server.md).

Sign in at the public address. The observer then asks for a free activation key;
[Owner and sign-in](./owner-and-sign-in.md#activate-your-free-copy) shows that screen.

## Keep the data

The image declares no volume, so the data goes with the container unless you keep it one of two ways.

**A volume on `/data`**, as in the command above. A new container with the same volume finds the owner, the settings
and the traces. Back up the volume as a whole.

**PostgreSQL.** With these variables the observer keeps everything in the database, and the container can be
replaced at any time:

```bash
-e OBSERVE_STORAGE=postgres \
-e OBSERVE_DATABASE_URL='postgresql://observer:…@db.example.com:5432/postgres?sslmode=verify-full'
```

Only [run archives and performance reports](./runs.md), when you turn them on, stay on disk in their own folders
(`OBSERVE_CAPTURE_DIR`, `OBSERVE_PERFORMANCE_REPORT_DIR`): mount a volume there too. For Supabase, mount its root CA
([`supabase-ca.crt`](https://github.com/ataztech910/nextjs-observe/blob/master/deploy/vercel/supabase-ca.crt)) and
point the URL at it:

```bash
-v "$PWD/supabase-ca.crt:/etc/next-observer/supabase-ca.crt:ro" \
-e OBSERVE_DATABASE_URL='postgresql://…?sslmode=verify-full&sslrootcert=/etc/next-observer/supabase-ca.crt'
```

[Databases](./databases.md) has the schemas, the role the observer needs and which Supabase connection to choose.

## HTTPS in front

The container speaks plain HTTP. On your own server, put a reverse proxy with a certificate in front of it and
publish the port on localhost only (`-p 127.0.0.1:4318:4318`). The proxy must keep the public `Host` header and set
`X-Forwarded-Proto: https`. [On a server](./on-a-server.md#put-https-in-front) has a Caddy and an nginx example. A platform that runs images
usually gives you HTTPS itself.

## Point your app at it

In the app's environment set:

```dotenv
OBSERVE_ENDPOINT=https://observer.example.com
OBSERVE_API_KEY=<the ingest key>
```

With an ingest key, the browser's spans need the proxy route in the app
(`npx next-observer init --proxy` writes it). [Install and configure](./install-and-configure.md#in-production)
explains it. Redeploy the app, then check **Settings → Connect your app** in the observer:

![Settings → Connect your app: the variables for the app, the ingest key set, the last request refused for a wrong key, and the shop service receiving](/img/docs/settings-connect.png)

## Update

Pull the image and recreate the container with the same variables and the same volume:

```bash
docker pull ghcr.io/ataztech910/next-observer:0.3
docker rm -f next-observer
docker run -d --name next-observer …   # the same command as above
```

The owner, the settings and the traces stay in the volume or in PostgreSQL.

## Build it yourself

```bash
docker build -t next-observer deploy/observer
docker build -t next-observer --build-arg NEXT_OBSERVER_VERSION=0.3.86 deploy/observer
```

The first build takes the newest 0.3 release from npm, the second one exact release.
