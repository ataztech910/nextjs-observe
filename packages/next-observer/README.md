# next-observer

The **observer** for Next.js: one process that receives your app's telemetry, shows it, and has **AI agents** investigate
it. A server, a UI, an anomaly detector and the agents — started with `npx`, never installed into your app.

```bash
npx next-observer init     # once: connects the app (installs the APM agent, next-observe, into it)
npm run observe            # the observer + `next dev`; open http://127.0.0.1:4318
```

No app at hand? `npx next-observer collector --demo` starts the observer with a sample shop that has four things to
find: a deployment that made checkout slower, a failing endpoint, an N+1 query, and an error the last deployment brought.

![Overview: requests, latency, errors, and a banner saying the last deployment looks like a regression](https://raw.githubusercontent.com/ataztech910/nextjs-observe/master/docs/screenshots/overview.png)

## Two packages, one letter apart

| | [`next-observe`](https://www.npmjs.com/package/next-observe) | [`next-observer`](https://www.npmjs.com/package/next-observer) |
|---|---|---|
| **What it is** | the **APM agent** | the **observer** — a server with a UI and **AI agents** |
| **Where it runs** | inside your Next.js app (a dependency) | next to the app, started with `npx` (never a dependency) |
| **What it does** | collects telemetry and sends it | receives telemetry, shows it, investigates it |
| **Contains AI?** | no — OpenTelemetry only | yes — the AI agents live here |

```
 your Next.js app                          the observer
┌──────────────────────────┐              ┌──────────────────────────────────┐
│ next-observe             │    traces    │ next-observer        (port 4318) │
│ the APM agent            │ ───────────▶ │ server · UI · anomaly detector   │
│ collects and sends       │  OTLP/HTTP   │ AI agents that investigate       │
└──────────────────────────┘              └──────────────────────────────────┘
```

**Two kinds of "agent" — they are not the same thing:**

- **APM agent** = `next-observe`. The classic meaning from application performance monitoring: a library inside the app
  that records what happens (requests, timings, errors) and ships it out. It decides nothing.
- **AI agents** = inside `next-observer`. Language models with tools that query the recorded telemetry and answer
  "what is slow, since which deployment, and where in the code". They never run inside your app.

## What you get

See the [Observer workflows guide](../../docs/OBSERVER_WORKFLOWS.md) for current screenshots and walkthroughs.

**Overview** — requests by status class, latency and 5xx rate, each compared with the period before; the slowest and
the busiest routes. When the latest deployment made a route slower or more error-prone, a banner says so with the
measured numbers, and **Investigate** hands the question to the AI agents.

**AI agents that investigate — asked or on their own.** The anomaly detector watches incoming traces; when errors or
latency jump it starts an investigation by itself. The agents get facts only from tools over your telemetry, and the
evidence cards under a report are built by code from those tool results, not written by the model.

![Chat: the detector noticed slow requests and the AI agents traced them to a function and a deployment](https://raw.githubusercontent.com/ataztech910/nextjs-observe/master/docs/screenshots/chat.png)

**Errors as defects** — one entry per "this operation fails with this message", not per failed request: where the
error originated, which requests fail because of it, when it was first seen, and whether the last deployment brought it.
Server and browser alike: with `next-observe`'s client in the page, an uncaught exception, a promise nobody awaited, a
`console.error` (React's error boundaries report there), a resource that failed to load, a JSON request answered with
HTML or a hydration mismatch is a defect too, marked BROWSER.

![Errors: two defects, the first marked NEW IN V2](https://raw.githubusercontent.com/ataztech910/nextjs-observe/master/docs/screenshots/errors.png)

**Traces** — a waterfall, the critical path (the spans that decided the duration), each operation's own time, and how
this call compares with the others of its kind.

![A trace with the critical path highlighted and a table of where the time went](https://raw.githubusercontent.com/ataztech910/nextjs-observe/master/docs/screenshots/trace.png)

Every trace says who caused it. The **Traffic** filter shows real traffic or the synthetic runs of the observer's own
checks — each marked `check · <name>` — and **Investigate** on a trace hands it to the AI agents with the question
already asked: why it failed, or where the time went.

![Traces filtered to the checks' synthetic runs, each marked with its check](https://raw.githubusercontent.com/ataztech910/nextjs-observe/master/docs/screenshots/traces-checks.png)

A span can be fast, without an error, and still carry the wrong answer. When the app records its own verdict as a span
event — `integrity_check` with `ok`, `expected`, `actual` — the observer raises an anomaly on the first `ok: false` and the
trace says so. The AI agents get those checks counted per deployed version (`compare_versions`), so they can name the
version that started returning wrong data and how often it happens:

![A trace with a Wrong data banner: getProductById asked for 1 and got back 3](https://raw.githubusercontent.com/ataztech910/nextjs-observe/master/docs/screenshots/wrong-data.png)

**Semantic sessions** — what a visitor did, as the app describes it: the pages, the state of the components on them,
the actions, prompts and answers of an AI feature — one checkpoint per change, recorded with `next-observe/semantic` and
kept in SQLite (`--semantic-db`). A session opens as a timeline; **Replay** shows a checkpoint in the app itself, and
product feedback left on a page — the problem the person saw and what they expected instead — becomes a task. Sessions are people by default: a browser driven by automation is marked
and filtered apart (**Traffic**), and what the observer's own check runs record is not kept at all.
Locally, without an ingest key, the app's server writes checkpoints through the loopback host with no login, as it
sends traces; with a key it sends `x-api-key` and `x-observe-session`.

![A semantic session: the pages a visitor opened, in order, with replay](https://raw.githubusercontent.com/ataztech910/nextjs-observe/master/docs/screenshots/semantic.png)

**Boards** — say what you want to watch, get a live board. "Checkout p95 and its errors for the last hour, what changed
with the last deploy, and the services" becomes numbers, lists and tiles that keep asking their question again on their
own. Then change it the same way, in the board's chat: "make the numbers bigger", "put the services on top", "add
errors of /api/markets for a week". The board builder is an agent on the observer's model (`OBSERVE_AI=real`: Kitana or
Gemini) whose tools can only make valid blocks: sources from the observer's own data, a 12-column grid, size and
accent tokens — no CSS, no code. Charts over time too, as a line or bars: an operation's p50, p95, calls or error rate
(one line per version when asked: "checkout p95 by version for the week"), or a goal's conversion, converted visits or
visits ("conversion to Paid by hour for a day, as bars"). About 60 points whatever the window; a stretch without calls
or visits is a gap, not a fall to zero. **Pin to board** under any card an investigation finds turns that card into a block too.
**Add to Overview** puts a board on the Overview tab next to the standard overview — up to ten boards, each added after
the ones already there (nothing is replaced): as tabs, one after the other, or with the overview or the boards collapsed
(or say so in the board's chat). With `--trace-db` boards, their chats and this choice
are kept in the same file.

Use the pencil beside a board title to rename it. The same name is shown in Boards and Overview.

On a desktop-sized screen, choose **Edit layout** to move a block by its grip or resize it by the bottom-right handle.
Entering the editor preserves the saved positions. After an edit, overlapping neighbors shift to make room and the grid closes vertical gaps. Each completed change is saved to the board.
Use the arrow keys on a move handle to shift the block, or hold Shift while pressing an arrow key to resize it.

Ask for advice without rendering to get recommendations in the board chat without changing the board or its goals.
On a later turn, ask to move blocks or close a gap to apply the layout change directly.

**Synthetic tests** shows HTTP and Playwright runs. Pause or resume a test, remove it from the schedule, or edit its
five-field cron expression in UTC. Leave cron empty to return to the test's interval. The CLI keeps these settings
beside the trace database, or in `.next-observer-checks.json` in the application root without a trace database.
Import a JSON test definition or an array of definitions. A new HTTP test uses GET or HEAD and a path on the
monitored application. Select one or more local `.spec.ts` or `.test.ts` files to match them to deployed Playwright tests,
or choose a deployed test from the list. JSON can also reference a spec already declared in `observe.checks`.

With a runner configured, upload a standalone TypeScript test directly. Observer assigns a suffix when the
name is taken, such as `auth-flow-2.spec.ts`. Uploaded files are stored with the check configuration and run
hourly unless you set a cron. The [Playwright runner guide](../../docs/OBSERVER_PLAYWRIGHT_RUNNER.md) covers
starting Observer with the native systemd runner, connecting the test target, and using Docker if available.

**Investigations** opens the conversation for errors and regressions. Use it to ask the AI agents a question, review
automatic investigations, and pin evidence to boards. Its red accent distinguishes it from the blue board chat.

**Goals** — product conversions the way Yandex Metrica counts them, over the visits Semantic records (`--semantic-db`).
A goal is a page view (route is / contains / starts with / matches a regular expression), an event — an action the app
records with `recorder.checkpoint({ reason: 'action', state, action: { type, payload } })` from `next-observe/semantic`,
the counterpart of `reachGoal`, optionally narrowed by a payload field — a page depth, or any of these. The Conversions
report shows per goal the conversion rate (converted visits ÷ visits), reaches, converted
visitors and the change against the period before; automated browsers and the observer's own checks are never visits.
A goal counts the visits recorded before it existed, too. A goal's page shows its trend, conversion by app version and
by entry page, where it is reached, and the visits behind it, each one link away from its replay in Semantic. Goals go
on boards too (a goal's number, the Conversions table). Ask the board chat to track a goal and it reuses a matching goal
for that application or makes one from recorded routes or events, then adds a block linked to it. A **funnel** is a goal of 2–5 steps that must happen in this order in one visit (anything in between is fine): its
page shows how many visits took each step, the conversion from the step before, the drop-off with the visits that
stopped there (each a replay away) and how long each step took; on a board it is a funnel block.

From Semantic, use **Create goal on a board** for the session or **Use this event for a goal** in a timeline event.
Choose a board and finish the draft in its chat before sending. The example supplies the recorded routes and events.
The goal counts across visits to that application. Studio prompts and completed renders are separate goal signals.

The application you pick in Goals, Semantic sessions, or Overview is remembered in the current browser.
A link to a particular application or session keeps its own context.

**Next to the traces** — what Metrica cannot show. Each checkpoint names the trace it was recorded in (`traceId`), so a
goal's page joins its visits to the server's spans: conversion by app version next to the p95 and failure rate of those
visits' requests; visits that **met a failure** (an error status or a 5xx, before reaching the goal — a failure after
it cannot have kept the visit from converting) against those that did not and those with no trace data, each visit in
exactly one; and for a funnel, per step, the most common failures (with their cause, the deepest failing span) and the
slowest requests of the visits that dropped off there, next to the same requests in the visits that went on. A link, not
proof of a cause — the page says so. On a board it is a cohorts block. It needs checkpoints with trace ids: a page whose
requests to its own server carry a `traceparent` gives each checkpoint the trace of what the server did meanwhile;
without them every visit is "no trace data" and the page says how to fix it. The newest 1,000 visits of the period are read.
`--demo` with `--semantic-db` adds a week of shop visits with their traces, and four goals.

**One operation up close** — its latency distribution, and a note when the calls fall into two clearly separate speeds
(a fast and a slow path, or the version before and after a deployment).

![An operation page: details per version and a latency histogram with two speeds](https://raw.githubusercontent.com/ataztech910/nextjs-observe/master/docs/screenshots/operation.png)

**Copy prompt** — on a trace, a defect or a finished investigation: a ready prompt for a coding agent (Claude Code,
Cursor, …) with the measured facts and the task, so the fix starts from data instead of a retelling.

Also: cold starts are not regressions (the first request of a route after a server start is left out of latency and
marked), no Docker and no external backend, and it accepts OTLP/HTTP from any OpenTelemetry SDK — not only `next-observe`.

Requires Node.js 22.18+.

## OTLP trace ingestion

The backend receiver accepts `POST /v1/traces` as OTLP/HTTP JSON or protobuf, optionally gzip-compressed.
The existing span/query fields remain available. Decoded spans also expose `startTimeUnixNano` / `endTimeUnixNano`
as exact decimal strings, normalized `links`, and an `otlp` object (`schemaVersion: 1`) containing supported typed
source fields: attributes (including int64/bytes), resource/scope/schema metadata, flags, trace state, events, links
and dropped counts. Integers outside JavaScript's safe range are strings in the display attribute projection too.
This supported-field representation is not a byte-for-byte archive: unknown protobuf/JSON fields are not retained.

Invalid trace batches are rejected atomically with HTTP 400 before insertion. Empty OTLP requests remain valid.
Failures return OTLP Status code/message in the request encoding; JSON also retains the legacy `error` property.
Defaults are 10 MiB before/after decompression, 10,000 spans, nesting depth 32 and 250,000 decoded values/wire fields.
Programmatic `startCollector({ traceLimits: { maxSpans, maxDepth, maxValues } })` adjusts the decoded limits.
Counts/depth apply independently; a request can hit the value limit before its span-count limit.

MemoryStorage deduplicates `(traceId, spanId)` atomically: the first accepted observation wins while retained.
Retries do not inflate stats or detector input. Eviction removes the dedup identity, so replay after eviction can be
accepted again. Custom storage adapters can implement optional `insertSpansOnce()` to provide the same contract;
legacy `insertSpans()` adapters remain supported and own their deduplication/detector-input behavior.

`GET /api/traces/:id` adds `completeness.historyComplete` (false after any storage eviction) and
`completeness.missingParentCount` (parents absent from currently stored spans). Neither proves all spans arrived.
Storage is still volatile; durable capture/replay is a separate upcoming change.

## OTLP metrics ingestion

`POST /v1/metrics` accepts JSON/protobuf and gzip with the same transport/auth/body limits as traces.
Supported types are Sum (Counter/UpDownCounter), Gauge and explicit Histogram. Delta/cumulative temporality,
monotonicity, resource/scope/schema metadata, point attributes, flags, exemplars and exact int64/timestamps are
preserved. ExponentialHistogram and Summary are rejected with HTTP 400; they are not silently acknowledged.
Invalid or conflicting batches are rejected atomically. Point limits are configurable through `metricLimits`
(`maxPoints`: 10,000, `maxDepth`: 32, `maxValues`: 250,000 by default).

A separate `MemoryMetricStorage` retains 100,000 raw points by insertion order by default; the span-only
`StorageAdapter` stays unchanged. Use `startCollector({ metricStorage })` for another metric adapter or `false`
to disable metrics (ingest/query then return 503). Identical retained stream/interval retries are idempotent;
conflicting values or source details return 400. Identity includes resource/scope, metric name/unit/type,
temporality/monotonicity, point attributes and start/end timestamps. Dedup expires with eviction/restart.

- `GET /api/performance/capabilities`: enabled signals/types.
- `GET /api/performance/metrics?name&service&fromMs&toMs&limit&offset`: typed points, `total`, `truncated`,
  `nextOffset` and `historyComplete`. Page limit defaults to 100 (maximum 1,000). The default raw-record page
  budget is 16 MiB; follow `nextOffset` even when a page contains fewer than `limit` points. Configurable via
  `new MemoryMetricStorage(maxPoints, maxQueryBytes)`. A single oversized record fails explicitly.

These queries use the same UI Basic auth protection as trace queries; ingest retains x-api-key auth.
Cumulative checkpoints, reset epochs, out-of-order points and changed bucket schemas remain separate records;
there is no automatic differencing, rate calculation, cross-point merge or averaging of percentiles.
Per-point histogram p50/p75/p90/p95/p99 are **approximate**, with bucket lower/upper bounds and the interpolation
method named in the response. Unbounded buckets without observed min/max have a null estimate; empty,
aggregate-only or no-recorded-value populations have no quantiles. This is not exact sample percentile data.
Metric collection in Observe, experiment run partitions/capture and metric visualization are subsequent work.

## Commands

```bash
next-observer [start]                                             # standalone, persistent
next-observer init [--root <dir>] [--proxy]                          # connect a Next.js app (see below)
next-observer dev [--root <dir>] [--port <n>] [-- <next dev args>]   # the observer + your app's `next dev`
next-observer collector [--host <h>] [--port <n>] [--api-key <k>] [--ui-password <p>] [--demo]   # the observer alone
```

`dev` and `collector` both take `--trace-db <file>` (traces kept on disk in SQLite, so a restart does not wipe them;
`--trace-retention-days <n>`, default 14, is how long — without `--trace-db` they live in memory), `--semantic-db <file>` (semantic sessions, kept in SQLite — the **Semantic** page needs
it) and `--capture-dir <dir>` (experiment run archives — the **Performance** page appears with it).
A missing folder of a database file is created on start, so an app's git-ignored `--trace-db .observe/traces.db` works
on a fresh clone.

Run them with `npx next-observer <command>`; installed globally (`npm i -g next-observer`) the command is also
available as `nxo`.

`next-observer init` installs the APM agent, `next-observe`, with the project's package manager, wraps the exported `next.config` in
`withObserve()`, creates `instrumentation.ts` and `instrumentation-client.ts` (in `src/` when the app lives there; `.js`
without TypeScript) and adds an `observe` script. Already connected files stay untouched; an existing `register()` is
never rewritten — init says what to add. `--proxy` also creates the runtime proxy route for browser spans.

`next-observer dev` is a convenience for local work: it starts the observer and then your app's own `next dev` in the
same terminal. The app stays yours — the observer only launches it.

`next-observer collector` runs the observer alone — next to `next dev` in another terminal, or on a server for
production. ("Collector" is the OpenTelemetry word for the server that receives telemetry; here it comes with the UI,
the detector and the AI agents.) `--demo` preloads the sample shop and keeps sending live traffic, so the detector and
the AI agents have something to find without an app.

## On a server

Run standalone Observer behind an HTTPS reverse proxy on the same host. Set the public origin and the
ingest key in the service environment. The proxy preserves the public Host header and sets
`X-Forwarded-Proto: https`. The setup form is available until the first owner is created, so restrict
access during initial deployment.

```dotenv
OBSERVE_PUBLIC_URL=https://observer.example.com
OBSERVE_API_KEY=replace-with-ingest-key
OBSERVE_DATA_DIR=/var/lib/next-observer
```

```bash
npx next-observer start
```

By default Observer listens on loopback. The app uses the reachable collector address and the same
ingest key. `/health` stays available for uptime checks. The `collector` command still supports
`--ui-password` for installations using a shared password. To switch to a persistent owner account,
follow [the migration steps below](#migrate-a-server-using-a-shared-password).

Use persistent storage for the telemetry and application state. The trace retention setting
controls how long previous versions are available for comparison. On a public collector, the
app's server sends semantic checkpoints with `x-api-key` and `x-observe-session` set to the
visitor's recorded session. This permits writing the checkpoint, replaying that session and
recording its feedback. The ingest key stays on the app's server.

### With Docker

The image `ghcr.io/ataztech910/next-observer` (amd64 and arm64) is published for every npm release, tagged with the
version, `0.3` and `latest`. It is built from
[`deploy/observer`](https://github.com/ataztech910/nextjs-observe/tree/master/deploy/observer). It listens on the
platform's `PORT` (Render, Railway) or on 4318, takes the public origin from `RENDER_EXTERNAL_URL` or
`RAILWAY_PUBLIC_DOMAIN` unless `OBSERVE_PUBLIC_URL` is set, and runs as the unprivileged `node` user.

```bash
docker run -p 4318:4318 -v observer-data:/data \
  -e OBSERVE_PUBLIC_URL=https://observer.example.com -e OBSERVE_API_KEY=replace-with-ingest-key \
  -e OBSERVE_OWNER_EMAIL=you@example.com -e OBSERVE_OWNER_PASSWORD=replace-with-initial-password \
  ghcr.io/ataztech910/next-observer
```

To build it yourself from a clone: `docker build -t next-observer deploy/observer`.

`OBSERVE_OWNER_PASSWORD` creates the owner on the first start, so nobody else can claim the public address. The image
writes it to a 0600 file for `OBSERVE_OWNER_PASSWORD_FILE` and removes the variable from the observer's environment.
All data lives in `/data`. Without a persistent volume, set `OBSERVE_POSTGRES_URL` (or the ClickHouse variables): traces
and metrics then survive a restart. The owner account and Semantic sessions are still kept only in `/data`. Without a
volume the owner is created again from the variables on each start, while the activation and recorded visits are lost.

### On Render

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/ataztech910/nextjs-observe)

The button reads [`render.yaml`](https://github.com/ataztech910/nextjs-observe/blob/master/render.yaml). It creates one
web service from the image on the Starter plan (0.5 CPU, 512 MB, about $7 a month) with a 1 GB disk on `/data`, so
traces, the owner, settings and Semantic sessions survive restarts and redeploys. The form asks for the owner's email
and password. The password needs at least 12 characters, an uppercase letter and a number, otherwise the service does
not start. The ingest key is generated: in the app, set `OBSERVE_ENDPOINT` to the service's `onrender.com` URL and
`OBSERVE_API_KEY` to the key from the service's Environment tab.


## Set up the instance owner

For a standalone installation, run:

```bash
npx next-observer
```

Open `http://127.0.0.1:4318` if the browser did not open automatically. On a direct local connection,
you create the owner by entering an email and password. The form shows the rules, a strength bar,
and a button to reveal the password. Then request a free activation key from the setup screen.
[Follow the illustrated setup and activation guide](../../docs/OBSERVER_WORKFLOWS.md#start-observer-and-create-the-owner). Observer keeps local application data in `~/.next-observer` by default.
Set `OBSERVE_DATA_DIR` to choose another directory.

### Operate a collector directly

A new persistent Observer installation opens the owner setup screen on its first start and creates
an authentication database next to the trace database. Use `--auth-db` to choose another location
or to enable owner sign-in on an existing installation. Local demo and in-memory runs can still start
without an account.

```bash
npx next-observer collector --auth-db ./observer-auth.sqlite --trace-db ./traces.sqlite
```

On the first interactive local start, Observer opens the one-time setup link in your browser.
You can also open the link shown in the startup output. On a service host, the startup link
uses the configured public HTTPS address. Keep the link private until the owner account is created.

Enter an email address and password to create the owner. On later visits, use **Sign in**.
The account and active sessions persist across restarts. Store the authentication database
with your other Observer backups. If registration is configured, Observer then offers to
email the owner a free activation key.

![Observer first-run owner setup](https://raw.githubusercontent.com/ataztech910/nextjs-observe/master/docs/screenshots/observer-owner-setup.png)

### Provision a public deployment

Behind an HTTPS reverse proxy on the same host, the standalone command shows the email and
password form until the first owner is created. Restrict access to the site during setup. The proxy
must preserve the public Host and set `X-Forwarded-Proto: https`.

Set `OBSERVE_PUBLIC_URL` to the external HTTPS origin before exposing Observer through a reverse
proxy, even when the collector listens on loopback. With that origin and the ingest key configured,
the deployment can provision the first owner before Observer starts serving requests. Set `OBSERVE_OWNER_EMAIL` and mount the owner's initial
password as a secret file, then set `OBSERVE_OWNER_PASSWORD_FILE` to that file's path. The first
visit opens **Sign in**, and the owner can request the activation email after signing in.
Provisioning applies only when the owner database has no owner. Later starts keep the existing account.

### Migrate a server using a shared password

Keep the trace, semantic, and check configuration paths. Add `OBSERVE_AUTH_DB` pointing to a
persistent file writable by the Observer service account. Set `OBSERVE_PUBLIC_URL` to the external
HTTPS origin and keep the existing `OBSERVE_API_KEY` for telemetry ingestion. Configure the reverse
proxy to pass through the public Host header. Restart Observer and open the one-time setup link from the startup output to create the owner. Once enabled, the UI and user-facing API require an owner cookie. The telemetry ingest key
and the task worker key continue to authenticate their own endpoints.

### Reset the owner's password

On the machine running Observer, use the same authentication database and service account as the
collector. The command reads the new password from stdin and revokes existing browser sessions.

```bash
IFS= read -r -s -p 'New owner password: ' observer_new_password
printf '\n'
printf '%s\n' "$observer_new_password" | npx next-observer owner reset-password --auth-db ./observer-auth.sqlite
unset observer_new_password
```

## Register a free installation

A configured registration service adds an **Activate your free copy** step after owner setup.
The owner requests a free key for their account email, receives the activation key in the email
and pastes it into Observer. In the hosted email, select **Copy activation key** and then **Copy key**
in the browser, or select the key shown in the message. The key is tied to that installation and owner
email. Observer verifies it locally and keeps it in the authentication database. The collector can
restart and keep working when the registration service is offline.

![Observer's free activation page with the email request and activation key field](https://raw.githubusercontent.com/ataztech910/nextjs-observe/master/docs/screenshots/observer-activation.png)

### Run the registration service

Create a dedicated directory and an Ed25519 signing key on the registration server. Keep the private key
on that server and distribute the public key to the Observer installations using it.

```bash
umask 077
openssl genpkey -algorithm Ed25519 -out registration-private.pem
openssl pkey -in registration-private.pem -pubout -out registration-public.pem
```

Set the following environment on the registration server. Use the same HTTPS origin on the installer
and the server. Use a URL-encoded SMTP credential and set it through the service environment.

```dotenv
OBSERVE_REGISTRATION_URL=https://register.example.com
OBSERVE_REGISTRATION_DB=/var/lib/observer-registration/registrations.sqlite
OBSERVE_REGISTRATION_PRIVATE_KEY_FILE=/etc/observer-registration/private.pem
OBSERVE_REGISTRATION_SMTP_URL=smtps://user:password@smtp.example.com:465
OBSERVE_REGISTRATION_FROM=Observer Registration <registration@example.com>
```

Run `npx next-observer registration-server`. The process binds to loopback on port 4320 by default.
Expose it at the configured HTTPS origin through a reverse proxy. The service records the owner email,
installation ID and issuance timestamps needed to resend the same key. Requests carry the installation ID
and email. Telemetry and project data stay in Observer's own storage.

### Require activation in an Observer instance

Configure the collector with both the registration URL and the verification key from the registration service.
For an existing collector, also configure an owner database. A new persistent collector creates it
automatically. Preserve the owner database when restoring backups to retain the same installation ID.

```dotenv
OBSERVE_REGISTRATION_URL=https://register.example.com
OBSERVE_REGISTRATION_PUBLIC_KEY_FILE=/etc/next-observer/registration-public.pem
```

Restart the collector, then open its UI as the owner. The first request for a key uses the registration service.
Pasting a key from the inbox and all later sign-ins work without a connection to that service.
Changing the registration origin or rotating the verification key requires the owner to request
and apply a new key.

## Change the telemetry database from Settings

Sign in as the instance owner and open **Settings → Database**. Switch between the local SQLite trace
store, PostgreSQL (including a Supabase PostgreSQL connection), and ClickHouse. Observer initializes its
telemetry tables in the destination and applies the switch while it is running. The selected connection
takes precedence over the telemetry environment settings on restart. The UI never returns its credentials.

- **Connect and use the destination as is** starts writing to that database. Use an empty database or
  schema for a fresh start. Observer also reads existing data in a previously configured destination.
- **Copy existing traces and metrics, then switch** copies retained SQLite traces and metrics still in
  memory to PostgreSQL or ClickHouse. Existing trace and span identifiers stay the same. Ingest responds
  with a retryable 503 during the copy. If the switch fails before activation, Observer keeps using the
  source. Retrying the copy deduplicates previously transferred points and spans.

This screen covers trace and metric storage. Semantic sessions, goals, tasks, boards, scheduled checks,
owner accounts and AI settings still use their local installation files. For an endpoint with its own remote
credentials, use TLS and a database account with permission to initialize Observer's telemetry schema.

## Use your own PostgreSQL

Set `OBSERVE_POSTGRES_URL` to store incoming traces and metrics in PostgreSQL, including a Supabase
Postgres database. Owner accounts and sessions continue to use Observer's local SQLite database. Observer
creates its telemetry tables and indexes in the `observer_telemetry` schema. The role
needs permission to create that schema on first start, or to create and modify tables and indexes in
an existing schema. Use a dedicated schema owner or application role.

For a long-running Observer, use a direct PostgreSQL connection. A Supabase instance on an IPv4-only
network can use the Session pooler. Put the complete connection URL in the service's secret environment
and verify the database certificate for remote connections. Set one telemetry backend URL per collector.

```bash
export OBSERVE_POSTGRES_URL='postgresql://observer@db.example.com:5432/observer?sslmode=verify-full'
export OBSERVE_TRACE_RETENTION_DAYS=90

npx next-observer collector --trace-db ./traces.sqlite --semantic-db ./semantic.sqlite
```

Keep your existing SQLite paths to preserve boards, checks, semantic sessions, goals and tasks. Overview
aggregates are computed in PostgreSQL. Trace retention follows the latest span in each trace, and
metric retention follows each point's receipt time.

Use the same connection settings to copy traces from an SQLite snapshot. The command keeps trace and span
IDs and skips spans that were copied by an earlier run. The snapshot stays read-only. Choose a destination
retention period that covers the oldest source span before importing.

```bash
npx next-observer migrate-traces --from ./observer-traces-snapshot.sqlite
```

## Use your own ClickHouse

Set `OBSERVE_CLICKHOUSE_URL` to an HTTP(S) endpoint to store live traces and metrics in your ClickHouse
database. Observer computes Overview aggregates in ClickHouse and uses the same trace IDs for the waterfall,
boards, and links from recorded sessions. Without this setting, the default storage behavior applies.
A file-backed SQLite installation also calculates Overview on a read-only worker so long time windows
can run while the collector serves other pages.

Create a database for one Observer installation. Its account needs permission to create tables and a
materialized view in that database, insert telemetry, and read the tables. Export the connection settings
in the Observer service environment. Credentials belong in the service's secret configuration.

```bash
export OBSERVE_CLICKHOUSE_URL=https://clickhouse.example.com:8443
export OBSERVE_CLICKHOUSE_DATABASE=observer
export OBSERVE_CLICKHOUSE_USER=observer
# Set OBSERVE_CLICKHOUSE_PASSWORD through the service environment.
export OBSERVE_TRACE_RETENTION_DAYS=90

npx next-observer collector --trace-db ./traces.sqlite --semantic-db ./semantic.sqlite
```

With ClickHouse configured, keep `--trace-db` set to the existing SQLite path to retain boards and
scheduled test configuration. The semantic SQLite path still holds recorded sessions, goals and tasks.
ClickHouse manages telemetry retention with table TTLs. Choose the span retention when creating the
tables, and update the database TTL explicitly if you later change the retention configuration.
Run one writing Observer instance per ClickHouse database.

To migrate existing traces, take a consistent snapshot of the SQLite database and import it with
the same ClickHouse environment. The command keeps original trace and span IDs, skips duplicates
on retry, and leaves the SQLite file untouched. Set the destination retention long enough to include
the oldest timestamp in the snapshot. Switch the collector after the copied history is verified.

```bash
npx next-observer migrate-traces --from ./observer-traces-snapshot.sqlite
```

## Models for the AI agents

With owner sign-in enabled, use **Settings → AI models** to select Google Gemini, Anthropic, OpenAI,
Kitana, the mock model, or the server's environment configuration. A direct API key stays in the local
owner database and is never echoed back to the browser. Restrict access to this file and its backups.
Saving the setting applies it to new Investigations and Board messages. Active calls finish on their
previous model, and the next investigation starts a fresh model conversation.

For Gemini, Anthropic and OpenAI, the model picker can load available models from the provider
using the saved, environment or newly entered API key. The public LiteLLM cost map supplies
reference models and estimated prices per million tokens. Pick a model to populate supported
rates and edit them to match your account. Custom model IDs and manual rates are supported.

When a real AI model is active, **Usage & Costs** appears in the sidebar. It lists new questions and separates
totals by Investigations and Boards. Owners can still open `/usage` to see previous usage. USD
estimates use the rates you enter for input, output and cached input per million tokens. Configure the
rates for your selected model. The report marks calls whose provider skipped token metadata, such as
the current Kitana adapter, and marks totals with partially priced or partially measured calls. Rates
apply when the call executes. Historical questions from before metering do not have usage records.

Connected applications can submit a model-usage record to `POST /api/usage/events` with the
server-side `x-api-key` used for ingest. Send `id`, `app`, `operation`, `started` (Unix milliseconds),
`calls`, `input`, `output` and `estimated`, plus `usd` and `traceId` when available.
Use a stable event ID per application. Replays with the same application and ID are deduplicated.
The report displays these records under **Applications**. Omit prompts and responses.



| `OBSERVE_AI` | Model |
|---|---|
| `mock` (default) | deterministic stand-in — the whole pipeline runs without a model, tokens or a network |
| `real` | Gemini when `GEMINI_API_KEY` + `GEMINI_MODEL` are set, otherwise [Kitana](https://www.npmjs.com/package/@kitana-sdk/adk) (Claude / Codex CLI, Ollama, API keys) |

One investigation makes 7–12 model calls. A call that hangs is started again once; "too many requests" (429) and
"overloaded" (5xx) are waited for and retried — up to a minute, as the provider asks. A free Gemini tier allows only a
few requests per minute, so an investigation may pause for that minute; a key without credits, a wrong key or a wrong
model name is explained in the chat in plain words.

The chat keeps a list of investigations — your questions and the ones the observer started on its own — with their
state; pick one to read it again. The observer keeps them (the last 100, in memory), so a reload or another browser
shows the same list; a restart of the observer starts clean.

An investigation can be stopped — the **Stop** button next to "working…" in the chat, for a question you asked and for
one the observer started on its own. What was found until then stays on the page. A model behind an API drops the call
in flight; a CLI model finishes the call it is on and then stops. A stopped (or timed-out) conversation is not continued —
the next question starts a new one.

## Your own AI agents

The built-in AI agents are an orchestrator and three specialists (latency, errors, traffic). To change them, put `observe.agents.ts` (or `.mts`, `.js`, `.mjs`) in the app root. A specialist with a built-in name
(`latency_agent`, `error_agent`, `traffic_agent`) replaces it; a new name adds one. The orchestrator picks specialists by
their `description`; the rules "facts from tools only" and "own tools only" are added to every instruction.

```ts
type Specialist = { name: string; description: string; instruction: string; tools: string[] }

const specialists: Specialist[] = [
  {
    name: 'latency_agent',
    description: 'Finds slow operations and the deployment that made them slow',
    instruction: 'First call compare_versions; then open one slow trace and name the span with the highest selfMs.',
    tools: ['compare_versions', 'search_traces', 'get_trace'],
  },
]

export default specialists
```

The file is plain data — no imports, like `observe.checks.ts` below; the type in it is only there for your editor.
Tools: `get_services`, `get_operation_stats`, `compare_versions`, `get_errors`, `search_traces`, `get_trace`, `get_goal`.
With `--semantic-db` a fourth built-in specialist, `conversion_agent`, answers goal and funnel questions with `get_goal`
(a goal's visits, conversion, and where a funnel loses visits, with example failed traces); without recorded visits
`get_goal` answers with a note.
`next-observer` validates the file and lists the loaded specialists on start. It also watches the app root: create or
change `observe.agents.*` (or `observe.checks.*`, below) while it runs and it reloads the file — no restart, so the
telemetry you already have stays. A file that does not load keeps what was running, with a line saying why. Only that
one file is reloaded (not modules it imports); reloaded agents start new chat conversations, reloaded checks start
with a fresh history.

## Connect n8n to Observer

Open **Settings → Integrations → Connect n8n** as the Observer owner. Set the project ID
used for this application in Observer, then enter your n8n instance URL and an API key
with `workflow:list`, `workflow:read`, `execution:list` and `execution:read`.

Select **Test connection** to check access and load workflows. Choose the workflows to track,
select an import period of one, seven or thirty days, and save the connection. Observer stores the key in the owner database and keeps it
out of browser responses. To change to another instance URL, supply a key for that instance.
The saved connection shows the imported run count, last completed sync and any current
connection error. Observer checks for updates about every 30 seconds for each selected
workflow, subject to the sync queue. The import stores execution metadata and can resume
pagination after a restart. Missing or unsaved executions in n8n can’t be recovered by polling.
The current synchronization does not copy step inputs or outputs.

After connecting n8n, open **Flows** in the sidebar. Project, instance, workflow, status and
period filter the run chart, workflow totals and **Run history**. Choose a workflow name to
open its history. The failure rate uses successful and failed runs, and p95 uses their
recorded durations. Charts and history reflect the import period configured for each instance.

![Flows: run totals, the runs chart and a monitored n8n workflow](https://raw.githubusercontent.com/ataztech910/nextjs-observe/master/docs/screenshots/observer-flows.png)

Select a run ID in **Run history** to open its graph and step timeline. The graph highlights
connections recorded by n8n. If the run's workflow snapshot is unavailable, the graph labels
the current layout or shows recorded steps on their own. Select a step to see its attempts
and timings. Observer requests redacted details and displays the error type when returned.
Use **Open in n8n** to inspect error messages and execution data with your n8n account.

![A failed n8n run: the graph with the failed step, the step timeline and View trace](https://raw.githubusercontent.com/ataztech910/nextjs-observe/master/docs/screenshots/observer-flow-run.png)

**Investigate run** opens an editable draft with the execution and selected step. When n8n
execution custom data includes a `traceId` or `trace_id` and that trace is retained in Observer,
the run and draft also link to the trace. To build a board, ask the board chat for an n8n
workflow by name and project, for example “Graph failures in Order intake over the last 7 days.”
Board blocks use the portion of the requested period covered by that instance’s import window.

To receive a Telegram notification, add an **n8n workflow failed** rule in **Alerts**, choose
the n8n instance and optionally one monitored workflow, and enable the Telegram destination.
After the initial history import, the rule matches newly observed failures that happened after
activation. The message links to the run, and its status appears in **Delivery history**.

### Connect an MQTT broker

Open **Settings → Integrations → Connect MQTT** as the Observer owner. Enter the project ID,
the broker URL (`mqtt://host:1883` or `mqtts://host:8883`), a broker user and password, and
one topic filter per line, for example `devices/+/events`. The user needs read (subscribe)
access to every filter. **Test connection** connects, subscribes to each filter and disconnects;
save the connection after a successful test. The password stays in the owner database and out
of browser responses; leave it empty when editing to keep the saved one.

Observer then stays subscribed with its own client ID, next to your other subscribers, and
reconnects by itself. The connection shows **Connected** once the broker accepted the
subscription, or **Reconnecting** with the reason. For each topic Observer keeps only the time
and size of the last message and the `event_id` and `trace_id` fields of a JSON payload; it
never stores the payload. An empty message (clearing a retained message) is ignored, and at
most 500 topics are kept per connection. **Retained** marks a message the broker kept and sent
on subscribe: it does not prove that the device is alive.

To watch for silent devices, choose **Expected every** for a filter (1 minute up to 24 hours).
A topic under that filter shows **Missed heartbeat** when no live message arrived for longer
than the interval; a retained message re-sent by the broker does not count. The time is
counted from the later of the last live message and the moment Observer subscribed, so a
restart of Observer does not flag every device at once, and a topic shows no status while
Observer is not subscribed. A filter without `+` or `#` that never sent a message is listed
as well and flagged after the interval.

To hear about it in Telegram, add a rule in **Alerts** with the trigger **MQTT heartbeat
missed**, for one broker connection and either one filter with a heartbeat or all of them.
Observer checks every 15 seconds and sends one message per silence, with the topic, the
interval, the last live message and a link to Settings → Integrations. The same silence is not
reported again, also after a restart of Observer; the topic alerts again once a live message
arrived and the device fell silent again. The rule's cooldown applies as for other rules: a
miss during the cooldown is recorded as skipped.

A topic whose last message carries an `event_id` has **Open run**. If your n8n workflow writes
the same `event_id` into the run's custom data (an **Execution Data** node), Observer opens
that run, and from there its trace when the custom data also has a `trace_id`. n8n cannot
search runs by custom data, so Observer reads up to 10 imported runs of the n8n connections of
the same project that started within 10 minutes of the message, closest first. A run that has
not been imported yet (Observer imports every 30 seconds) is found on the next try.

### Connect an assistant to workflow monitoring

In **Settings → Integrations → Connect an assistant**, choose a monitored project and
create a read-only key. Copy the key from the creation screen. Keys expire after 30 days
and can be revoked in the same section. Use a Streamable HTTP MCP client with the copied
endpoint and an `Authorization: Bearer <key>` header.

For Codex, expose the copied key as `OBSERVER_MCP_TOKEN` in the Codex environment and run:

```bash
codex mcp add observer --url http://127.0.0.1:4318/mcp --bearer-token-env-var OBSERVER_MCP_TOKEN
```

For a hosted Observer, use its configured HTTPS endpoint instead. The local HTTPS reverse
proxy must preserve the public Host and send `X-Forwarded-Proto: https` to Observer.
External clients use a manually configured bearer token. MCP limits reads to the chosen
project and provides connection status, the workflow list, failed runs, runs by status, and
redacted run evidence with links back to Observer. Manage connections and keys in the owner UI.

For Claude Code:

```bash
claude mcp add --transport http observer http://127.0.0.1:4318/mcp --header "Authorization: Bearer $OBSERVER_MCP_TOKEN"
```

### Assistant skills

The package ships three [Agent Skills](https://agentskills.io) in `skills/`. Two tell an
assistant how to use these tools:

- **connect-flow-monitoring** walks the owner through connecting n8n in Settings, checks the
  first import and explains how to get a first control run.
- **investigate-failed-flow** finds a failed run, opens the failed step, compares it with the
  last successful run and answers with links to the runs, the step and the linked trace.

The third needs no MCP: **instrument-next-app** adds Observer to a Next.js 16 app. It runs `init --proxy`, marks the
server code worth a span with `'use observe'`, records visits and the actions the owner names for Goals, and proposes
goals and a funnel. It asks before each change and checks that traces, sessions and goals arrive.

Copy the folders into the assistant's skills folder, for example `~/.claude/skills/` for
Claude Code or `~/.codex/skills/` for Codex:

```bash
npm pack next-observer && tar -xzf next-observer-*.tgz package/skills
cp -R package/skills/* ~/.claude/skills/
```

## Telegram alerts

Sign in as the Observer owner and open **Alerts**. Save the Telegram bot token and chat ID,
enable Telegram, then choose which events to send. **Send test notification** checks the saved
destination. The delivery history shows the latest attempts, their source and the Telegram message
ID when delivery is confirmed. An unconfirmed entry means Observer could not verify the outcome.

Under **Alert rules**, add, edit, pause or delete rules. A rule can match an Observer incident
(type, minimum severity and optional service), an external event (optional application ID), or
a goal below a target (converted visits or conversion rate over a rolling window). Goal rules
are evaluated once a minute and rearm after recovery. Minimum visits prevent alerts on sparse data.
You can set a minimum delay between notifications from any rule. Existing channel switches are
imported as editable rules.

The **Service** filter shows names seen in recorded traces. Use **All services** to match any service
or **Enter a service name** to match a service that has yet to report. Use the exact service name
shown on its traces. This filter applies to incidents. External rules match the sender's application ID.

External applications submit JSON to `POST /api/alerts/events` with the same `x-api-key` used for
ingest. Send `id`, `title`, `body`, an optional `app` for rule matching and an optional `traceId`.
Use a stable event ID so replays cannot create duplicate deliveries inside the retained history.
Links in Telegram use the Observer public URL.

## Scheduled checks

Put `observe.checks.ts` (or `.mts`, `.js`, `.mjs`) in the app root to have the observer ask the app on a timer: is it
up, is it fast enough, does it still refuse what it must refuse. The file is plain data — no imports:

```ts
export default [
  { name: 'catalog answers fast', url: '/api/products', expect: { status: 200, maxMs: 300 } },
  { name: 'home page shows the shop', url: '/', expect: { bodyIncludes: 'Porto Shop' } },
  { name: 'guests cannot see orders', url: '/api/orders', expect: { status: [401, 403] } },
  { name: 'checkout refuses a bad quantity', url: '/api/checkout', method: 'POST', body: { quantity: 99 }, expect: { status: 400 } },
]
```

| Field | Default | |
|---|---|---|
| `name` | — | unique in the file |
| `url` | — | a path (sent to the app) or a full `http(s)` URL |
| `method`, `headers`, `body` | `GET` | a `body` that is not a string is sent as JSON |
| `everySeconds` | `60` | at least 5 |
| `timeoutMs` | `10000` | no answer within it is a failure |
| `expect.status` | any 2xx | one status or a list; redirects are not followed — a 302 is an answer |
| `expect.maxMs` | — | the whole answer, body included |
| `expect.bodyIncludes` | — | text the body must contain |

Paths go to `OBSERVE_APP_URL`; without it, to the host and port `next dev` was given (`-H`, `-p`, `PORT`), else
`http://localhost:3000`. That is a guess: when the port is busy, `next dev` moves to the next free one — compare the
address in the observer's banner with the one Next prints, and set `OBSERVE_APP_URL` if they differ.

- Every request carries the header `x-observe-check` (the check's name, URL-encoded) and a trace id of its own, so each
  result links to the trace the app recorded for it.
- These requests are not traffic for the anomaly detector: an expected refusal is not an error, and a quiet app stays quiet.
- While the app is still starting (it has not answered yet, first minute), a refused connection is not a failure — the
  check is tried again every 5 s.
- A body is read only when `maxMs` or `bodyIncludes` asks about it, and then its first megabyte; an event stream is
  never read. So the status of a streaming route can be checked.
- A field that is misspelled, or an expectation that can never hold (a body text on `HEAD`), is an error on start.

### Your Playwright tests as checks

A check can be one of the app's own Playwright test files instead of a request:

```ts
export default [
  { name: 'checkout works', playwright: 'e2e/checkout.spec.ts', everySeconds: 3600 },
  { name: 'search, chromium only', playwright: 'e2e/search.spec.ts', grep: 'filters', project: 'chromium' },
]
```

| Field | Default | |
|---|---|---|
| `playwright` | — | a test file (`*.spec.ts`, `*.test.ts`, …) inside the app root |
| `grep`, `project` | — | passed to `playwright test --grep` / `--project` |
| `everySeconds` | `3600` | at least 60 |
| `timeoutMs` | `180000` | the whole run; the run is stopped after it (from 10 s to 15 min) |

The observer runs `playwright test <file> --reporter=json` from the app's own `node_modules`, in the app root, with
the app's `playwright.config`. The check passes when every test that ran passed; the Checks page lists the failed
tests with their errors and the files Playwright kept (screenshots, traces). **Run now** starts a run at once.

- **One browser at a time.** A Playwright check that comes due while another one runs waits for it ("waiting for the
  browser"), in order, at most once — a slow run delays the next one, it never starts a second browser.
- **Linked to the server.** The run gets `PLAYWRIGHT_BASE_URL` (the app's address) and `OBSERVE_CHECK_HEADERS` — JSON
  with `traceparent` and `x-observe-check` for one trace. Send them with the app's requests and every server span of
  the run lands in that trace: a failed test opens on what the server did. Only to the app — a `traceparent` on a
  third-party request makes the browser send a CORS preflight the other side may refuse:

  ```ts
  // e2e/fixtures.ts — specs import { test, expect } from './fixtures'
  import { test as base } from '@playwright/test'
  export * from '@playwright/test'
  const headers: Record<string, string> = JSON.parse(process.env.OBSERVE_CHECK_HEADERS ?? '{}')
  export const test = base.extend({
    context: async ({ context, baseURL }, use) => {
      const origin = baseURL && new URL(baseURL).origin
      if (origin) await context.route((url) => url.origin === origin, (route) => route.fallback({ headers: { ...route.request().headers(), ...headers } }))
      await use(context)
    },
  })
  ```

  and in `playwright.config`: `baseURL: process.env.PLAYWRIGHT_BASE_URL ?? 'http://localhost:3000'`.

  The run's trace then holds what the server did while the tests ran, and the trace page says which check it was:

  ![The trace of a check run: hundreds of server spans, marked "check run · site tour", with Investigate](https://raw.githubusercontent.com/ataztech910/nextjs-observe/master/docs/screenshots/trace-check-run.png)
- **Limits on a small host.** On Linux with `systemd-run`, `OBSERVE_PLAYWRIGHT_MEMORY` (e.g. `1G`) and
  `OBSERVE_PLAYWRIGHT_CPU` (e.g. `100%`) put the run in a scope with those limits. The result says which limits were
  applied — `none` where they could not be (macOS, no systemd), never limits that were not set.

Results: the **Checks** page — every check with its state, the last answer, a bar per run and a link to the trace of the
last failed request — and `GET /api/checks` (the last 50 runs per check and how many failed in a row).

![Checks: Playwright runs of the app's own tests — a failed run lists its failed tests, their errors and the server spans of the run](https://raw.githubusercontent.com/ataztech910/nextjs-observe/master/docs/screenshots/checks.png)

**When a check keeps failing, the AI agents look into it on their own** — the same way as with an anomaly in real
traffic: it appears in the chat, and the investigation starts from the trace of the failing request.

- twice in a row → `critical` (it is down now);
- 3 of the last 10 runs → `warning` (it is unreliable — a check failing every third time never fails twice in a row);
- an app that is down is **one** anomaly naming every check that cannot reach it — not one investigation per check;
- one failure is not an anomaly: the first answer after a restart is often just slow;
- after an anomaly the same check — and, when nothing accepted the connection, the same address — is quiet for
  5 minutes, whatever happens meanwhile; `OBSERVE_DETECTOR=off` switches this off too.

**The agents start at most 5 investigations on their own per 60 minutes** (`OBSERVE_AUTO_INVESTIGATIONS`), and at most
2 wait behind the running one: an investigation an hour after its anomaly is no use, and a real model left running
overnight must not spend a subscription. An anomaly over the budget still appears in the chat, marked as not
investigated. Questions you ask are not counted. `GET /api/chat` shows how much is used, per incident type.

## Configuration

| Variable | Default | |
|---|---|---|
| `OBSERVE_AI` | `mock` | `mock` \| `real` |
| `OBSERVE_DETECTOR` | on | `off` disables the anomaly detector |
| `OBSERVE_AUTO_INVESTIGATIONS` | `5/60m` | investigations the agents start on their own per period: `5`, `5/30m`, `5/2h`; `0` = only when asked |
| `OBSERVE_APP_URL` | `http://localhost:3000` | target application for HTTP paths and Playwright checks |
| `OBSERVE_PLAYWRIGHT_RUNNER_SOCKET` | — | Unix socket for the native runner handling uploaded tests, such as `/run/observer-playwright.sock` |
| `OBSERVE_PLAYWRIGHT_UPLOADS` | off | `on` enables Docker execution for uploaded tests when a socket is not configured |
| `OBSERVE_PLAYWRIGHT_MEMORY`, `OBSERVE_PLAYWRIGHT_CPU` | — | memory and CPU limits for a Playwright check run (Linux with `systemd-run`): `1G`, `512M`; `100%` |
| `OBSERVE_KITANA_PROVIDERS` | `claude,codex,ollama,api-key` | the order Kitana tries; on a server without the CLIs `api-key` (with `ANTHROPIC_API_KEY`) |
| `OBSERVE_KITANA_API_MODEL` | `claude-sonnet-5-5` | the model Kitana asks for through the API key |
| `OBSERVE_MODEL_TIMEOUT_MS` | `90000` | how long one model call may take before it is started again |
| `OBSERVE_API_KEY` | — | require `x-api-key` on ingest (`/v1/traces`) |
| `OBSERVE_CAPTURE_DIR` | — | opt-in local run capture directory (`--capture-dir`) |
| `OBSERVE_TRACE_DB` | — | SQLite path for boards and check configuration. Also stores traces when no external telemetry backend is configured |
| `OBSERVE_POSTGRES_URL` | — | PostgreSQL connection URI for external trace and metric storage |
| `OBSERVE_CLICKHOUSE_URL` | — | HTTP(S) endpoint for external trace and metric storage |
| `OBSERVE_CLICKHOUSE_DATABASE`, `OBSERVE_CLICKHOUSE_USER`, `OBSERVE_CLICKHOUSE_PASSWORD` | — | connection settings for the ClickHouse database |
| `OBSERVE_TRACE_RETENTION_DAYS` | `14` | how long traces are kept on disk (`--trace-retention-days`) |
| `OBSERVE_UI_PASSWORD` | — | shared browser password when an authentication database is not configured |
| `OBSERVE_AUTH_DB` | — | persistent SQLite file for owner setup and browser sessions (`--auth-db`) |
| `OBSERVE_PUBLIC_URL` | — | external HTTPS origin for owner authentication on a public installation |
| `OBSERVE_REGISTRATION_URL` | — | HTTPS origin of the registration issuer |
| `OBSERVE_REGISTRATION_PUBLIC_KEY_FILE` | — | local public key PEM file. Set with the issuer URL to require free activation |
| `OBSERVE_PORT`, `OBSERVE_HOST`, `OBSERVE_ROOT` | `4318`, `127.0.0.1`, `.` | same as `--port`, `--host`, `--root` |

Accepts OTLP/HTTP traces from any OpenTelemetry SDK or Collector: `application/json` and `application/x-protobuf`,
optionally `Content-Encoding: gzip`, on `/v1/traces`.

## Experiment run archives

Enable local capture with `next-observer collector --capture-dir ./captures` (or `OBSERVE_CAPTURE_DIR`).
Create a run before configuring its exporters:

```sh
curl -X POST http://localhost:4318/api/performance/runs \
  -H 'Content-Type: application/json' \
  -d '{"runId":"hook-baseline-01","metadata":{"experiment":"C","variant":"baseline","platform":"react-web","sources":[{"name":"manual-hook","available":true}],"clocks":[{"source":"performance","uncertaintyNs":null}]}}'
```

Send OTLP traces/metrics to the usual endpoints with exporter header `x-observe-run-id: hook-baseline-01`.
The header selects one partition for the entire request; use a separate exporter/batch per run. It is authoritative;
metadata and telemetry attributes are preserved without rewriting them. Run IDs are case-sensitive. Unknown runs
are rejected; tagged ingest with capture disabled returns 503. Tagged requests go exclusively to the archive,
independently of live memory retention and the live anomaly detector. The current UI/legacy trace routes display
live data; run visualization is a subsequent step. Existing untagged ingest remains the live path.

Run management/query uses the configured UI Basic auth; OTLP ingest uses `x-api-key` when configured.

| Endpoint | Result |
|---|---|
| `POST /api/performance/runs` | Create `{runId, metadata}`; existing IDs return 409 |
| `GET /api/performance/runs` | Run headers/counts, without per-request inventories; at most 100 runs per directory listing |
| `GET /api/performance/runs/:id` | Versioned manifest, exact raw request hashes/inventory and deduplicated span/point counts |
| `GET /api/performance/runs/:id/spans` | Raw normalized observations, `total`, `truncated`, `nextOffset`, run header |
| `GET /api/performance/runs/:id/metrics` | Typed metric observations with the same pagination contract |
| `GET /api/performance/runs/:id/traces` | Whole-archive trace index, `limit` 1–1000, `offset`, `total`, `nextOffset` |
| `GET /api/performance/runs/:id/traces/:traceId` | Run-isolated spans, `totalSpans`, `truncated`, missing parents in view; detail bounded to 2,000 spans / 16 MiB span JSON |
| `POST /api/performance/runs/:id/finalize` | Atomically publish the frozen manifest; repeated finalization returns the same manifest |

Both observation endpoints accept `limit` (1–1000, default 100), `offset` (default 0), and JSON-encoded `where`:
`[{"target":"resource","key":"service.name","value":{"stringValue":"my-app"}},
{"target":"observation","key":"observe.perf.phase","value":{"stringValue":"compute"}}]`.
All equality conditions apply to **one span or point**. Resource and observation attributes are separate; int64
predicates use `intValue` decimal strings and never coerce to a number. At most 16 predicates are allowed, using
`RUN_ATTRIBUTE_ALLOWLIST` exported from `next-observer/collector`. Queries have a 16 MiB observation-page budget;
follow `nextOffset` rather than assuming `limit` observations were returned. Pages are stable for finalized runs;
active runs may change. Trace-list responses are never used to assemble an experiment dataset.

The `next-observe/run/v1` directory holds `run.json`, numbered original **decompressed OTLP request bytes**
(`json`/`protobuf`), and an atomically published `finalized.json`. Thus unknown JSON/protobuf fields survive in the
archive even though current decoders only project supported fields. Gzip transport bytes/HTTP credentials are
not archived. Each request is validated and conflict-checked before file publication; file and parent directory
are synced before success. Exact raw request retries are idempotent; JSON/protobuf equivalents may have separate
files but are deduplicated on replay. Trace identity uses traceId/spanId (first observation wins); metric identity
uses typed resource/scope/stream/interval, with conflicting values rejected. Keys are derived from the archived
OTLP fields using these same storage rules. No cumulative differencing or cross-run aggregation is performed.

`finalized` means the accepted archive is frozen and integrity-checked. `coverage: received-requests-only` does
not assert that the producer exported every observation. Record known producer/harness omissions in metadata
`incompleteReasons`. Source availability, clock/calibration records and external artifact `{name, sha256,
sizeBytes, mediaType?}` references stay in metadata; they are declarations, not measurements fabricated by the
receiver. External artifact bodies remain separate; callers can verify a body with `hashArtifact()`.

```js
import { RunCapture, replayRun, hashArtifact } from 'next-observer/collector'
const capture = new RunCapture('./captures')
// Record await hashArtifact('./lighthouse.json', 'application/json') in metadata when creating the run.
await capture.finalize('hook-baseline-01')
await capture.exportRun('hook-baseline-01', './frozen-hook-baseline-01') // new destination directory
const { manifest, storage, metricStorage } = await replayRun('./frozen-hook-baseline-01')
// Fresh isolated stores on every replay; no insertion into another run or live storage.
```

Replay checks schema, sequence, hashes, counts and final inventory, and fails on incompatible versions or
corruption. Without the final marker it reports `incomplete` and ignores unpublished `.pending-*` files.
Concurrent operations are serialized per run; a filesystem lock rejects a second process writer with 503.
After a crash, standalone `replayRun()` can inspect an incomplete run without writing. Check that no writer
is alive before removing a stale `.write-lock` to resume writes. Never edit finalized captures.

Defaults per run: 64 MiB uncompressed requests, 10,000 distinct raw requests, 200,000 decoded observations
(including non-identical retries); 10 MiB per request. `RunCapture(directory, options)` and `replayRun(directory,
options)` enforce these budgets. Raw bodies are read with bounded streams; each request still has the standard
trace/metric decoder limits. Metadata is bounded by 64 KiB/depth 16. For this local experiment MVP, each append/query
replays the run for validation; it is intended for bounded captures, with no throughput or fleet-scale claim.
Capacity/latency measurements and indexed storage remain future work. No dependencies or instrumentation APIs
were added for capture.

## Performance run viewer and external comparisons

The **Performance** page (`/performance`; in the menu only when capture or reports are enabled) lists captured runs, filters variant/collection mode and opens a run's
source/clock/build metadata, paginated spans/events/links and typed metric points. It uses the explicit run archive
APIs, independently of live trace storage. Finalized means frozen received requests; completeness and producer
omissions remain visible. Empty OTLP captures are not shown as zero-duration measurements.

External analysis stays in the experiment harness. To display its validated summary, publish the generic
`observe.performance-report/v1` artifact into a separate report directory, then start:

```sh
next-observer collector --capture-dir ./session/captures --performance-report-dir ./observer-reports
```

`OBSERVE_PERFORMANCE_REPORT_DIR` is the equivalent environment variable; capture must be enabled. The Performance
page requires explicit report selection, with links to its exact run IDs. It shows median-of-run-medians, run median
ranges, measured action counts, warmup exclusions and declared endpoint/method/limitations. External samples can
therefore be shown for disabled runs with no OTLP points. Raw spans/metric populations retain warmup; they are not
presented as the post-warmup statistical sample. Cumulative metric checkpoints remain separate; per-point histogram
estimates are marked approximate and use the source unit. Reports are hidden if a refresh fails verification.

The selected run also has an interaction timeline with explicit trace selection (`trace` URL parameter), parent/child
spans, selectable event markers and raw resource/scope/link details. Coincident events use separate vertical lanes
without shifting their timestamps. Source nanoseconds are subtracted before conversion to relative milliseconds;
legacy spans explicitly retain millisecond precision. Zero-duration spans use point markers. Missing parents, cycles,
out-of-span events and bounded partial views are reported. All captured traces, including warmup, remain navigable.
Profiler work durations stay event attributes. Recorded Unix time alignment across sources remains unverified;
parentage does not establish a causal critical path. This increment does not implement calibrated native tracks,
metric overlays, zoom or virtualization.

Expand a raw metric point to inspect its own source interval, bucket distribution, exact integer counts,
and approximate p50/p75/p90/p95/p99 with containing-bucket bounds. Source units are retained. Empty,
no-recorded-value, aggregate-only and unbounded-tail cases have explicit unavailable states; raw cumulative
checkpoints are never merged. Gauge/Sum values retain int64 strings and nonfinite source tokens.
Exemplars show their own timestamps/values/filtered attributes. Valid trace references link back into the same
run timeline (`trace` / optional `span` URL parameters), selecting the span when available. They may reference
uncaptured traces or spans outside a bounded view; no fallback to live data or another run occurs. Exemplars
are selected observations, not a reconstruction of the metric population. This is per-point evidence browsing;
window aggregation, metric/trace clock alignment and native tracks remain open.

`PerformanceReports(directory, capture)` reads `<id>.json` and hash-addressed `artifacts/<sha256>` files. Its contract
is exported as `PerformanceReport`: report ID/title, endpoint, analysis unit/algorithm, protocol reference, per-run
sample summaries/artifact and manifest hashes, explicit group membership, externally calculated group summaries,
and limitations. It validates schema/finite values/quantile ordering/unique membership, protocol/sample hashes,
finalized manifest hashes, raw OTLP replay integrity, variant/mode and protocol association. It checks artifact
integrity and association, not statistical correctness or authenticity of an untrusted analysis producer. No external
code/HTML is executed. UI types are browser-safe contracts checked against the backend schemas.

The same reader also accepts `ScenarioReport` (`observe.scenario-report/v1`): runner-neutral Playwright/Maestro
checks, passed/failed/incomplete states, source-labeled measurements with explicit unavailable reasons, artifact
references and verified capture associations. `ExperimentReport` is the union; the original `PerformanceReport`
comparison type remains unchanged. Failed/incomplete scenarios may reference draft captures. The UI displays
checks/measurements and links to run telemetry; it does not execute runners or external HTML. See
[scenario contract and commands](../../docs/research/performance-observability/SCENARIO_REPORTS.md).

API (same UI Basic auth as other query routes):

- `GET /api/performance/features`: `{runs, reports}`.
- `GET /api/performance/reports`: report headers plus explicit errors for invalid reports.
- `GET /api/performance/reports/:id`: verified typed report; disabled returns 503.

Limits: 100 report files per directory listing, 500 runs/100 groups per report, 8 MiB per report/artifact read,
64 MiB external artifact bytes per report. Capture replay retains its own bounds. This local MVP revalidates files on
read; no query-throughput claim or persisted statistical database is implied. Existing trace/metric/auth contracts
remain compatible. Run-specific track visualization and rich histogram/exemplar navigation remain subsequent work.

The sibling experiment repo supplies `npm run observer-report -- <session> <output-directory>` to adapt its frozen
comparison to this contract. Use the decoder build pinned by that session when exporting; changing the Observer
backend changes its source fingerprint, so the original harness can intentionally refuse re-analysis with a new
build. The viewer consumes the resulting artifact and verifies the archived OTLP using its versioned archive schema.

## Entry points

| Import | For |
|---|---|
| `next-observer/collector` | `startCollector()`, storage, OTLP/JSON decoding |
| `next-observer/debug` | agent tools as plain functions, `AnomalyDetector`, demo data |
| `next-observer/agents` | ADK agents, chat handler, built-in specialists |

## License

MIT
