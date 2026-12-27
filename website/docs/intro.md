---
slug: /
sidebar_position: 1
title: What next-observe is
---

# What next-observe is

next-observe is OpenTelemetry observability for Next.js 16 apps. It comes with AI agents that look into problems on
their own: a new error, a slow route, a deployment that made things worse. It is open source (MIT) and runs on your own
machine or server.

## Two packages, one letter apart

| Package | What it is | Where it runs |
|---|---|---|
| **next-observe** | The **APM agent**: a library that collects OpenTelemetry traces from the server, the browser and your own code, and sends them. It contains no AI. | Inside your Next.js app, as a dependency |
| **next-observer** | The **observer**: a server that receives the traces, shows them in a web UI and has **AI agents** investigate them | Next to your app. Run it with `npx next-observer`, never as an app dependency |

The two kinds of "agent" are different things. The APM agent collects data in your app. The AI agents run in the
observer and only read what it stored.

## How the data flows

```
Next.js app + next-observe ── server, browser and 'use observe' spans (OTLP) ──► next-observer
                                                                     ├─ web UI: traces, errors, goals, boards
                                                                     ├─ anomaly detector ──┐
                                                                     └─ chat ◄─────────────┴─ AI agents
```

1. **next-observe** instruments the app: requests and rendering on the server, page loads and requests in the
   browser, and the functions you mark with `'use observe'`. Each span carries the file it came from.
2. **next-observer** stores the traces (in memory, SQLite, PostgreSQL or ClickHouse) and shows them.
3. The **anomaly detector** watches incoming traces. When errors or latency jump, the **AI agents** start an
   investigation by themselves. You can also ask them in the chat. They get facts only from tools over your telemetry.
   The evidence cards under each report are built by code from those tool results, not written by the model.

## What you get

- **Overview**: requests, latency and error rates per route, compared with the period before, and a banner when the
  latest deployment made a route slower or more error-prone.
- **Errors as defects**: one entry per "this operation fails with this message", on the server and in the browser,
  with where it started and whether the last deployment brought it.
- **Traces**: a waterfall with the critical path and each operation's own time, down to the file in your code.
- **Semantic sessions and Goals**: what visitors saw and did, conversions and funnels, and the failed requests behind
  the visits that dropped off.
- **AI agents**: investigations on their own or on request. The built-in specialists cover latency, errors, traffic and
  (with recorded visits) conversion, and you can add your own in `observe.agents.ts`.
- **Scheduled checks, alerts and boards**: synthetic checks and Playwright tests, Telegram alerts, and live boards of
  the numbers you care about.

## Who it is for

Teams with a Next.js 16 app (App Router) who want to see what their app does and why it breaks, without sending their
telemetry to a third party. Start with [Getting started](./getting-started.md).
