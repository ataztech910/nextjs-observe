# Minimal SSR catalog

Exploratory fixture for W02, not an accepted performance benchmark. Three server-rendered products and one
client-side sort button. The server and browser use the same component with `renderToString` / `hydrateRoot`.
The component is ordinary React TSX in `Catalog.tsx`; `client.tsx` hydrates it and `render.tsx` renders it on the server.
No added workload, intentional delay, data request on sort, or telemetry SDK.

Use Node 24. Dependencies come from the presentation's existing `../graph/node_modules`:
React / React DOM 19.3.0 and Vite 8.1.5. If absent, run `npm ci` in `../graph` first.
This reuses the presentation installation; the fixture is not yet a standalone dependency package.

```sh
node server.mjs
```

Open http://127.0.0.1:4350/. Startup compiles the client and SSR TSX entries into ignored `dist/`.
The dedicated port fails if occupied; no other server is stopped. HTML contains products, button and original
order before JavaScript. Once hydrated, the button sorts the same products by price without a request.

With JavaScript unavailable the native button has no sorting behaviour. A controlled browser check that holds
the JS request can inspect that interval; it is not evidence of naturally slow hydration, nor a performance result.
Use this fixture to establish behaviour before choosing any diagnosis or fix.

## Repeated layout comparison

The layout case now has [six predeclared interaction pairs](LAYOUT_COMPARISON.md), with
[complete retained JSON](layout-comparison-result.json). The existing fixture was unchanged.
`node compare-layout.mjs` uses the existing Playwright installation in the sibling experiment repo;
it creates a new artifact directory, performs all twelve clicks without retries and updates the result JSON.
The recorded talk result is complete; no new acquisition is needed to display its chart.

## Separate hydration recovery diagnostic

`/recovery?mode=match` and `/recovery?mode=mismatch` compare deterministic server/client text.
`RecoveryCase.tsx` and `recovery-client.tsx` use a separate development client bundle for readable errors.
The original catalog entry remains a production build. See [observations and limits](RECOVERY_INSPECTION.md).
This checks DOM reuse/replacement, not hydration duration or optimization benefit.

Add `&build=production` to either recovery URL for the minified production client.
[Production observations and traces](RECOVERY_PRODUCTION.md) confirm the same DOM-replacement mechanism.
The separate development variant is retained for readable diagnostics. Neither capture is an accepted timing comparison.

## Layout diagnostic

`/layout?mode=interleaved` and `/layout?mode=batched` use a separate production profiling client and source map.
Both expand the same 120 cards; only DOM read/write ordering differs.
See [observations and limits](LAYOUT_INSPECTION.md). The original catalog and recovery entries remain separate.
