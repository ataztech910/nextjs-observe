---
title: Performance work
---

# Performance work

`next-observe/performance` times work you pick, by hand: for example, the filter inside a `useMemo`, a reducer or an
effect, from the action that caused it to the moment you declare it done. It is opt-in and explicit. It imports only
the OpenTelemetry API: no Next.js, no DOM instrumentation, no SDK setup, no React patching, nothing automatic.

## What it needs

The probe writes to the OpenTelemetry providers the app already has:

- **Spans** go to the global tracer. With next-observe that is there: `next-observe/client` in the browser,
  `register()` on the server. The spans reach the observer like all others.
- **Metrics** go to the global meter. next-observe sets up no meter provider, so without one of your own the two
  histograms below are not recorded. The observer accepts OTLP metrics at `/v1/metrics`.

You can also pass a `tracer` and a `meter` yourself, without registering anything globally.

Next.js is an optional peer for this entry point: it works outside a Next.js app too.

## Create a probe

```ts
import { createPerformanceProbe } from 'next-observe/performance'

const probe = createPerformanceProbe({
  mode: 'diagnostic',
  source: { file: 'src/search.tsx', site: 'Search.useMemo/v1' },
  // tracer, meter: optional, instead of the global ones
  // now: optional monotonic clock in milliseconds, default performance.now()
})
```

`source` names the place in the code. Keep it static and with few values: a build, run or variant ID belongs on the
SDK resource, not here.

| Mode | What it records |
|---|---|
| `disabled` | nothing: callbacks run directly, without a single timestamp or provider lookup |
| `diagnostic` | the interaction span and its events, a span per measured work, both histograms |
| `production_like` | the interaction span and its events, both histograms, no span per work |

## Measure an interaction

```ts
const action = probe.startInteraction('search.action')

// Wrap the computation inside the callback, not the hook call itself:
const results = useMemo(() => action.measureSync('filterProducts', 'compute', () => filter(products, query)), [products, query])

// From the observed commit, with its real source:
action.event('react.commit', { source: 'react-profiler' })
action.end('committed')
```

- **`startInteraction(name, parentContext?)`** starts the interaction span. Without a parent it is a new root trace,
  so unrelated actions never share one. `action.context` is its context: pass it on explicitly across callbacks and
  `await`s. The probe installs no async context manager.
- **`measureSync(name, phase, work)`** runs `work` and times it. The phase is `compute`, `reducer`, `effect.setup`
  or `effect.cleanup`. Only synchronous execution is timed: a returned promise is not awaited. The return value is
  passed through as it is, and so are promises and cleanup functions. A thrown error is recorded on the work span
  and thrown on unchanged.
- **`event(name, attributes?)`** adds an event to the interaction span.
- **`end(outcome)`** ends it with `committed`, `cancelled` or `error`; `error` marks the span failed. A second `end()`
  does nothing. Work measured after the end still runs, but is not attributed to the interaction.

A measured callback can belong to a render React throws away. Only the callback that sees the real commit should call
`end('committed')`. The probe does not guess which render was committed.

## What it records

The spans carry:

| Attribute | Value |
|---|---|
| `code.filepath`, `observe.perf.site` | the probe's `source` |
| `observe.perf.mode` | the mode |
| `observe.perf.phase` | `interaction`, or the work's phase |
| `code.function` | the work's name |
| `observe.perf.endpoint` | `caller-declared`, on the interaction |
| `observe.perf.outcome` | the outcome passed to `end()` |

The histograms, in seconds:

- `observe.perf.work.duration`: each measured work, with its phase and `outcome` `ok` or `error`;
- `observe.perf.interaction.duration`: from `startInteraction()` to `end()`, with the outcome.

What the numbers are not:

- not paint, INP or what the screen showed: the end is where your code says it is;
- not free: a work's time includes the clock calls, and its span includes the SDK's cost too;
- not to be added to React Profiler render times: those may cover the same work.

The modes switch what is collected. They do not guarantee any measured overhead.

## See it in the observer

Open the interaction's trace in **Traces**. The work spans sit under the interaction, and the span details show the
probe's attributes:

![The trace of a search.action interaction recorded by the probe: the filterProducts compute span selected, with code.filepath src/search.tsx, observe.perf.site Search.useMemo/v1, observe.perf.mode diagnostic and observe.perf.phase compute](/img/docs/performance-trace.png)

For experiments that compare runs, record them as run archives. A run's spans and metrics can be filtered by
`observe.perf.phase` and `observe.perf.mode`, and its metrics read back through the run API: see
[Run archives and performance reports](./runs.md).

## React render timings

For the time components take to render, you need none of this:

- mark components with [`'use observe'`](./use-observe.md): in the browser their renders are summed into a
  `react.renders` span every 5 seconds;
- for React's own component timings in a production build, build with `next build --profile`.
