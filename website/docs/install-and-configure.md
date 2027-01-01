---
title: Install and configure
---

# Install and configure

**next-observe** is the APM agent: a library inside your Next.js app that records server requests, browser requests,
errors and your own code as OpenTelemetry traces and sends them to the observer. It has no AI in it and no UI.

## Requirements

- **Node.js 22.18** or newer
- **Next.js 16** with the App Router
- `@opentelemetry/api` 1.9 or newer: a peer dependency. npm installs it with next-observe; if your package manager
  does not, add it yourself

## Install with init

In the app folder:

```bash
npx next-observer init
```

A fresh `create-next-app` project gets this report:

```text
next-observer init
  updated   package.json               npm added next-observe
  updated   next.config.ts             exported config wrapped in withObserve()
  created   instrumentation.ts         server traces
  created   instrumentation-client.ts  browser traces
  updated   package.json               script "observe": next dev + the observer
```

What `init` does, step by step:

| Step | What happens |
|---|---|
| Install | next-observe is added with the package manager of the lockfile: `pnpm-lock.yaml`, `yarn.lock`, `bun.lock` or npm when there is none. Skipped when it is already a dependency. |
| `next.config.*` | The exported config is wrapped in `withObserve()`, in TypeScript, ESM or CommonJS. With no config file, one is created. |
| `instrumentation.ts` | Created with `export { register } from 'next-observe/server'`. |
| `instrumentation-client.ts` | Created with `import 'next-observe/client'`, or that import is added at the top of yours. |
| `observe` script | `npx --yes --prefer-offline next-observer@^0.3 dev`: the observer and `next dev` together. The observer is never a dependency of the app. |

The instrumentation files go next to `app/`: into `src/` when the app lives in `src/app`. A JavaScript project gets
`.js` files. For an app in another folder, pass `--root <dir>`.

`init` is safe to run again: what is already connected shows as `unchanged`. It never rewrites code it cannot merge
with certainty. Such a file gets a `manual` line instead:

```text
  manual    next.config.mjs                wrap the exported config: `export default withObserve(config)` (import { withObserve } from 'next-observe/config')
  manual    src/instrumentation.js         call next-observe from your register(): `import { register as observe } from 'next-observe/server'` and `observe()` inside it
```

The first comes from a config without a single `export default` (or `module.exports`). The second comes from an
`instrumentation` file that already has its own `register()`.

`npx next-observer init --proxy` also creates the proxy route `app/api/next-observe/[...path]/route.ts`. Your app
needs it in production when the observer has an ingest key, and for Semantic sessions.

## Install by hand

```bash
npm install next-observe
```

```ts
// next.config.ts
import type { NextConfig } from 'next'
import { withObserve } from 'next-observe/config'

const nextConfig: NextConfig = {}

export default withObserve(nextConfig)
```

`withObserve()` also takes a config function: `withObserve((phase, { defaultConfig }) => …)`.

```ts
// instrumentation.ts
export { register } from 'next-observe/server'
```

If you already have a `register()`, call next-observe's from inside it:

```ts
// instrumentation.ts
import { register as observe } from 'next-observe/server'

export function register() {
  observe()
  // your own setup
}
```

```ts
// instrumentation-client.ts
import 'next-observe/client'
```

Start the app with the observer: `npx next-observer dev`. To pass arguments to `next dev`, put them after `--`, for
example `npx next-observer dev -- -p 3100`.

## What each part does

- **`withObserve()`** adds a Turbopack rule for files with `'use observe'` (Next.js 16's default bundler; it adds no
  webpack rule). It also rewrites `/__observe/*`, where the browser sends its spans, to the observer, and builds the
  service name and version into the server and browser bundles. Your own `env`, `rewrites` and Turbopack rules are kept.
- **The server** (`next-observe/server`) registers OpenTelemetry through `@vercel/otel`. It sends every request with its
  route, duration and status. It sends a batch every second in `next dev` and every 5 seconds otherwise. Its own
  exports and the `/__observe` forwarding are not traced. Each server process gets its own `service.instance.id`, so
  the observer can tell a route's first request in a fresh process, which in `next dev` includes compiling the route.
