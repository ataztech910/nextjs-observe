# Docs: the Environment variables page of the Reference group

Asked: "так - так как сайт это документация то там нужно подробно все фичи и как их использовать со скриншотами".
The last docs page: Reference → Environment variables (CLI commands is merged).

## Why
The variables are spread over twenty pages and two READMEs; each README table is partial and the observer's one is
out of date (it still says `OBSERVE_TRACE_DB` holds boards and check configuration). A reader with an unfamiliar
variable in a `.env` file has no one place to look it up.

## Files
- `website/docs/environment-variables.md` — new page. One table per group, each row: variable, default, what it does in one line, a link to the page that explains it. Groups: the app (APM agent: `OBSERVE_ENDPOINT`, `OBSERVE_API_KEY`, `OBSERVE_SERVICE_NAME`, `OBSERVE_SERVICE_VERSION`, `OBSERVE_DEBUG`, the `OTEL_EXPORTER_OTLP_*` set, and `VERCEL_GIT_COMMIT_SHA` / `VERCEL_OTEL_ENDPOINTS` it reads from Vercel); the observer's address and access (port, host, root, public URL, ingest key, UI password, auth file, owner, activation); data (data folder, trace file and retention, `OBSERVE_STORAGE` / `OBSERVE_DATABASE_URL` and the per-layer six, capture and report folders, replay URL); AI models and agents (`OBSERVE_AI`, Gemini, Kitana, `ANTHROPIC_API_KEY`, timeout, own investigations, detector); checks and Playwright tests; platforms (the image's `PORT`, `RENDER_EXTERNAL_URL`, `RAILWAY_PUBLIC_DOMAIN`, `OBSERVE_OWNER_PASSWORD`; Vercel's `VERCEL_PROJECT_PRODUCTION_URL`, `CRON_SECRET`); the registration service; the task worker (including `OBSERVE_TASK_PROVIDER`, `_BASE`, `_WORKTREES`, `_FILES`, `_TEST_COMMAND`, not documented anywhere yet). The variables the observer sets for itself (`OBSERVE_UI_*`, `OBSERVE_CHECK_HEADERS`) are not listed, with one line saying so.
- `website/sidebars.ts` — add `environment-variables` to the Reference group after `cli-commands`.
- `website/docs/cli-commands.md` — the intro's sentence about variables links to the new page (that one line only).

## Out of scope
- Any change to the code or the READMEs (the observer README's outdated `OBSERVE_TRACE_DB` row and its ClickHouse
  mentions are a suggestion in the PR).
- ClickHouse: the code still accepts it for telemetry, but its support is being dropped; the page names `sqlite` and
  `postgres` only, as Databases does.
- New screenshots.

## Done when
- Every variable on the page is read by `packages/next-observer/src`, `packages/next-observe/src` or
  `deploy/observer/start.sh`, and every one they read for users is on the page (checked with a grep of both packages
  against the page). Defaults match the code.
- `npm run build` in `website/` passes. In the browser: Reference = CLI commands, Environment variables; every link
  and anchor resolves.

## Later
- The UI → Recorded traffic.

Max lines: 240
Status: approved
