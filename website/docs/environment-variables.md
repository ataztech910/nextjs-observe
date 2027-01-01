---
title: Environment variables
---

# Environment variables

Every variable the APM agent (next-observe) and the observer (next-observer) read, grouped by where you set it. A
flag on the command line wins over its variable; see [CLI commands](./cli-commands.md). The variables the observer
sets for itself, `OBSERVE_UI_*` for the model chosen in Settings and `OBSERVE_CHECK_HEADERS` for a Playwright run,
are not listed: don't set them by hand.

## In the app

Read by next-observe in your app, on the server and, where noted, at `next build`.

| Variable | Default | What it does | See |
|---|---|---|---|
| `OBSERVE_ENDPOINT` | `http://127.0.0.1:4318` | the observer's address. Without the proxy route, also needed at `next build`. | [Install and configure](./install-and-configure.md#in-production) |
| `OBSERVE_API_KEY` | none | the ingest key, sent as `x-api-key` | [Your app on Vercel](./app-on-vercel.md) |
| `OBSERVE_SERVICE_NAME` | `name` from `package.json` | `service.name`; the browser's is this with `-browser` | [Install and configure](./install-and-configure.md#configuration) |
| `OBSERVE_SERVICE_VERSION` | `VERCEL_GIT_COMMIT_SHA` | `service.version`, so the AI agents can compare releases | [Your app on Vercel](./app-on-vercel.md#releases) |
| `OBSERVE_DEBUG` | off | at `next build` / `next dev`: prints the code `'use observe'` turns each file into | [`'use observe'`](./use-observe.md) |
| `OTEL_EXPORTER_OTLP_ENDPOINT`, `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` | none | another OTLP backend: the base URL, or the full traces URL | [Proxy and other backends](./proxy-and-other-backends.md#send-to-another-backend) |
| `OTEL_EXPORTER_OTLP_HEADERS`, `OTEL_EXPORTER_OTLP_TRACES_HEADERS` | none | that backend's headers, `key=value,key2=value2` | [Proxy and other backends](./proxy-and-other-backends.md#send-to-another-backend) |
| `OTEL_EXPORTER_OTLP_PROTOCOL`, `OTEL_EXPORTER_OTLP_TRACES_PROTOCOL` | `http/json` | `http/json` or `http/protobuf` | [Proxy and other backends](./proxy-and-other-backends.md#send-to-another-backend) |
| `VERCEL_GIT_COMMIT_SHA` | set by Vercel | the default `service.version` | |
| `VERCEL_OTEL_ENDPOINTS` | set by Vercel | with trace drains on: also send to Vercel's collector | [Proxy and other backends](./proxy-and-other-backends.md#on-vercel) |

## The observer: address and access

| Variable | Default | What it does | See |
|---|---|---|---|
| `OBSERVE_PORT` | `4318` | the port (`--port`) | [CLI commands](./cli-commands.md#collector) |
| `OBSERVE_HOST` | `127.0.0.1` | the address to listen on (`--host`); `0.0.0.0` in the Docker image | [On a server](./on-a-server.md) |
| `OBSERVE_ROOT` | the current folder | where `observe.checks.*` and `observe.agents.*` are read (`--root`) | [Scheduled checks](./scheduled-checks.md) |
| `OBSERVE_PUBLIC_URL` | none | the public HTTPS address. Required on a public address with an owner. | [On a server](./on-a-server.md#put-https-in-front) |
| `OBSERVE_API_KEY` | none | the ingest key the observer requires from apps (`--api-key`) | [On a server](./on-a-server.md#connect-the-app) |
| `OBSERVE_UI_PASSWORD` | none | one shared password for the UI, the API and the chat, without an owner (`--ui-password`) | [Owner and sign-in](./owner-and-sign-in.md#move-from-a-shared-password) |
| `OBSERVE_AUTH_DB` | next to the trace file with `start` | the owner's SQLite file (`--auth-db`) | [Owner and sign-in](./owner-and-sign-in.md) |
| `OBSERVE_OWNER_EMAIL`, `OBSERVE_OWNER_PASSWORD_FILE` | none | create the owner at startup, while there is none | [Owner and sign-in](./owner-and-sign-in.md#create-the-owner) |
| `OBSERVE_REGISTRATION_URL`, `OBSERVE_REGISTRATION_PUBLIC_KEY_FILE` | the project's service with `start`; none with `collector` | the registration service that issues activation keys, and its public key | [Owner and sign-in](./owner-and-sign-in.md#activate-your-free-copy) |

## The observer: data

| Variable | Default | What it does | See |
|---|---|---|---|
| `OBSERVE_DATA_DIR` | `~/.next-observer` | the data folder of `start`; `/data` in the Docker image | [Databases](./databases.md#the-default-sqlite-files) |
| `OBSERVE_TRACE_DB` | `traces.sqlite` in the data folder with `start`; in memory with `collector` | the SQLite trace file (`--trace-db`) | [Databases](./databases.md) |
| `OBSERVE_TRACE_RETENTION_DAYS` | `14` | how long traces are kept, in SQLite and PostgreSQL | [Databases](./databases.md) |
| `OBSERVE_STORAGE` | `sqlite` | `postgres` puts everything into `OBSERVE_DATABASE_URL` | [Databases](./databases.md#everything-in-postgresql) |
| `OBSERVE_DATABASE_URL` | none | the PostgreSQL connection URL, password included | [Databases](./databases.md#everything-in-postgresql) |
| `OBSERVE_AUTH_STORAGE`, `OBSERVE_AUTH_DATABASE_URL` | `OBSERVE_STORAGE`, `OBSERVE_DATABASE_URL` | the owner, sign-ins and installation elsewhere | [Databases](./databases.md#one-layer-elsewhere) |
| `OBSERVE_RECORDS_STORAGE`, `OBSERVE_RECORDS_DATABASE_URL` | `OBSERVE_STORAGE`, `OBSERVE_DATABASE_URL` | the settings and module data elsewhere | [Databases](./databases.md#one-layer-elsewhere) |
| `OBSERVE_TELEMETRY_STORAGE`, `OBSERVE_TELEMETRY_DATABASE_URL` | `OBSERVE_STORAGE`, `OBSERVE_DATABASE_URL` | traces and metrics elsewhere | [Databases](./databases.md#one-layer-elsewhere) |
| `OBSERVE_CAPTURE_DIR` | none | turns on run archives (`--capture-dir`) | [Runs](./runs.md) |
| `OBSERVE_PERFORMANCE_REPORT_DIR` | none | external performance reports; needs the capture folder | [Runs](./runs.md) |
| `OBSERVE_SEMANTIC_REPLAY_URL` | none | the app's local address for replay links: `http://localhost` or `http://127.0.0.1` only | [Semantic sessions](./semantic-sessions.md) |

## AI models and agents

| Variable | Default | What it does | See |
|---|---|---|---|
| `OBSERVE_AI` | `mock` | `real` uses a model: Gemini when both Gemini variables are set, otherwise Kitana | [Models](./models.md#or-with-environment-variables) |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | none | the Gemini key and model | [Models](./models.md#or-with-environment-variables) |
| `OBSERVE_KITANA_PROVIDERS` | `claude,codex,ollama,api-key` | the order Kitana tries its providers | [Models](./models.md#or-with-environment-variables) |
| `OBSERVE_KITANA_MODEL` | `auto` | the model Kitana asks its provider for | [Models](./models.md) |
| `OBSERVE_KITANA_API_MODEL` | `claude-sonnet-5-5` | the model for Kitana's `api-key` provider | [Models](./models.md#or-with-environment-variables) |
| `ANTHROPIC_API_KEY` | none | the key for Kitana's `api-key` provider | [Models](./models.md#or-with-environment-variables) |
| `OBSERVE_MODEL_TIMEOUT_MS` | `90000` | one model call; a call that hangs is started again once | [Models](./models.md#what-a-model-call-costs-in-time) |
| `OBSERVE_AUTO_INVESTIGATIONS` | `5` per 60 min | investigations the AI agents start on their own: `5`, `5/30m`, `5/2h`; `0` = only when asked | [AI agents](./ai-agents.md) |
| `OBSERVE_DETECTOR` | on | `off` turns the anomaly detector off | [AI agents](./ai-agents.md) |

## Checks and Playwright tests

| Variable | Default | What it does | See |
|---|---|---|---|
| `OBSERVE_APP_URL` | the host and port `next dev` got, else `http://localhost:3000` | where checks with a path and Playwright tests go | [Scheduled checks](./scheduled-checks.md) |
| `OBSERVE_PLAYWRIGHT_UPLOADS` | off | `on` runs uploaded tests in Docker | [Playwright tests](./playwright-tests.md) |
| `OBSERVE_PLAYWRIGHT_RUNNER_SOCKET` | none | the socket of the systemd runner for uploaded tests | [Playwright tests](./playwright-tests.md) |
| `OBSERVE_PLAYWRIGHT_MEMORY`, `OBSERVE_PLAYWRIGHT_CPU` | none | limits for one run with `systemd-run`: `1G`, `512M`; `100%` | [Playwright tests](./playwright-tests.md) |

## Platforms

| Variable | Read by | What it does | See |
|---|---|---|---|
| `PORT` | the Docker image | the port the platform gives, when `OBSERVE_PORT` is not set | [Observer with Docker](./observer-with-docker.md) |
| `RENDER_EXTERNAL_URL`, `RAILWAY_PUBLIC_DOMAIN` | the Docker image | the platform's public address, when `OBSERVE_PUBLIC_URL` is not set | [Observer with Docker](./observer-with-docker.md) |
| `OBSERVE_OWNER_PASSWORD` | the Docker image | the first owner's password; written to a file for `OBSERVE_OWNER_PASSWORD_FILE` | [Observer with Docker](./observer-with-docker.md#run-it) |
| `VERCEL_PROJECT_PRODUCTION_URL` | the observer on Vercel | the default `OBSERVE_PUBLIC_URL` | [Observer on Vercel](./observer-on-vercel.md) |
| `CRON_SECRET` | the observer on Vercel | the secret Vercel Cron sends to `/api/cron` | [Observer on Vercel](./observer-on-vercel.md#what-runs-where) |

## The registration service

Only for running your own, with `next-observer registration-server`.

| Variable | Default | What it does |
|---|---|---|
| `OBSERVE_REGISTRATION_URL` | required | the service's HTTPS address, the same as on the observers |
| `OBSERVE_REGISTRATION_DB` | required | its SQLite file |
| `OBSERVE_REGISTRATION_PRIVATE_KEY_FILE` | required | the Ed25519 signing key |
| `OBSERVE_REGISTRATION_SMTP_URL` | required | the mail server, `smtp://` or `smtps://` |
| `OBSERVE_REGISTRATION_FROM` | required | the sender of the key emails |
| `OBSERVE_REGISTRATION_HOST`, `OBSERVE_REGISTRATION_PORT` | loopback, `4320` | where it listens |

The steps are in [the package README](https://github.com/ataztech910/nextjs-observe/tree/master/packages/next-observer#run-the-registration-service).

## The task worker

For `next-observer task-worker`; `OBSERVE_TASK_WORKER_KEY` and `OBSERVE_TASK_APP` go to the observer too.

| Variable | Default | What it does |
|---|---|---|
| `OBSERVE_TASK_WORKER_KEY` | required | the worker key, at least 24 characters |
| `OBSERVE_TASK_APP` | required | the app the jobs belong to |
| `OBSERVE_TASK_REPO` | required | the repository folder to work in |
| `OBSERVE_TASK_OBSERVER_URL` | `http://127.0.0.1:14318` | the observer, on `localhost` or `127.0.0.1` only |
| `OBSERVE_TASK_GITHUB_REPO` | none | `OWNER/REPO` on GitHub |
| `OBSERVE_TASK_PROVIDER` | `codex` | the CLI Kitana uses: `codex` or `claude` |
| `OBSERVE_TASK_BASE` | `HEAD` | the commit a job's branch starts from |
| `OBSERVE_TASK_WORKTREES` | a folder in the system temp folder | where each job gets its own checkout |
| `OBSERVE_TASK_FILES` | chosen per job, at most six | comma-separated files a job may change |
| `OBSERVE_TASK_TEST_COMMAND` | none | a JSON array, for example `["npm","test"]`, run before the job's commit |

See [CLI commands](./cli-commands.md#task-worker).
