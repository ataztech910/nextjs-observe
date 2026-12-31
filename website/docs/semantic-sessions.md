---
title: Semantic sessions
---

# Semantic sessions

A trace says what the server did. A semantic session says what the visitor saw and did: the pages, what the
components on them showed, the visitor's actions, and the prompts and answers of an AI feature. The app records a
**checkpoint** whenever something worth knowing changes. The observer keeps the checkpoints of a visit together, as a
**session**. Each checkpoint carries the trace of the requests it made.

Goals and funnels are counted over these sessions, see [Goals and funnels](./goals-and-funnels.md).

## What you need

- **The observer with a semantic database.** `next-observer start` has one in its data folder. With `dev` or
  `collector`, pass `--semantic-db <file>`. An observer that listens beyond the local machine records sessions only
  with an ingest key and the owner's sign-in.
- **The proxy route** in the app: `npx next-observer init --proxy`, or the one-line file from
  [Install and configure](./install-and-configure.md#in-production). Checkpoints go through it to the observer only,
  never to another OpenTelemetry backend, with the visitor's session and the ingest key when one is set.

## Record checkpoints

```ts
import { createSemanticRecorder } from 'next-observe/semantic'

const recorder = createSemanticRecorder({
  app: 'shop',
  appVersion: process.env.OBSERVE_SERVICE_VERSION, // optional: compare versions in Goals
  sessionId,                                       // your own id for this visit
  publish: (body) =>
    fetch('/__observe/api/semantic/sessions', { method: 'POST', headers: { 'content-type': 'application/json' }, body })
      .then((res) => res.json()),
})

await recorder.checkpoint({
  reason: 'action',
  state: { route: '/cart', components: [{ id: 'cart', type: 'cart', data: { items: 3, total: 120 } }] },
  action: { type: 'coupon.applied', componentId: 'cart', payload: { label: 'Applied SPRING10' } },
}, { onlyIfChanged: true })
```

`publish` sends the checkpoint and returns what the observer stored. `sessionId` is yours: 1 to 100 letters, digits,
`.`, `_` or `-`. Use one per visit, for example from a cookie.

A checkpoint has:

| Field | What it holds |
|---|---|
| `reason` | `initial`, `navigation`, `action`, `generation`, `feedback` or `manual` |
| `state.route` | the page, for example `/products/3`; with `params` and `query` if you want them |
| `state.components` | what the page shows, each with `id`, `type` and any of `data`, `state`, `props`, `config`, `visible`, `parentId` |
| `action` | what the visitor did: a `type`, the `componentId` and a `payload`; `payload.label` is the text the timeline shows |
| `interaction` | a prompt and its answer: `id`, `prompt`, `response`, `model`, `provider`, `status` (`completed` or `failed`), `durationMs` |

With `{ onlyIfChanged: true }` a checkpoint whose state equals the last one is not sent. Then `checkpoint()` returns
the last stored one.

More options:

- `serializeState(state)` changes the state before it is recorded, for example to drop or shorten fields;
- `latest` continues a session after a page reload: pass the last stored checkpoint, and the next one follows it.

## What is recorded

Only what the app passes. The recorder adds nothing from the page on its own.

- Keys named like secrets are left out: `password`, `passwd`, `secret`, `token`, `cookie`, `authorization`, `apikey`,
  `privatekey`, `credentials`, in any case and spelling (`api_key`, `X-Auth-Token`). The observer refuses a checkpoint
  that still has one.
- Plain JSON only: objects, arrays, strings, finite numbers, booleans, `null`. Dates become ISO strings. A class
  instance, a cycle, a function or a symbol makes `checkpoint()` throw.
- A checkpoint is at most 64 KiB, 25 levels deep and 20,000 values.

## Order and failures

Checkpoints are sent one after another, in the order of the `checkpoint()` calls. Everything about a checkpoint is
taken when it is called, its trace above all. A request the page makes right after the call belongs to that step, even
while an earlier checkpoint is still being sent.

A write that fails holds the line. The checkpoints queued behind it are refused, and a new `checkpoint()` throws until
`recorder.retry()` sends the failed one again and it succeeds.

## Join checkpoints to traces

A checkpoint takes the trace that is active when it is recorded. On the server, inside a request, that is the
request's trace. In a browser there is usually none, so use `browserTraceContext()`:

```ts
import { browserTraceContext, createSemanticRecorder } from 'next-observe/semantic'

const traceContext = browserTraceContext()   // when the page loads, before the first checkpoint
const recorder = createSemanticRecorder({ app: 'shop', sessionId, publish, traceContext })
```

It gives every checkpoint a trace of its own. Until the next checkpoint, it adds a W3C `traceparent` with that trace to
the page's `fetch` requests, and the server's spans join it. Requests after the last checkpoint still belong to it: a
visitor who stopped on a failing checkout keeps the failed request.

- Only the page's own origin gets the header. Pass `include: (url) => …` to narrow it further. next-observe's own
  `/__observe` requests never get it.
- A request that already has a `traceparent` keeps it.
- It covers `fetch`, not `XMLHttpRequest`.
- With `next-observe/client` in the page, the browser's own span of the request joins the same trace.
- `traceContext.stop()` puts the page's `fetch` back.

## See it in the observer

Open **Semantic**. The sessions are listed newest first, 50 at a time. Narrow them by period and application, or
search by prompt, route or session ID. A session opens as a timeline: pages opened, actions with their labels,
prompts and answers.

![Semantic sessions: a shop visit of five checkpoints, from the home page to checkout, with the payment step opened](/img/docs/semantic.png)

Click an event to see what it recorded. **Open details** shows the checkpoint:

![The Details tab of a checkpoint: the route, version and time, Open trace, Export fixture and the checkpoint's JSON](/img/docs/semantic-details.png)

- **Open trace** opens the trace of the requests this step made.
- **Export fixture** downloads the checkpoint as JSON, for a test or a bug report.
- **Conversation** lists the session's prompts and answers.
- **Create goal on a board** and **Use this event for a goal** start a goal from the session or the event.

## Replay

On your machine the observer can open a checkpoint in the app itself. Start it with
`OBSERVE_SEMANTIC_REPLAY_URL=http://localhost:3000`, the app's local address: only `http://localhost` and
`http://127.0.0.1` are accepted. **Replay latest state**, **Replay from here** and **Replay this event** then open:

```text
http://localhost:3000/replay?app=shop&session=<session>&checkpoint=<checkpoint>
```

That `/replay` page is your app's own: it loads the checkpoint and renders the state it holds.
`loadSemanticCheckpoint(url)` from `next-observe/semantic` fetches one without the cache and checks that it is a
checkpoint.

## Next

- To count returning visitors, send your own visitor ID with each checkpoint: see
  [the next-observe README](https://github.com/ataztech910/nextjs-observe/tree/master/packages/next-observe#semantic-sessions).
- [Goals and funnels](./goals-and-funnels.md): conversions over these sessions.