- **The browser** (`next-observe/client`) records the document load, every `fetch` and `XMLHttpRequest` (so axios
  too) and browser errors. Its spans go to the app's own origin, so there is no CORS and no public observer address.
  They come in as the service `<name>-browser`, and what is batched is sent when the page is hidden or left.

## Configuration

| Variable | Default | What it sets |
|---|---|---|
| `OBSERVE_ENDPOINT` | `http://127.0.0.1:4318` | the observer's URL; traces go to `<endpoint>/v1/traces` |
| `OBSERVE_API_KEY` | none | sent as `x-api-key`; needed when the observer has an ingest key |
| `OBSERVE_SERVICE_NAME` | `name` in package.json, else `next-app` | the OpenTelemetry `service.name` |
| `OBSERVE_SERVICE_VERSION` | `VERCEL_GIT_COMMIT_SHA` | `service.version`, so the AI agents can compare deployments |

The service name and version are built in at `next build`. Set them in the build environment, not only at runtime.

The same settings from code take precedence over the variables:

```ts
// next.config.ts
export default withObserve(nextConfig, { serviceName: 'shop', serviceVersion: '1.4.0', endpoint: 'https://observer.example.com' })
```

Here `endpoint` is only where the `/__observe` rewrite points. The server's destination is set in `register()`:

```ts
// instrumentation.ts
import { register as observe } from 'next-observe/server'

export function register() {
  observe({
    endpoint: 'https://observer.example.com', // or tracesUrl: the full URL, used as is
    apiKey: process.env.OBSERVE_API_KEY,
    headers: { 'x-team': 'shop' },            // more headers for the observer
    protocol: 'http/json',                    // or 'http/protobuf'
  })
}
```

To send traces to another OpenTelemetry backend as well, or instead, use the standard `OTEL_EXPORTER_OTLP_*`
variables. See
[Sending to another OpenTelemetry backend](https://github.com/ataztech910/nextjs-observe/tree/master/packages/next-observe#sending-to-another-opentelemetry-backend).

## In production

Set the observer's URL and its ingest key on the app. The observer's **Settings → Connect your app** shows both
variables with its own address; how to run the observer on a server is in [On a server](./on-a-server.md).

```bash
OBSERVE_ENDPOINT=https://observer.example.com
OBSERVE_API_KEY=<the observer's ingest key>
```

Two things decide whether browser spans arrive:

- **Without the proxy route**, `/__observe` is a rewrite whose destination is fixed at `next build`. Set
  `OBSERVE_ENDPOINT` when the app is built, too. A rewrite cannot add a header, so with an ingest key the observer
  refuses the browser's spans.
- **With the proxy route** (`init --proxy`, or the one-line file below), the app's server forwards browser spans. It
  reads the URL and the key when it runs, and the key never reaches the browser.

```ts
// app/api/next-observe/[...path]/route.ts   (or src/app/…)
export { POST } from 'next-observe/proxy'
```

`withObserve()` finds the file on its own and routes `/__observe/*` there.

### Create an ingest key

The key can be the observer's own `OBSERVE_API_KEY`, or one you create in the observer:

1. Open **Settings → Connect your app**, enter a label under **Ingest key** (for example, the app and where it runs),
   and click **Create key**.
2. Copy the key. Observer shows it once and keeps only a hash, so it cannot show it again. Until you leave the page,
   the variables under **Address** already carry it.
3. Set it as `OBSERVE_API_KEY` on the app and redeploy the app.

Once any key exists, the observer refuses telemetry without a valid one. The observer's `OBSERVE_API_KEY`, when set,
keeps working next to the keys you create. **Revoke** takes a key away: apps that send it are refused from then on. If
no key is left and `OBSERVE_API_KEY` is not set, the observer accepts telemetry without a key again. An observer with
several instances (Vercel) picks up a new or revoked key within 30 seconds.

## Check it

Open a few pages of the app, then **Settings → Connect your app** in the observer. Under **Telemetry from your app**
every service that has sent spans is listed, with **Receiving** while spans keep coming. A refused request for a missing
or wrong key shows under **Ingest key**.

![Settings → Connect your app: the variables for the app, the ingest key set, the last request refused for a wrong key, and the shop service receiving](/img/docs/settings-connect.png)

Then open **Traces**. A `fetch` from the browser to your own server opens a trace that holds the server's spans too.
