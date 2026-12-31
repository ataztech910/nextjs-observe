# Docs: the 'use observe' page of the APM agent group, with a screenshot of a code span

Asked: "так - так как сайт это документация то там нужно подробно все фичи и как их использовать со скриншотами".
Second page of the design's APM agent (next-observe) group.

## Why
A developer wants the time and errors of their own functions in the trace, by file, without writing OpenTelemetry
code. The site mentions `'use observe'` only in a feature card. There is no page on where the directive goes, which
functions it wraps, how spans are named, what they carry, what happens with async code and errors, components in the
browser, server actions, and where it does not apply.

## Files
- `website/scripts/screenshots.mjs` — a `use-observe-span` shot after `trace`: the same slow checkout trace with the `chargePayment` span clicked, so the span details show `code.filepath` `lib/payment.ts` and `code.function`.
- `website/docs/use-observe.md` — new page. File level: every exported top-level function (declarations, arrow functions, `export default`, `export { name }`). Function level: only that function, nested ones too. Not wrapped: generators, functions that are not exported in a file-level file. Span names: a function by its name, a component `render <Name>` on the server, a route handler `<METHOD> <route> handler` (route groups and parallel slots dropped). Attributes: `code.function`, `code.filepath` (relative to the project), `observe.kind`. Child spans of the active span. Async: the span ends when the promise settles; a thrown error or rejection is recorded and the span marked failed, and the error is rethrown unchanged. Components in the browser: no span per render; a `react.renders` span every 5 s with count, total and max time per component, and a console line. `displayName` for components (not in `'use server'` files); other directives such as `'use server'` keep working. How it is applied: the Turbopack rule from `withObserve()`, only for files that contain the directive and are not in `node_modules`, no webpack rule; Babel used as a library, SWC stays. `OBSERVE_DEBUG=1` prints the transformed code. Where to see it: Trace, span details; the AI agents point at the file.
- `website/sidebars.ts` — `use-observe` in the APM agent group, after Install and configure.
- `website/static/img/docs/use-observe-span.png` — new

## Out of scope
- Any change to next-observe or the observer.
- Retaking the other shots (retaken PNGs are restored).
- Class and object methods with the directive (the plugin names them `anonymous`): a suggestion in the PR, not
  documented.

## Done when
- `npm run screenshots -- use-observe-span` writes the PNG and leaves no observer and no temp folder.
- Every statement on the page is checked against `src/transform/plugin.ts`, `src/transform/index.ts`,
  `src/transform/loader.cts`, `src/runtime.ts`, `src/config.ts` and the transform and runtime tests.
- `npm run build` in `website/` passes. The page is checked in the browser: sidebar order, anchors, the image loads.

## Later
- Semantic sessions, Visitors; The proxy and other backends; Performance work.
- A method with `'use observe'` gets the span name `anonymous`.

Max lines: 170
Status: approved
