---
title: Your app on Vercel
---

# Your app on Vercel

A Next.js app on Vercel sends its telemetry to the observer the same way it does from any host: its server functions
send spans with the ingest key, and its visitors' browsers send theirs through the app's own proxy route.

## Before you start

- An app with the APM agent (next-observe). [Install and configure](./install-and-configure.md) sets it up in one
  command.
- An observer on an HTTPS address: [on Vercel](./observer-on-vercel.md), [with Docker](./observer-with-docker.md) or
  [on a server](./on-a-server.md).
- The observer's ingest key: the `OBSERVE_API_KEY` you set when you deployed it.

## 1. Add the proxy route

```bash
npx next-observer init --proxy
```

In an app that is already set up it adds only the route; in a new one it also writes the rest of the setup. The route
is `app/api/next-observe/[...path]/route.js` (or `.ts`, or under `src/app`):

```ts
export { POST } from 'next-observe/proxy'
```

Commit it with the rest of the setup. The browser's spans go to the app's own `/__observe`; this route forwards them
from the app's server and adds the ingest key there, so the key never reaches the browser. It reads the observer's
address and key when it runs, not when the app is built.

Without the route, `/__observe` is a rewrite fixed at `next build`, and a rewrite cannot add the key: the observer
refuses the browser's spans. [Proxy and other backends](./proxy-and-other-backends.md#the-proxy-route) has the details.

## 2. Set the variables

In the Vercel project, open **Settings → Environment Variables** and add:

| Variable | Value |
|---|---|
| `OBSERVE_ENDPOINT` | the observer's address, for example `https://observer.example.com` |
| `OBSERVE_API_KEY` | the ingest key. Mark it **Sensitive**: Vercel then never shows it again. |
| `OBSERVE_SERVICE_VERSION` | optional: the release, for example `v2`. Default: the commit SHA (`VERCEL_GIT_COMMIT_SHA`). |
| `OBSERVE_SERVICE_NAME` | optional: the service name. Default: `name` from `package.json`. |

Set them for the environments whose traffic you want: Production, and Preview if you like. A deploy from the CLI
without git has no commit SHA: the server's spans then carry Vercel's deployment id as the version, and the browser's
none. Set `OBSERVE_SERVICE_VERSION` to get the same version on both.

## 3. Deploy and check

Deploy, or redeploy so the new variables apply. Open the app and click around, then open the observer's
**Settings → Connect your app**:

![Settings → Connect your app: the variables for the app, the ingest key set, the last request refused for a wrong key, and the shop service receiving](/img/docs/settings-connect.png)

Under **Telemetry from your app** you should see two services, both **Receiving**:

- `<name>`: the server. One trace per request, with the route, its render and your own
  [`'use observe'`](./use-observe.md) spans.
- `<name>-browser`: the visitors' browsers. The page load, its resources and every `fetch`.

A `fetch` from the browser and the route that answers it share one trace, so the trace shows both sides of a click.
The server's spans are sent right after the response, while Vercel keeps the function alive, so they arrive within
seconds.

If a request shows as refused for "no key" or "wrong key", the app runs with an old key or none: fix the variable
and redeploy.

## Releases

With `OBSERVE_SERVICE_VERSION` set per release, every span carries the version it came from. The AI agents use it to
answer "did the last deployment make anything slower?", and the service filter on **Traces** lists each service
with its versions. Change the value, redeploy, and the new release's traffic is told apart from the old one's.

## Vercel's own trace drains

With Vercel's trace drains on, the app keeps sending to Vercel's collector as well, next to the observer.
[Proxy and other backends](./proxy-and-other-backends.md#on-vercel) explains it.
