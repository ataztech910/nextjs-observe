# Docs: the Observer with Docker page of the Deploy group

Asked: "так - так как сайт это документация то там нужно подробно все фичи и как их использовать со скриншотами".
Deploy group, as the owner chose: "Only what works" (Overview, Observer on Vercel, Observer with Docker, Your app on
Vercel).

## Why
An owner wants the observer on any Docker host: one `docker run` of the published image, the data kept, the app
pointed at it. The steps live in the next-observer README ("With Docker") and in `deploy/observer`; there is no docs
page, and the README's line that settings, boards and Semantic sessions stay in `/data` with PostgreSQL is out of date
(everything goes to PostgreSQL now, see Databases).

## Files
- `website/docs/observer-with-docker.md` — new page. The image: `ghcr.io/ataztech910/next-observer`, amd64 and arm64, tags version / `0.3` / `latest`, rebuilt for every npm release from `deploy/observer`; listens on `PORT` or 4318, runs as the `node` user, data in `/data`, a healthcheck on `/health`. Run it: the `docker run` command and each variable (`OBSERVE_PUBLIC_URL` HTTPS and `OBSERVE_API_KEY` required on a public address; `OBSERVE_OWNER_EMAIL` + `OBSERVE_OWNER_PASSWORD`, written to a 0600 file and removed from the environment, or a mounted `OBSERVE_OWNER_PASSWORD_FILE`), then activation. Keep the data: a volume on `/data` (the image declares none, so without `-v` the data goes with the container), or `OBSERVE_STORAGE=postgres` + `OBSERVE_DATABASE_URL` (everything but run archives and performance reports; Supabase needs its CA mounted and `sslrootcert`), link to Databases. HTTPS in front: link to On a server. Point the app at it: the two variables, the proxy route, Settings → Connect your app (the existing `settings-connect.png`). Update: `docker pull` and recreate the container. Build it yourself: `docker build -t next-observer deploy/observer` with `NEXT_OBSERVER_VERSION`.
- `website/sidebars.ts` — add `observer-with-docker` to the Deploy group after `observer-on-vercel`.

## Out of scope
- Any change to the image, `deploy/observer`, the workflow or the README (its outdated PostgreSQL line is a
  suggestion in the PR).
- Scheduled checks from `observe.checks.ts` in a container and docker compose: not tested yet, so not on the page.
- New screenshots: the observer screens in a container are the same as on a server.

## Done when
- Every statement is checked against `deploy/observer/Dockerfile`, `start.sh`, `.github/workflows/observer-image.yml`
  and `src/cli.ts`.
- The page's commands are run for real with the published image, in containers named `nobs-test-…` that are removed
  afterwards:
  - with a volume: `/health` answers; a trace with the key is stored (200) and one without it is refused (401); the
    provisioned owner signs in; after `docker rm` and a new `docker run` on the same volume the owner and the trace are
    still there;
  - with PostgreSQL (my own `nobs-test-` postgres container, no volume on the observer): the same after recreating the
    observer container.
- `npm run build` in `website/` passes. The page is checked in the browser: sidebar order, anchors, the image loads.

## Later
- Your app on Vercel; Overview; Reference; The UI → Recorded traffic.
- Scheduled checks in a container (`OBSERVE_ROOT` with the app's `observe.checks.*` mounted); a compose file with
  PostgreSQL.
- The README's "With Docker" line about what stays in `/data` with PostgreSQL.

Max lines: 220
Status: approved
