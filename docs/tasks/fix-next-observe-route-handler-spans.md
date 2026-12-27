# A 'use observe' route handler gets a span named after its route, not "render POST"

Asked: "делай" (after "'use observe' on GET/POST route handlers shows up as 'render POST'"). Choice: the span is
named `POST /api/pay handler`.

## Why

A developer marks `export async function POST` in `app/api/pay/route.ts` with `'use observe'`, as the
instrument-next-app skill does. The transform takes every capitalized name for a React component. Three things go
wrong:
- the span is named `render POST`, so the trace and the AI agents' answers call a request handler a render;
- operation stats group spans by name, so every route's `POST` merges into one `render POST` operation;
- the build adds a useless `POST.displayName`.

The handler's span should be named `<method> <route> handler`, e.g. `POST /api/pay handler`, with
`code.function: POST`. That gives one operation per route, never equal to Next.js's own server span `POST /api/pay`.

## Files

- `packages/next-observe/src/transform/plugin.ts`: in an App Router route file (`app/**/route.{js,jsx,ts,tsx,mjs,cjs}`,
  optionally under `src/`), an exported `GET`, `HEAD`, `OPTIONS`, `POST`, `PUT`, `PATCH` or `DELETE` gets the new kind
  `handler`. A handler is not a component, so it gets no `displayName`.
- `packages/next-observe/src/runtime.ts`: a `handler` span is named `<method> <route> handler`. The route comes from the
  file path: `src/` and `app/` are dropped, as are route groups `(…)`, `@slot` folders and the `route.*` file name;
  dynamic segments like `[id]` stay. Attributes are `code.function` = the method, `code.filepath`, and
  `observe.kind: handler`.
- `packages/next-observe/test/transform.test.ts`: a route file's `POST` (file- and function-level) is wrapped as a
  `handler` with no `displayName`. A `POST` outside a route file is unchanged.
- `packages/next-observe/test/runtime.test.ts`: span names for `app/api/pay/route.ts`,
  `src/app/(shop)/api/items/[id]/route.ts` and `app/route.ts`.
- `packages/next-observe/README.md`: one line under "Instrument your own code".
- `packages/next-observe/package.json`: version 0.4.7.

## Out of scope

- Components, functions and server actions: they keep their current names and kinds.
- Pages Router API routes (`pages/api`)
- The observer (`next-observer`): it reads span names as they are

## Done when

- The new tests pass. Mutation: drop the route-file check → the transform test fails.
- next-observe `npm test` and `npm run typecheck` pass.
- e2e on the packed tarball in a scratch Next.js 16 app with `'use observe'` inside `POST` of `app/api/pay/route.ts`:
  the trace in the observer shows `POST /api/pay handler` with `code.filepath` `app/api/pay/route.ts`, and no
  `render POST`.

Max lines: 90
Status: approved
