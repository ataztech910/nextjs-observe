---
title: Scheduled checks
---

# Scheduled checks

Real traffic tells you something broke only once someone hits it. A scheduled check asks the app on a timer: is it up,
is it fast enough, does it still refuse what it must refuse. When a check keeps failing, the
[AI agents](./ai-agents.md) look into it, starting from the trace of the failing request.

## Write the checks

Put `observe.checks.ts` (or `.mts`, `.js`, `.mjs`) in the app root. It is plain data, without imports:

```ts
export default [
  { name: 'home page shows the shop', url: '/', expect: { bodyIncludes: 'Porto Shop' } },
  { name: 'catalog answers fast', url: '/api/products', expect: { status: 200, maxMs: 300 } },
  { name: 'guests cannot see orders', url: '/api/orders', expect: { status: [401, 403] } },
  { name: 'checkout refuses a bad quantity', url: '/api/checkout', method: 'POST', body: { quantity: 99 }, expect: { status: 400 } },
  { name: 'inventory is reachable', url: '/api/inventory', expect: { status: 200 } },
]
```

| Field | Default | |
|---|---|---|
| `name` | — | unique in the file |
| `url` | — | a path (sent to the app) or a full `http(s)` URL |
| `method`, `headers`, `body` | `GET` | a `body` that isn't a string is sent as JSON |
| `everySeconds` | `60` | from 5 to 86400 |
| `timeoutMs` | `10000` | from 100 to 120000; no answer within it is a failure |
| `expect.status` | any 2xx | one status or a list. Redirects aren't followed: a 302 is an answer |
| `expect.maxMs` | — | the whole answer, body included |
| `expect.bodyIncludes` | — | text the body must contain |

The observer reads the file when it starts and again whenever you change it. A misspelled field, or an expectation
that can never hold (a body text on `HEAD`), is an error, with a line saying why.

**Where paths go.** To `OBSERVE_APP_URL`; without it, to the host and port `next dev` was given (`-H`, `-p`, `PORT`),
else `http://localhost:3000`. When the port is busy, `next dev` moves to the next free one: compare the address in the
observer's banner with the one Next prints, and set `OBSERVE_APP_URL` if they differ.

**What a check request carries.** The header `x-observe-check` (the check's name) and a trace id of its own, so each
result links to the trace the app recorded for it. These requests aren't traffic for the anomaly detector: an expected
refusal isn't an error, and a quiet app stays quiet.

**While the app starts** (it hasn't answered yet, first minute), a refused connection isn't a failure: the check is
tried again every 5 s. A body is read only when `maxMs` or `bodyIncludes` asks about it, and then only its first
megabyte; an event stream is never read, so the status of a streaming route can be checked too.

## The Synthetic tests page

**Synthetic tests** in the sidebar lists every check, the worst first: **failing** (2 failures in a row),
**unreliable** (3 of the last 10 runs failed), **failed once**, **passing**, **waiting** (no run yet). A paused test
says **paused**.

![Synthetic tests: inventory is reachable failing 8 times in a row with "expected status 200, got 503", above passing checks, each with a bar per run](/img/docs/checks.png)

Each card shows:

- the state, the name, the request and what it expects, and how often it runs;
- the last answer: the status, the time and how long ago, or why it failed, such as `expected status 200, got 503`;
- on the right, a bar per run, oldest first: its height is the time it took, red is a failed run, and how many failed
  in a row;
- the trace of the last failed request (or the last one, when all passed). *No trace — the failed request reached
  nobody* means nothing answered;
- **Run now** runs the check at once, and **Investigate** asks the AI agents about it.

The trace of a check request says which check sent it:

![The trace of a failed check run: GET /api/inventory with the error, marked "check run · inventory is reachable"](/img/docs/check-trace.png)

## Add a test in the UI

You can add a test without touching the app: select **Import tests** and choose a JSON file with one definition or a
list of them. The same fields as in the file, and a `cron` if you want a schedule instead of an interval:

```json
{
  "name": "Catalog is available",
  "url": "/api/products",
  "expect": { "status": 200 },
  "cron": "*/15 * * * *"
}
```

![Import tests: the form with catalog.json chosen, above the list of tests](/img/docs/check-import.png)

Under each test, the observer's settings for it:

- **Pause** stops its runs until you select **Resume**;
- **Edit schedule** sets a cron schedule in UTC, five fields, such as `*/15 * * * *`. Leave it empty to go back to
  the original interval;
- **Delete** stops its scheduled runs.

These settings are kept with the observer's settings, not in your file, so they apply to the checks from
`observe.checks.ts` too.

## When the AI agents step in

A check that keeps failing becomes an anomaly, like an anomaly in real traffic: it appears in the chat, and the
investigation starts from the trace of the failing request.

- Twice in a row: **critical**, it is down now.
- 3 of the last 10 runs: **warning**, it is unreliable. A check failing every third time never fails twice in a row.
- An app that is down is **one** anomaly that names every check that can't reach it, not one per check.
- One failure isn't an anomaly: the first answer after a restart is often just slow.
- After an anomaly, the same check is quiet for 5 minutes, and so is the same address when nothing accepted the
  connection. `OBSERVE_DETECTOR=off` turns this off too.

The AI agents start at most 5 investigations on their own per 60 minutes (`OBSERVE_AUTO_INVESTIGATIONS`). An anomaly
over that budget still appears in the chat, marked as not investigated.
