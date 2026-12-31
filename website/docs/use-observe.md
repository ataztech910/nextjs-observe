---
title: "'use observe'"
---

# 'use observe'

Mark a file or a function with `'use observe'`. Each call then gets its own span with the function's name, its file,
its duration and its error. You write no OpenTelemetry code. When the AI agents explain a slow request, they can name
the file where the time went.

It needs `withObserve()` in `next.config.*` (see [Install and configure](./install-and-configure.md)).

## A whole file

At the top of a file, the directive wraps every function the file exports at its top level:

```ts
// lib/payment.ts
'use observe'

export async function chargePayment(amount: number) { … }   // wrapped
export const refund = async (id: string) => { … }           // wrapped
export default function settle() { … }                      // wrapped

function round(value: number) { … }                         // not exported: not wrapped
```

Exports by name count too: `export { round }` or `export default round` wrap `round`.

## One function

Inside a function body, the directive wraps only that function, wherever it is:

```ts
export async function loadData() {
  'use observe'
  …
}
```

A nested function with its own directive is wrapped too. Give it a name (`const loadPrices = async () => { 'use observe' … }`),
otherwise its span is called `anonymous`.

Generator functions are never wrapped.

## What a span looks like

| What is wrapped | Span name | Example |
|---|---|---|
| a function | its name | `chargePayment` |
| a component (a name starting with a capital letter), on the server | `render <Name>` | `render ProductList` |
| `GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `HEAD` or `OPTIONS` in `app/**/route.ts` | `<METHOD> <route> handler` | `POST /api/pay handler` |

A route handler's route leaves out route groups and parallel slots: `app/(shop)/api/items/[id]/route.ts` gives
`/api/items/[id]`. An exported `POST` outside a route file is an ordinary function.

Every span carries:

| Attribute | Value |
|---|---|
| `code.function` | the function's name |
| `code.filepath` | the file, relative to the project folder: `lib/payment.ts` |
| `observe.kind` | `function`, `component` or `handler` |

The span is a child of whatever span is active when the function is called, so a function called during a request
sits under that request in the trace. Functions it calls that are wrapped too sit under it.

## Async code and errors

- An `async` function, or one that returns a promise, gets a span that ends when the promise settles, not when the
  function returns.
- A thrown error or a rejected promise is recorded on the span as an exception, and the span is marked failed. The
  error is then thrown on unchanged: your code sees exactly what it saw before.
- The return value is passed through as it is.

## Components in the browser

In the browser, a component render gets no span of its own, because one span per render would flood the observer.
Renders are summed instead. Every 5 seconds the browser sends one `react.renders` span with three attributes per
component: `react.render.<Name>.count`, `.total_ms` and `.max_ms`. The same numbers are logged to the browser
console as `[observe] client renders`.

Components also get a `displayName`, which survives minification and names them in the React profiler. In files with
`'use server'` nothing is added.

## With other directives

`'use client'` and `'use server'` keep working and stay first in the file, so a server actions file can be observed:

```ts
// app/actions.ts
'use server'
'use observe'

export async function placeOrder(form: FormData) { … }   // a span per call of the action
```

An inline `'use server'` inside a function body stays in place as well.

## How it is applied

`withObserve()` adds a Turbopack rule, Turbopack being the default bundler of Next.js 16. The rule runs only on files
that contain the text `'use observe'` or `"use observe"` and are not in `node_modules`. It adds no webpack rule, so
with `next dev --webpack` the directive does nothing. The rule uses Babel only as a library for those files: there is
no Babel config, and Next.js keeps compiling with SWC. The rule passes source maps on.

To see what a file turns into, start the app with `OBSERVE_DEBUG=1`. The transformed code of every observed file is
printed to the terminal.

## Where to see it

Open a trace in **Traces** and click the span. Its details show the file and the function:

![A trace of POST /api/checkout with the chargePayment span selected: code.filepath lib/payment.ts and code.function chargePayment](/img/docs/use-observe-span.png)

**Where the time went** below the waterfall sums each operation's own time, so a wrapped function that takes most of
a request stands out at the top. **All calls of this operation** opens the function's history across requests.
