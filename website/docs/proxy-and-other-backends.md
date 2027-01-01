---
title: The proxy and other backends
---

# The proxy and other backends

next-observe sends OpenTelemetry traces over OTLP/HTTP. They can go to the observer, to any other OpenTelemetry
backend (Dynatrace, Grafana Tempo, Honeycomb, …), or to both at once. This page covers where the spans go, with
which headers, and the proxy route that carries the browser's spans in production.

## How browser spans travel

The browser never talks to the observer directly. It sends its spans to the app's own origin, `/__observe/v1/traces`,
so there is no CORS and no public observer address in the page. `withObserve()` routes that path on:

- **Without the proxy route**, it is a rewrite straight to `OBSERVE_ENDPOINT`. The destination is fixed at
  `next build`, and a rewrite cannot add headers: no ingest key, no `Authorization`.
- **With the proxy route**, it goes to a route handler in your app. That handler reads the destinations and headers
  when it runs, and adds the keys on the server. They never reach the browser.

## The proxy route

One file, in `app/` or `src/app/`:

```ts
// app/api/next-observe/[...path]/route.ts
export { POST } from 'next-observe/proxy'
```

`npx next-observer init --proxy` writes it. `withObserve()` finds it on its own and sends `/__observe/*` there.

What the route does:

- It reads the same settings as the server's `register()`: `OBSERVE_*` and `OTEL_EXPORTER_OTLP_*`, at request time.
- It forwards only two things: spans (`/v1/traces`) and [semantic checkpoints](./semantic-sessions.md). Anything else
  gets `404`.
- A body over 5 MB gets `413`.
- Spans go to every destination. The browser gets the first destination's answer, its status included (a `401` from
  the backend stays a `401`). The others are sent without waiting, so a slow or failing backend never slows the page.
- If the first destination cannot be reached, the browser gets `502` and the page carries on.
- Checkpoints go to the observer only, never to another backend.

The browser sends OTLP/JSON, and the route forwards the body as it came. A backend that gets browser spans must
accept JSON, whatever protocol the server uses.

## Send to another backend

The server reads the standard OpenTelemetry variables:

| Variable | What it sets |
|---|---|
| `OTEL_EXPORTER_OTLP_ENDPOINT` | the base URL; `/v1/traces` is appended |
| `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` | the full traces URL, used as is; wins over the base |
| `OTEL_EXPORTER_OTLP_HEADERS`, `OTEL_EXPORTER_OTLP_TRACES_HEADERS` | `key=value,key2=value2`, values percent-encoded; the traces-specific ones win |
| `OTEL_EXPORTER_OTLP_PROTOCOL`, `OTEL_EXPORTER_OTLP_TRACES_PROTOCOL` | `http/json` (the default) or `http/protobuf` |

For example:

```bash
OTEL_EXPORTER_OTLP_ENDPOINT=https://otlp.vendor.example
OTEL_EXPORTER_OTLP_HEADERS=Authorization=Bearer%20<token>
OTEL_EXPORTER_OTLP_PROTOCOL=http/protobuf
```

A malformed header entry is skipped, so it never stops the app from starting. `grpc` is not supported: the app logs a
warning and uses `http/json`.

## The observer and a backend together

`OBSERVE_*` describes the observer and `OTEL_EXPORTER_OTLP_*` your backend. With both set, every span goes to both,
each with its own headers and protocol:

```bash
OBSERVE_ENDPOINT=https://observer.example.com
OBSERVE_API_KEY=<the observer's ingest key>
OTEL_EXPORTER_OTLP_ENDPOINT=https://otlp.vendor.example
OTEL_EXPORTER_OTLP_HEADERS=Authorization=Bearer%20<token>
```

The backend's `Authorization` never goes to the observer, and the observer's `x-api-key` never goes to the backend.
Browser spans fan out the same way through the proxy route. Without the route, the build-time rewrite reaches the
observer only.

| Set | Where spans go |
|---|---|
| neither | the local observer, `http://127.0.0.1:4318`, with the `OTEL_EXPORTER_OTLP_*` headers and protocol |
| only `OBSERVE_ENDPOINT` | the observer |
| only `OTEL_EXPORTER_OTLP_*` | the backend |
| both, different URLs | both |
| both, the same URL | once, with both sets of headers |

The observer accepts both `http/json` and `http/protobuf`.

## Full control from code

`register()` takes the destinations as a list. The environment's destinations are then ignored:

```ts
// instrumentation.ts
import { register as observe } from 'next-observe/server'

export function register() {
  observe({
    destinations: [
      { url: 'https://observer.example.com/v1/traces', headers: { 'x-api-key': process.env.OBSERVE_API_KEY! } },
      { url: 'https://otlp.vendor.example/v1/traces', headers: { Authorization: `Bearer ${process.env.VENDOR_TOKEN}` }, protocol: 'http/protobuf' },
    ],
  })
}
```

Each `url` is the full traces URL. This list is for server spans only: the proxy route reads only the environment.
For browser spans to go to the same places, set the same destinations as variables too.

## On Vercel

With Vercel's trace drains on, Vercel sets `VERCEL_OTEL_ENDPOINTS`. `register()` then keeps sending to Vercel's
collector as well, next to your destinations, so the drain keeps working.

## What is not traced

The exporter's own requests to the destinations, and the proxy route's forwarding, are not recorded as spans of your
app. In `next dev`, the check for a newer Next.js on npm is dropped too.
