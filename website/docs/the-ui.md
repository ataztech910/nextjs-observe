---
title: The UI
---

# The UI

The observer's web UI opens at `http://127.0.0.1:4318` (or your server's address). Five pages answer the everyday
questions: is the app healthy, what is broken, and where did the time go in one request. Each page links to the next
one down, from the whole app to a single span.

The screenshots show the demo data: a shop whose deployment v2 made checkout slow, an inventory service that times
out, and an error that is new in v2. Start the same data on your machine with:

```bash
npx next-observer collector --demo
```

## Overview

**Is the app healthy, and did the last deployment make it worse?**

![Overview: requests by status class, duration, the error rate, the slowest and busiest routes and a regression banner](/img/docs/overview.png)

- **Period**: pick 5m to 1y, or **Dates** for a range. Every number is compared with the period before.
- **Service**: one service or app, or all of them.
- **Requests**: counts per time bucket, split into 2/3xx, 4xx and 5xx.
- **Duration**: average and p95 over time.
- **Errors**: the share of requests that failed with 5xx. **view all** opens Errors.
- **Slowest** (by p95) and **Busiest** (by calls): each route opens its [operation page](#an-operation).

When the latest deployment made a route slower or more error-prone, a banner says so with the measured numbers:
"Since v2 went out, p95 of POST /api/checkout moved from 320ms to 2.51s". Use **Investigate** to hand that question
to the AI agents, or **Dismiss** to hide the banner.

With [Semantic sessions](./semantic-sessions.md) on, **Recorded traffic** comes first: **Recorded sessions** and
**Unique browsers** for the period, each against the period before, and how many sessions came without a browser ID.
**Activity over time** switches between **Sessions** and **Unique browsers**. It counts the chosen service's app, or
all recorded apps. How browsers are counted is in [Visitors](./visitors.md#how-the-observer-counts).

![Overview, last 7 days: Recorded traffic with 360 recorded sessions, 172 unique browsers, and unique browsers per period over the week](/img/docs/recorded-traffic.png)

## Errors

**What is broken, and since when?**

![Errors: two defects, the first marked NEW IN V2](/img/docs/errors.png)

The page lists defects, not failed requests: one entry per operation that fails with one message. 18 timeouts of the
inventory service are one entry with 18 occurrences. For each defect you see:

- **Labels**: whether it is new in a version (`NEW IN V2`) or seen across versions (`SEEN IN V1, V2`), and where it
  happened: `SERVER` or `BROWSER`.
- **The message** and the operation where the error started. When it breaks a request further up, that one is named
  after **fails**. Both open their operation pages.
- **Occurrences** over the chosen window (5m to 24h), first and last seen.
- **traces**: a few requests that hit it, to open one directly.

With the browser part of next-observe in the page, browser errors are defects too: an uncaught exception, a promise
nobody awaited, a `console.error` (React's error boundaries report there), a resource that failed to load, a JSON
request answered with HTML, a hydration mismatch.

Two buttons on each defect:

- **Investigate** asks the AI agents why it fails.
- **Copy prompt** copies a prompt for Claude Code, Cursor or another coding assistant: the measured facts and the
  task, ready to paste.

## Traces

**Which requests happened, and which were slow or failed?**

![Traces: the newest requests with their services, duration, span count and errors](/img/docs/traces.png)

Every request the app made, server and browser, newest first and live. Narrow the list with the filters:

- **Service**: the service, with the versions it reported.
- **Traffic**: real traffic, or the synthetic runs of the observer's own checks, each marked `check · <name>`.
- **Operation contains…**: part of a route or function name, for example `checkout`.
- **Min ms**: only requests at least this slow.
- **Errors only**: only traces with a failed span.

Open a row to see the trace.

## A trace

**Where did the time go in this one request, and what failed?**

![A trace of POST /api/checkout: the comparison with other calls, the critical path, a failed span and where the time went](/img/docs/trace.png)

- **Compared to other calls** places this call (the dot) among the calls of the same operation in the hour around it,
  with the median and p95 as ticks, and says it in words: a typical call, faster than half of the calls, slower than
  95% of the calls, or a cold start. The link at the top right opens those calls on the operation page.
- **The waterfall** shows every span on one time axis. A span in red failed. Select a span to see its service and
  version, kind, duration, own time, status and attributes on the right. **all calls of this operation** opens its
  operation page.
- **Critical path** highlights the spans that decided the duration. Here `chargePayment` held the request for 2.38 s
  of its 2.43 s.
- **Where the time went** lists each operation's own time, without the calls it made, and its share of the whole.

Use **Investigate** to ask the AI agents why this request failed or where its time went. **Copy prompt** gives the
same facts to a coding assistant.

## An operation

**How does one route or function behave across all its calls?**

![The operation POST /api/checkout: details per version, latency distribution, calls and duration over time](/img/docs/operation.png)

- **Details**: calls, average, median, p95, errors and the last call. The table under them splits the numbers by
  deployed version. Here v2 has a p95 of 2.51 s against 320 ms in v1.
- **Latency distribution**: a histogram of durations with the median and p95. When the calls split into two groups,
  it says so: "two speeds, 220ms (39%) and 1.62s (61%)".
- **Calls** and **Duration** over the chosen window, 5m to 24h.
- **Traces with this operation**, below the charts, open single calls.
