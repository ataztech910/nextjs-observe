# Docs: The proxy and other backends page of the APM agent group

Asked: "так - так как сайт это документация то там нужно подробно все фичи и как их использовать со скриншотами".
Fifth page of the design's APM agent (next-observe) group.

## Why
A developer runs the app in production and wants browser spans to reach the observer with a key, or wants the traces
in another OpenTelemetry backend (Dynatrace, Grafana Tempo, Honeycomb, …) as well as, or instead of, the observer.
The site mentions the proxy route only as a requirement, and other backends only with a link to the README. There is
no page on what the route does, the `OTEL_EXPORTER_OTLP_*` variables, several destinations with their own headers,
`register({ destinations })`, the protocols, and Vercel's trace drains.

## Files
- `website/docs/proxy-and-other-backends.md` — new page. The browser's path: `/__observe`, a build-time rewrite without the route, the route with it. The proxy route: the one-line file, found by `withObserve()` in `app/` or `src/app/`; it reads the destinations and headers at runtime like `register()`; forwards only `/v1/traces` and semantic checkpoints (404 otherwise), bodies up to 5 MB (413), the first destination's answer goes back to the browser and the others are sent without waiting, 502 when the backend is unreachable; checkpoints go to the observer only. Another backend: `OTEL_EXPORTER_OTLP_ENDPOINT` (`/v1/traces` appended), `_TRACES_ENDPOINT` (as is), `_HEADERS` / `_TRACES_HEADERS` (`key=value,…`, percent-encoded, malformed entries skipped), `_PROTOCOL` / `_TRACES_PROTOCOL` (`http/json` default, `http/protobuf`; `grpc` falls back to JSON with a warning). Both at once: `OBSERVE_*` for the observer and `OTEL_*` for the backend, each span to both, headers kept apart; the same URL from both sides sent once; neither set: the local observer with the OTel headers. Full control: `register({ destinations: [...] })`, env destinations ignored, and the proxy route still reads the env. The observer accepts both protocols. Vercel: with `VERCEL_OTEL_ENDPOINTS` (trace drains) the drain is kept as well. The exporter's own requests are not traced.
- `website/sidebars.ts` — `proxy-and-other-backends` in the APM agent group, after Visitors.

## Out of scope
- Any change to next-observe or the observer.
- A screenshot: everything on the page is the app's configuration, no observer screen shows it.
- Vendor-specific setup guides beyond one example of headers.

## Done when
- Every statement is checked against `next-observe/src/proxy.ts`, `src/exporter-config.ts`, `src/server.ts`,
  `src/config.ts`, `test/proxy.test.ts`, `test/server.test.ts`.
- `npm run build` in `website/` passes. The page is checked in the browser: sidebar order, anchors.

## Later
- Performance work.
- `register({ destinations })` is not seen by the proxy route, which reads only the environment: browser spans can go
  elsewhere than server spans.

Max lines: 160
Status: approved
