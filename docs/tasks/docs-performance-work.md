# Docs: the Performance work page of the APM agent group, with a screenshot of a real probe's trace

Asked: "так - так как сайт это документация то там нужно подробно все фичи и как их использовать со скриншотами".
Last page of the design's APM agent (next-observe) group. Screenshot: "Real probe (Recommended)".

## Why
A developer wants to time one expensive piece of work, such as a filter inside `useMemo` or a reducer, from the
action that caused it to the commit, without instrumenting the whole app. The site has no page on
`next-observe/performance`: what it needs (an OpenTelemetry provider), the probe and its modes, the interaction API,
the spans, attributes and metrics it produces, what the numbers do and do not mean, and where to see them.

## Files
- `website/scripts/screenshots.mjs` — a `perf` flag and a `performance-trace` shot. Before the browser starts, the real `createPerformanceProbe` from `packages/next-observe/dist/performance.js` runs in `diagnostic` mode with the OpenTelemetry SDK from next-observe's own dependencies (`sdk-trace-base`, `exporter-trace-otlp-http`, `resources`), as the service `shop-browser`. It records one `search.action` interaction with a `filterProducts` compute work span and a `react.commit` event, and exports it to the screenshot observer, with the ingest key when the run has one. The shot opens that trace with the work span selected.
- `website/docs/performance-work.md` — new page. What it is: an opt-in helper for selected synchronous callback bodies, importing only the OpenTelemetry API, with no auto-instrumentation. What it needs: the app's tracer and meter providers, or injected `tracer` / `meter`; with next-observe the tracer is there (`next-observe/client` in the browser, `register()` on the server), metrics need a MeterProvider next-observe does not set up; the observer accepts `/v1/metrics`. The probe: `createPerformanceProbe({ mode, source: { file, site }, tracer, meter, now })`; the modes table; static, low-cardinality source. An interaction: `startInteraction(name, parentContext)` (a root trace by default), `context` passed explicitly across callbacks and awaits, `measureSync(name, phase, work)` with the four phases (only synchronous time; values, promises and cleanup functions kept; errors recorded and rethrown), `event()`, `end(outcome)` (idempotent, `error` marks the span failed, late work runs unattributed). What it records: spans, their attributes, the two histograms in seconds. What the numbers are not: paint or INP; clock and SDK cost included; not to be added to Profiler render times. Where to see it: Traces (the screenshot), metrics and attributes in run archives (link to Run archives). React render timings: `next build --profile`, and `'use observe'` components (link).
- `website/sidebars.ts` — `performance-work` in the APM agent group, after The proxy and other backends.
- `website/static/img/docs/performance-trace.png` — new

## Out of scope
- Any change to next-observe or the observer.
- React Native and the sibling `performance-observability` experiment.
- Retaking the other shots (retaken PNGs are restored).

## Done when
- `npm run screenshots -- performance-trace` writes the PNG and leaves no observer and no temp folder; the trace in it
  comes from the real probe (the span names and `observe.perf.*` attributes are the probe's).
- Every statement is checked against `next-observe/src/performance.ts`, `test/performance.test.ts`, `package.json`,
  and the observer's `collector/server.ts` and `collector/run-predicates.ts`.
- `npm run build` in `website/` passes. The page is checked in the browser: sidebar order, anchors, the image loads.

## Later
- Deploy pages; Reference (CLI commands, Environment variables); The UI → Recorded traffic.

Max lines: 240
Status: approved
