---
sidebar_position: 2
title: Getting started
---

# Getting started

In a few minutes you have your app's first trace in the observer, on your own machine.

## Requirements

- **Node.js 22.18** or newer (`node -v`)
- **Next.js 16** with the **App Router** (an `app/` or `src/app/` folder)
- npm, pnpm, yarn or bun: the commands below use npm

## 1. Connect the app

In the app folder:

```bash
npx next-observer init
```

`init` installs **next-observe** with your package manager and makes these changes:

| File | Change |
|---|---|
| `next.config.*` | the exported config is wrapped in `withObserve()` |
| `instrumentation.ts` | created: server traces |
| `instrumentation-client.ts` | created, or the import added: browser traces |
| `package.json` | an `observe` script: `next dev` together with the observer |

It is safe to run again. It never overwrites code it cannot merge: such a file gets a line in its report saying what to
change by hand.

To record visits for Semantic sessions and Goals, run `npx next-observer init --proxy` instead. It also adds the proxy
route `app/api/next-observe/[...path]/route.ts`, which the browser's checkpoints go through.

## 2. Start the app with the observer

```bash
npm run observe
```

This starts the observer at **http://127.0.0.1:4318** and then `next dev` for your app (http://localhost:3000 unless
you pass another port). The observer is fetched with `npx`: it is never a dependency of your app.

On the first start the terminal prints a one-time **owner setup** link, and on your machine it opens in the browser.
Create the owner there: an email and a password of at least 12 characters with an uppercase letter and a number. The
UI, the API and the chat need this sign-in.

## 3. See the first trace

Open a few pages of your app, then open http://127.0.0.1:4318:

- **Traces**: your requests, each with a waterfall down to the spans of your own code;
- **Errors**: anything that failed, on the server or in the browser;
- **Overview**: requests, latency and errors per route.

Ask the AI agents in the chat, for example "What is slow?". Without a model configured they run with a mock model
that shows how an investigation works. To use a real model (Gemini, Claude through Kitana and others), see
[Models for the AI agents](https://github.com/ataztech910/nextjs-observe/tree/master/packages/next-observer#models-for-the-ai-agents).

## Keep the data across restarts

By default traces live in memory and are gone when the observer stops. Add storage to the `observe` script:

```json
"observe": "npx --yes --prefer-offline next-observer@^0.3 dev --trace-db .observe/traces.db --semantic-db .observe/semantic.db"
```

Put `.observe/` in `.gitignore`. The observer creates the folder on start. `--semantic-db` turns on Semantic sessions
and Goals.

## Setting it up by hand

If you prefer to make the changes yourself:

```bash
npm install next-observe
```

```ts
// next.config.ts
import { withObserve } from 'next-observe/config'
export default withObserve({ /* your config */ })
```

```ts
// instrumentation.ts
export { register } from 'next-observe/server'
```

```ts
// instrumentation-client.ts
import 'next-observe/client'
```

Then start the observer and the app together:

```bash
npx next-observer dev
```

## Let an assistant do it

next-observer ships an assistant skill, **instrument-next-app**, for Claude Code or Codex. It runs `init`, marks the
server code that matters with `'use observe'`, records visits and your key actions for Goals, and proposes goals. It
asks before each change. See
[Assistant skills](https://github.com/ataztech910/nextjs-observe/tree/master/packages/next-observer#assistant-skills)
for how to install it.

## Next steps

- [Instrument your own code](https://github.com/ataztech910/nextjs-observe/tree/master/packages/next-observe#instrument-your-own-code)
  with `'use observe'`
- [Semantic sessions](https://github.com/ataztech910/nextjs-observe/tree/master/packages/next-observe#semantic-sessions):
  record what visitors saw and did
- [Goals and funnels](https://github.com/ataztech910/nextjs-observe/tree/master/packages/next-observer#what-you-get)
- [Run the observer on a server](https://github.com/ataztech910/nextjs-observe/tree/master/packages/next-observer#on-a-server)
