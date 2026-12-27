---
name: instrument-next-app
description: Add Observer (next-observe + next-observer) to a Next.js app - install and init, mark the server code worth a span with 'use observe', record visits and the actions that matter for Goals, and check that traces, sessions and goals arrive. Use when someone wants to add Observer, next-observe, tracing, monitoring, Semantic sessions or goal/funnel tracking to their Next.js site.
---

# Add Observer to a Next.js app

You connect the owner's Next.js app to Observer and leave it recording what matters: the server code behind the
important pages, and the visits and actions that make up their goals. Work in the steps below, in order. Before each
edit that is not `init`'s own, say which files you will change and why, and wait for a yes. Change only the lines a
step needs, in the style of the file.

Two packages, one letter apart: **next-observe** goes into the app (OpenTelemetry only); **next-observer** is the
observer, started next to the app with `npx`, never a dependency of it.

## 1. Check the app

Read `package.json` and the folder layout.

- Next.js 16 (`next` 16.x) and the App Router (`app/` or `src/app/`). Node.js 22.18 or newer (`node -v`).
- The package manager: the lockfile says it (`package-lock.json`, `pnpm-lock.yaml`, `yarn.lock`, `bun.lock`).

Anything else (Next.js 15 or older, only `pages/`, not Next.js at all): stop, say what you found, and ask. This skill
does not cover it.

## 2. Install and init

In the app folder run `npx next-observer init --proxy`. It installs next-observe, wraps `next.config` in
`withObserve()`, adds `instrumentation.ts`, `instrumentation-client.ts`, the proxy route
`app/api/next-observe/[...path]/route.ts` and an `observe` script. It is safe to run again.

Read its report line by line. A line marked `manual` is code init could not merge: do exactly what the line says, by
hand, and never replace the owner's file with a new one.

## 3. Spans for the server code that matters

Find the server code a slow or failing page would be blamed on: route handlers (`app/**/route.ts`), server actions
(`'use server'`), and modules that call a database, a payment provider or another external API. Show the owner the list
(file, what it does, file or function level) and ask which to mark.

```ts
'use observe'                          // first line of the file: every exported function gets a span

export async function chargePayment(amount: number) { … }
```

```ts
export async function loadCart(id: string) {
  'use observe'                        // only this function
}
```

`'use observe'` goes next to `'use server'` without changing it. Do not mark generator functions (they are skipped) or
every file "to be safe": a span per helper buries the slow one.

## 4. Record visits (Semantic sessions)

Goals and funnels count visits the app records. Add one client component, for example `components/observe-visits.tsx`,
and render it around `{children}` in the root `app/layout.tsx`:

```tsx
'use client'
import { createContext, useContext, useEffect, useRef, type ReactNode } from 'react'
import { usePathname } from 'next/navigation'
import { browserTraceContext, checkpointId, createSemanticRecorder } from 'next-observe/semantic'

type Recorder = ReturnType<typeof createSemanticRecorder>
type Track = (type: string, payload?: Record<string, string | number | boolean>) => void
const TrackContext = createContext<Track>(() => {})
/** Records an action, e.g. `track('purchase', { product: id })`. */
export const useTrack = () => useContext(TrackContext)

let recorder: Recorder | undefined
function getRecorder(): Recorder {
  if (recorder) return recorder
  let sessionId = sessionStorage.getItem('observe-visit')
  // checkpointId, not crypto.randomUUID: that one is missing on a page served over plain http.
  if (!sessionId) sessionStorage.setItem('observe-visit', (sessionId = checkpointId()))
  recorder = createSemanticRecorder({
    app: '<the app name>',
    sessionId,
    // Started before the first checkpoint: the page's requests to its own server join the visit's traces.
    traceContext: browserTraceContext({ include: (url) => url.origin === location.origin }),
    publish: (body) => fetch('/__observe/api/semantic/sessions', { method: 'POST', body,
      headers: { 'content-type': 'application/json' } }).then((res) => res.json()),
  })
  return recorder
}

// A failed write holds the ones after it until retry() sends it again: without the retry, one network error would
// stop the visit's recording. Sending the same checkpoint twice is harmless; one refused meanwhile is lost.
function record(input: Parameters<Recorder['checkpoint']>[0]) {
  try {
    const recorder = getRecorder()
    recorder.checkpoint(input).catch((error) => {
      console.warn('observe', error)
      return recorder.retry()
    }).catch(() => {})
  } catch (error) {
    console.warn('observe', error)                // never break the page for the recording
  }
}

export function ObserveVisits({ children }: { children: ReactNode }) {
  const pathname = usePathname()
  const first = useRef(true)
  useEffect(() => {
    record({ reason: first.current ? 'initial' : 'navigation', state: { route: pathname, components: [] } })
    first.current = false
  }, [pathname])
  const track: Track = (type, payload) =>
    record({ reason: 'action', state: { route: location.pathname, components: [] }, action: { type, payload } })
  return <TrackContext.Provider value={track}>{children}</TrackContext.Provider>
}
```

