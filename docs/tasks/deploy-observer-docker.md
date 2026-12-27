# A Docker image for the observer, ready for Render, Railway and `docker run`

Asked: "делаем но мне нужен работающий вариант кнопок не заглушки". Choices: Render, Railway and Netlify accounts for
real tests; the image on GitHub Container Registry via Actions; a new small example shop in the monorepo; AI buttons on
the docs and "deploy with an AI agent" on /deploy. This is step 1: every observer button (Render, Railway, Docker) runs
this image.

## Why

Someone who wants the observer in the cloud now has to write a Dockerfile and work out the server rules alone. On
`0.0.0.0` the observer needs an HTTPS `OBSERVE_PUBLIC_URL` and an ingest key, and it needs a persistent folder. If no
owner is provisioned, the first visitor of the public address can create the owner account. A Deploy button can only
work if the repo carries an image that gets all of this right by itself:

- it listens on the platform's `PORT` (Render, Railway), or on 4318;
- it takes the public origin from the platform (`RENDER_EXTERNAL_URL`, `RAILWAY_PUBLIC_DOMAIN`) unless
  `OBSERVE_PUBLIC_URL` is set;
- it keeps all data in `/data` (`OBSERVE_DATA_DIR`);
- it provisions the owner from `OBSERVE_OWNER_EMAIL` and a secret `OBSERVE_OWNER_PASSWORD`. A platform form can only
  ask for variables, so the password goes into a 0600 file that `OBSERVE_OWNER_PASSWORD_FILE` points to. The variable
  is then removed from the process environment.
- it runs as the unprivileged `node` user. Volumes are mounted owned by root, so the start script hands `/data` to
  `node` first.
- it works without a persistent disk (Render's free plan has none): with `OBSERVE_POSTGRES_URL` (or the ClickHouse
  variables) traces and metrics live in that database, which the observer already supports. The owner account and
  Semantic sessions stay in SQLite in `/data`: without a disk the owner is provisioned again from the variables on each
  start, while the activation and recorded visits are lost on a restart. The README says so.

Asked as well: "нам по идее надо сразу справшивать или закладывать креды от базы так как на верселе и прочих не будет
работать скулайт". The observer itself never runs on Vercel or Netlify (a long-running server); the buttons there deploy
the example app, which needs no database. The Render and Railway buttons offer a database (steps 3 and 4).

## Files

- `deploy/observer/Dockerfile`: new. `node:22-slim`, `npm install -g next-observer@${NEXT_OBSERVER_VERSION}` (build arg,
  default `0.3`, i.e. the newest 0.3.x at build time), `OBSERVE_HOST=0.0.0.0`, `OBSERVE_DATA_DIR=/data`, `EXPOSE
  4318`, a `HEALTHCHECK` on `/health`, no `VOLUME` (Railway refuses it).
- `deploy/observer/start.sh`: new. Port, public origin, the owner password file, `/data` ownership, then `exec` of
  `next-observer start` as `node`, so SIGTERM reaches the observer.
- `packages/next-observer/README.md`: under "On a server", a short "With Docker" part: build, run with a volume or
  with `OBSERVE_POSTGRES_URL`, the variables, and what is kept without a disk.

## Out of scope

- Publishing the image (GHCR workflow): step 2
- `render.yaml` and the Render button (step 3), the Railway template (step 4), the example shop with Vercel and Netlify
  (step 5), the /deploy page and the AI buttons (steps 6 and 7)
- Changes to the observer's code or CLI

## Done when

- `docker build deploy/observer` succeeds.
- `docker run` with `OBSERVE_PUBLIC_URL=https://observer.test`, `OBSERVE_API_KEY`, `OBSERVE_OWNER_EMAIL`,
  `OBSERVE_OWNER_PASSWORD`, `PORT=10000` and a named volume on `/data`:
  - `/health` answers on port 10000;
  - a trace sent with the key is stored, and one without the key gets 401;
  - the owner can sign in, and the setup form is not offered (the owner exists);
  - the process runs as `node`, the password variable is not in its environment, and the password file is 0600;
  - after `docker restart` the trace and the owner are still there;
  - `docker stop` ends it within a few seconds (SIGTERM handled, no kill after the timeout).
- With a `postgres` container and `OBSERVE_POSTGRES_URL`, and no volume: the trace lands in PostgreSQL. After the
  observer container is removed and started again, the trace is still there and the owner can sign in (provisioned
  again).
- Without `OBSERVE_PUBLIC_URL` and without a platform variable, the container exits with the observer's clear error
  (HTTPS public URL and key required), not a crash.

## Later

1. Step 2: `.github/workflows/observer-image.yml` publishes `ghcr.io/ataztech910/next-observer` from this Dockerfile
2. Step 3: `render.yaml` (web service from this Dockerfile, a Render Postgres database wired to
   `OBSERVE_POSTGRES_URL`, a disk on `/data` as an option, generated ingest key) and the button
3. Step 4: the Railway template (a Postgres service via `${{Postgres.DATABASE_URL}}`, a volume on `/data`), created in
   Railway's dashboard, and its button
4. Step 5: `examples/shop` with next-observe, Vercel and Netlify buttons
5. Step 6: the /deploy page with the working buttons, "Deploy with Claude Code / Codex", the home deploy section and
   the footer column
6. Step 7: on every doc page Copy page / View as Markdown / Open in ChatGPT / Open in Claude, and `llms.txt`
7. Owner account and Semantic sessions in PostgreSQL too, so a diskless deploy keeps them (an observer change, its own
   task)

Max lines: 170
Status: approved
