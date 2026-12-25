# A local app can record semantic visits again after the owner signs in

Asked: "двай все правим" (fix every finding of the new-site scenario check; this is finding 1, first half)

## Why
A developer connects a fresh Next.js app with `npx next-observer init` and runs `next-observer dev --semantic-db …`.
`dev` now always turns on the owner login. Once the owner exists, every `/api/*` request without a signed-in session is
refused, so the app's server forwarding the visitor's checkpoints to `POST /api/semantic/sessions` gets 401 and Semantic,
Goals and funnels stay empty. Before the owner login, a local observer took these writes through the loopback host
without a key, just as it takes OTLP traces. Found in the scenario check on a fresh `create-next-app` with 0.3.81.

## Files
- `packages/next-observer/src/collector/server.ts` — without an ingest key, the owner gate lets through the app's
  semantic writes (`POST /api/semantic/sessions`, `POST /api/semantic/feedback[/…]`) addressed to the loopback host,
  without a signed-in session; reads, the UI and everything else still need the owner. With an ingest key nothing
  changes (the app's server sends `x-api-key` + `x-observe-session`, as now).
- `packages/next-observer/test/semantic-remote.test.ts` — new test: with owner auth and no key, a checkpoint POST through
  the loopback host is stored (201) without a session; the same POST to another host, a POST with a foreign `Origin`, and
  a GET of the session index without a session are still refused; with a key, a keyless POST is still refused
- `packages/next-observer/README.md` — one sentence under Semantic sessions: locally, without an ingest key, the app's
  server writes checkpoints through the loopback host with no login; with a key it sends `x-api-key` and
  `x-observe-session`
- `packages/next-observer/package.json` — version 0.3.82

## Out of scope
- `next-observe`: forwarding checkpoints through its proxy route (finding 1, second half — the next task), the recorder,
  browser ids, the `recordAction` wording, AI agents and goals (findings 2–5, later tasks).
- The origin check on semantic routes and the key-authenticated mode.

## Done when
- `npm test` and `npm run typecheck` pass in `packages/next-observer`.
- Mutation check: remove the new exception in the owner gate → the new test's 201 expectation fails; widen it to any
  host → the other-host expectation fails.
- Packed tarball on the scenario app (fresh Next.js, `dev` with owner, no `OBSERVE_API_KEY`, the app's own forwarding
  route without headers): checkpoints answer 201, visits appear in Semantic and in a goal.
- Scope check passes.

## Later
- `next-observe/proxy` forwards `POST /__observe/api/semantic/sessions` with the destination's headers and the session;
  the Semantic README example publishes there, no own route needed.
- README: `recordAction` → `recorder.checkpoint({ reason: 'action', action })`.
- Recorder: a checkpoint while another is in flight is queued, and takes its trace id at call time.
- Visitors: a browser id the app can send (`x-observe-browser-id`), documented.
- Investigation agents: a tool for goals and funnel drop-offs.

Max lines: 60
Status: approved