- `app` is the name the owner will see in Goals: use the `name` from `package.json` unless they want another.
- One recorder per page load: checkpoints are sent one after another, in call order. Keep the `retry()` and the
  `try`: recording must never break a page or a click handler.
- **Returning visitors.** To count them, the app sends its own visitor id in an `x-observe-visitor` header in
  `publish`; the proxy passes on only its SHA-256. Ask the owner first: next-observe sets no cookie, and where the id
  comes from (a login id, an id in `localStorage`) and the visitor's consent are theirs. Without a yes, leave it out.

## 5. Track the actions that matter

Ask the owner which actions count for the business: add to cart, sign up, start checkout, pay, send a form… For each
one, find the handler and call `track` there:

```tsx
const track = useTrack()
async function buy() {
  track('add-to-cart', { product: id })          // before the request, not awaited: the request joins this step
  const res = await fetch('/api/pay', { method: 'POST', body: JSON.stringify({ id }) })
  if (res.ok) track('purchase', { product: id })
}
```

- Action names in kebab-case, stable: goals match on them.
- Payloads are labels and ids only (product id, plan name, step). **Never** put personal data or secrets in a payload
  or in `state`: no names, emails, addresses, card data, tokens. Fields named like secrets are dropped anyway, and a
  checkpoint is at most 64 KiB.

## 6. Start with storage

Visits are recorded only when the observer has a semantic database. In `package.json`, add to the end of the
`observe` script that init wrote (keep its `npx … next-observer@… dev` as it is):

```
--trace-db .observe/traces.db --semantic-db .observe/semantic.db
```

Add `.observe/` to `.gitignore`. Next.js options go after `--`, e.g. `… dev --semantic-db .observe/semantic.db -- -p 3001`.

## 7. Propose goals

Goals are made by the owner in Observer, on the **Goals** page (or by asking the board chat). Propose them with exact
conditions, from the routes and the action names you added:

- a page goal: route `equals` / `contains` / `starts` with / `regex`, e.g. route equals `/thanks`;
- an event goal: action type `equals` `purchase`;
- a funnel: 2–5 steps in order in one visit, e.g. route starts with `/product` → event `add-to-cart` → event `purchase`.

Name each goal the way the owner talks about it ("Purchase", "Product to purchase").

## 8. Check that data arrives

Ask the owner to run `npm run observe` (or their package manager's run command). The first start prints a one-time
link to create the Observer owner: they open it and sign in. Then they click through the site: a product, the action,
a failure if the site has one. In Observer (http://127.0.0.1:4318 unless the port was changed):

- **Traces**: requests of those pages, and the spans of the files from step 3 with their file path;
- **Errors**: server errors with the message, if any happened;
- **Semantic**: the visit with its pages and the actions from step 5;
- **Goals**: after the owner created the goals from step 7, visits and conversion; a funnel shows where visits drop.

Something is missing? Read the terminal of `npm run observe` first; the observer says there why it refused a write.
Report what you changed (files, one line each) and the goals you proposed.
