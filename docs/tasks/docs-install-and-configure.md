# Docs: the Install and configure page of the APM agent group

Asked: "так - так как сайт это документация то там нужно подробно все фичи и как их использовать со скриншотами".
First page of the design's APM agent (next-observe) group (Install and configure, 'use observe', Semantic sessions,
Visitors, The proxy and other backends, Performance work).

## Why
A developer connects their Next.js app to the observer, by `init` or by hand, and then points it at an observer on a
server. Getting started shows only the happy path on a laptop. The site has no page on what `init` does in each case
(an existing `instrumentation.ts`, a `src/` app, a CommonJS config, `--proxy`, the package manager it picks), on the
`withObserve()` and `register()` options, on `OBSERVE_ENDPOINT` / `OBSERVE_API_KEY` / `OBSERVE_SERVICE_NAME` /
`OBSERVE_SERVICE_VERSION` and which of them are fixed at `next build`, or on how to check that the spans arrive.

## Files
- `website/docs/install-and-configure.md` — new page. Requirements (Node 22.18+, Next 16, `@opentelemetry/api` peer). `init`: the package manager from the lockfile, each file it creates, updates or leaves, the "manual" lines in its report (an own `register()`, a config with no single export), `src/` apps, `--root`, `--proxy`, the `observe` script. By hand: the three files, and calling `register()` from an existing `instrumentation.ts`. What each part does (`withObserve()`: the `'use observe'` loader rule, the `/__observe` rewrite, the service name and version inlined at build; server: `@vercel/otel`, batches every 1 s in dev and 5 s otherwise; browser: document load, fetch, XHR, errors, `<service>-browser`). Configuration: the four `OBSERVE_*` variables with defaults, `withObserve(config, { serviceName, serviceVersion, endpoint })`, `register({ endpoint, tracesUrl, headers, apiKey, protocol })`. Production: the endpoint is fixed at `next build` for browser spans unless the proxy route is there, and with an ingest key browser spans need the proxy route; where to get the URL and key (Settings → Connect your app, link to On a server). Check it: the existing `settings-connect.png` showing the service receiving, then Traces. Other backends get one line with a link to the README until their own page exists.
- `website/sidebars.ts` — the APM agent (next-observe) group with `install-and-configure`, between Introduction and Observer (the design's order).

## Out of scope
- Any change to next-observe, next-observer or the README.
- A new screenshot: the page reuses `settings-connect.png`; `screenshots.mjs` is not touched.
- The other APM agent pages ('use observe', Semantic sessions, Visitors, The proxy and other backends, Performance
  work) and the Getting started links to them.
- `registerClient()` options: `import 'next-observe/client'` already registers with the defaults, so a second call with
  `{ errors: false }` would register twice (a suggestion in the PR, not documented).

## Done when
- Every statement on the page is checked against the code (`next-observer/src/init.ts`, `cli.ts`;
  `next-observe/src/config.ts`, `exporter-config.ts`, `server.ts`, `client.ts`, `proxy.ts`, `package.json`).
- The `init` report on the page is the real output of the current CLI run in a throwaway Next.js app.
- `npm run build` in `website/` passes. The page is checked in the browser: sidebar group and order, anchors, the
  image loads.

## Later
- 'use observe'; Semantic sessions, Visitors; The proxy and other backends; Performance work.
- `registerClient({ errors: false })` as documented in the README cannot be used after the side-effect import.

Max lines: 200
Status: approved
