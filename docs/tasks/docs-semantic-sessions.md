# Docs: the Semantic sessions page of the APM agent group, with screenshots

Asked: "так - так как сайт это документация то там нужно подробно все фичи и как их использовать со скриншотами".
Third page of the design's APM agent (next-observe) group.

## Why
A developer wants to see a visit the way the visitor saw it: the pages, what the components showed, what the visitor
did, the prompts and answers of an AI feature, and which requests each step made. The site has no page on recording
checkpoints with `next-observe/semantic`, what a checkpoint holds and what is left out, the order and retry rules,
joining checkpoints to traces in a browser, what the observer needs (`--semantic-db`, the proxy route), and where the
sessions appear.

## Files
- `website/scripts/screenshots.mjs` — two shots on the main observer's demo visits: `semantic` (Semantic sessions with a session selected and its timeline, one event opened) and `semantic-details` (the Details tab of a checkpoint, with its recorded state and **Open trace**).
- `website/docs/semantic-sessions.md` — new page. What a session and a checkpoint are. Setup: `--semantic-db` (or the data folder of `start`), the proxy route (`init --proxy`), which sends checkpoints to the observer only with the session and the key. Recording: `createSemanticRecorder({ app, appVersion, sessionId, publish, serializeState, traceContext })` and `checkpoint({ reason, state, action, interaction }, { onlyIfChanged })`; the six reasons; the state (route, params, query, components with id, type, data, state); an AI interaction (prompt, response, model, status, duration). What is recorded: only what the app passes; keys named like secrets left out; plain JSON only, limits (64 KiB, depth 25); Dates as ISO strings. Order: one after another in call order, the trace id taken at the call, a failed write holds the next ones until `retry()`. Joining traces: the active trace, or `browserTraceContext()` with `include`, own origin only, an existing `traceparent` kept, `fetch` only, start it on page load. In the observer: the Semantic page (period, application, search), the timeline, the Details tab with **Open trace** and **Export fixture**, Replay links with `OBSERVE_SEMANTIC_REPLAY_URL` (localhost only) opening the app's own `/replay` page, `loadSemanticCheckpoint()`. Visitors, Goals and Product feedback get one line each with a link or a pointer.
- `website/sidebars.ts` — `semantic-sessions` in the APM agent group, after 'use observe'.
- `website/static/img/docs/semantic.png` — new
- `website/static/img/docs/semantic-details.png` — new

## Out of scope
- Any change to next-observe or the observer.
- The Visitors page (`x-observe-visitor`), Goals beyond a link, Product feedback and tasks.
- The Traffic filter's automated-browser marking and the check-run header: the proxy route forwards neither
  `x-observe-automated` nor `x-observe-check`, so the page does not describe them (a suggestion in the PR).
- Retaking the other shots (retaken PNGs are restored).

## Done when
- `npm run screenshots -- semantic semantic-details` writes both PNGs and leaves no observer and no temp folder.
- Every statement is checked against `next-observe/src/semantic.ts`, `src/proxy.ts`, `test/semantic.test.ts`, and the
  observer's `collector/server.ts`, `collector/semantic*.ts`, `semantic-replay-origin.ts`, `ui/src/pages/semantic-*.tsx`.
- `npm run build` in `website/` passes. The page is checked in the browser: sidebar order, anchors, both images load.

## Later
- Visitors; The proxy and other backends; Performance work.
- The proxy route drops `x-observe-automated` and `x-observe-check`: through it, automated browsers are not marked and
  check runs' checkpoints are kept.

Max lines: 240
Status: approved
