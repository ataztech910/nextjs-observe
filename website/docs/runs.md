---
sidebar_position: 3
title: Run archives and performance reports
---

# Run archives and performance reports

For experiments: the observer keeps the exact telemetry of a tagged run apart from live data, and shows it with
external analysis reports on the Performance page.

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
`[{"target":"resource","key":"service.name","value":{"stringValue":"my-app"}}, {"target":"observation","key":"observe.perf.phase","value":{"stringValue":"compute"}}]`.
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
[scenario contract and commands](https://github.com/ataztech910/nextjs-observe/blob/master/docs/research/performance-observability/SCENARIO_REPORTS.md).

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
