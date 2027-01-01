---
title: CLI commands
---

# CLI commands

The observer is one command, `next-observer`. Run it without installing it:

```bash
npx next-observer@^0.3 <command> [flags]
```

`next-observer --help` (or `-h`) prints the list below in short. An unknown command or flag prints the error and the
help, and exits with code 1. The APM agent (next-observe) has no command of its own: it lives in your app.

Flags that also have an environment variable name it below; a flag wins over its variable. All variables are in
[Environment variables](./environment-variables.md).

## start

```bash
next-observer [start] [--port <n>] [--host <host>] [--root <dir>]
```

The default command: a standalone observer that keeps its data. It writes its files to the data folder
(`~/.next-observer`, or `OBSERVE_DATA_DIR`) and asks for the owner on the first start. On your own machine the setup
page opens in the browser. It takes the same flags as [`collector`](#collector).

See [Getting started](./getting-started.md), [On a server](./on-a-server.md) and
[Owner and sign-in](./owner-and-sign-in.md).

## init

```bash
next-observer init [--root <dir>] [--proxy]
```

Connects a Next.js app to the APM agent: installs `next-observe` with the app's package manager, wraps `next.config`
in `withObserve()`, adds `instrumentation.ts` and `instrumentation-client.ts`, and an `observe` script. Safe to run
again. It prints one line per file and the steps it left to you.

| Flag | Default | What it does |
|---|---|---|
| `--root <dir>` | the current folder (`OBSERVE_ROOT`) | the app's folder |
| `--proxy` | off | also writes the proxy route `app/api/next-observe/[...path]/route.*` |

See [Install and configure](./install-and-configure.md).

## dev

```bash
next-observer dev [--root <dir>] [--port <n>] [-- <next dev args>]
```

Starts the observer and `next dev` for the app in `--root`, and stops both together. It points the app at itself
(`OBSERVE_ENDPOINT`), so the app needs no variables. Everything after `--` goes to `next dev`:

```bash
next-observer dev --root apps/web -- -p 3100
```

Traces live in memory and the UI needs no sign-in, unless you give it `--trace-db` or `--auth-db`. It takes the same
flags as [`collector`](#collector). The `observe` script that `init` writes runs this command.

## collector

```bash
next-observer collector [flags]
```

Only the observer, with nothing kept unless you ask for it: for tests, demos and setups that name every file.

| Flag | Variable | Default | What it does |
|---|---|---|---|
| `--host <host>` | `OBSERVE_HOST` | `127.0.0.1` | the address to listen on |
| `--port <n>` | `OBSERVE_PORT` | `4318` | the port |
| `--root <dir>` | `OBSERVE_ROOT` | the current folder | where `observe.checks.*` and `observe.agents.*` are read |
| `--api-key <key>` | `OBSERVE_API_KEY` | none | the ingest key the app sends as `x-api-key` |
| `--ui-password <password>` | `OBSERVE_UI_PASSWORD` | none | one shared password for the UI, the API and the chat |
| `--auth-db <file>` | `OBSERVE_AUTH_DB` | none | the owner's file: owner setup and sign-in |
| `--trace-db <file>` | `OBSERVE_TRACE_DB` | in memory | keeps traces in SQLite. A new file also gets an owner file next to it, unless `--demo` or `--ui-password` is given. |
| `--trace-retention-days <n>` | `OBSERVE_TRACE_RETENTION_DAYS` | `14` | how long traces are kept |
| `--semantic-db <file>` | | none | Semantic checkpoints: on a loopback observer, or with both an ingest key and a UI password |
| `--capture-dir <dir>` | `OBSERVE_CAPTURE_DIR` | none | run archives and the run APIs |
| `--performance-report-dir <dir>` | `OBSERVE_PERFORMANCE_REPORT_DIR` | none | external performance reports; needs `--capture-dir` |
| `--demo` | | off | preloads the demo shop: a regression in v2, inventory errors, an N+1, an error new in v2 |

An observer on a public address (`--host 0.0.0.0`) with an owner needs an HTTPS `OBSERVE_PUBLIC_URL` and an ingest
key. See [Databases](./databases.md), [Semantic sessions](./semantic-sessions.md) and
[Run archives and performance reports](./runs.md).

## owner reset-password

```bash
printf '%s\n' "$new_password" | next-observer owner reset-password [--auth-db <file>]
```

Sets a new owner password, read from stdin, and signs out every session. `--auth-db` (or `OBSERVE_AUTH_DB`) names the
owner's file; with the owner in PostgreSQL no file is needed. See
[Owner and sign-in](./owner-and-sign-in.md#reset-the-password).

## migrate-traces

```bash
next-observer migrate-traces --from <sqlite-file>
```

Copies a SQLite trace file into the configured telemetry database: `OBSERVE_STORAGE` (or
`OBSERVE_TELEMETRY_STORAGE`) set to `postgres`, with `OBSERVE_DATABASE_URL`. It prints how many spans it read,
copied and found already there, so it is safe to run again. See
[Databases](./databases.md#move-to-another-database).

## playwright-runner setup

```bash
next-observer playwright-runner setup
```

Builds the Docker image that runs uploaded Playwright tests in an isolated container. Run it once on the observer's
host, then start the observer with `OBSERVE_PLAYWRIGHT_UPLOADS=on`. See [Playwright tests](./playwright-tests.md).

## registration-server

```bash
next-observer registration-server
```

Runs your own registration service, which emails signed activation keys. It listens on loopback, port 4320
(`OBSERVE_REGISTRATION_HOST`, `OBSERVE_REGISTRATION_PORT`). You need it only to issue keys yourself; see
[the package README](https://github.com/ataztech910/nextjs-observe/tree/master/packages/next-observer#run-the-registration-service).

## task-worker

```bash
next-observer task-worker [--once]
```

Takes the task jobs approved in the observer and works on them in a local repository with Kitana or the GitHub CLI.
It asks the observer for a job every 1.5 s; `--once` takes one job, or none, and exits.

| Variable | What it is |
|---|---|
| `OBSERVE_TASK_WORKER_KEY` | the worker key, at least 24 characters, the same as the observer's |
| `OBSERVE_TASK_APP` | the app the jobs belong to |
| `OBSERVE_TASK_REPO` | the repository folder to work in |
| `OBSERVE_TASK_OBSERVER_URL` | the observer, on `localhost` or `127.0.0.1` only. Default: `http://127.0.0.1:14318`. |
| `OBSERVE_TASK_GITHUB_REPO` | optional: `OWNER/REPO` on GitHub |
| `OBSERVE_UI_PASSWORD` | the observer's UI password, if it has one |

The worker removes `OPENAI_API_KEY`, `ANTHROPIC_API_KEY` and `AZURE_OPENAI_API_KEY` from its own environment, so
Kitana uses the CLI's subscription and not a metered key.
