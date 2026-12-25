# The proxy route forwards semantic checkpoints, so the app needs no route of its own

Asked: "двай все правим" (fix every finding of the new-site scenario check; this is finding 1, second half)

## Why
A developer follows the Semantic sessions section of the `next-observe` README. Its example publishes checkpoints to
`/api/semantic/sessions` "through your app", but nothing in the package serves that path: the developer has to write a
forwarding route, and with an ingest key that route must also send `x-api-key` and `x-observe-session` — written only in
the observer's "On a server" section. In the scenario check on a fresh Next.js app every checkpoint got 401 until such a
route was written by hand. `next-observe/proxy` (created by `npx next-observer init --proxy`) already forwards browser
spans with the server-side headers; it should forward the recorder's checkpoints the same way.

## Files
- `packages/next-observe/src/proxy.ts` — also accept `POST …/api/semantic/sessions`: a body of at most 64 KiB with a
  `sessionId` the observer accepts (`[A-Za-z0-9._-]{1,100}`), sent to the observer only (`OBSERVE_ENDPOINT`, never an
  `OTEL_EXPORTER_OTLP_*` backend) with `x-observe-session` = that session and `x-api-key` when `OBSERVE_API_KEY` is
  set; the observer's status and body pass through; 400 for a body without a valid session, 413 when too large, 502
  when the observer is unreachable
- `packages/next-observe/test/proxy.test.ts` — new tests: forwards a checkpoint to the observer with the key and the
  session; without a key sends no `x-api-key`; never to the OTel backend; 400 / 413 / 502 as above; other paths stay 404
- `packages/next-observe/README.md` — the Semantic example publishes to `/__observe/api/semantic/sessions` and says it
  needs the proxy route (`npx next-observer init --proxy`); the `include` in the second example no longer needs to
  exclude the recorder's writes (next-observe's own `/__observe/*` is never traced)
- `packages/next-observe/package.json` — version 0.4.6

## Out of scope
- Feedback (`/api/semantic/feedback`) and replay reads through the proxy; browser ids (finding 4).
- The recorder (`semantic.ts`), the observer, `init`.
- Trust: the session comes from the checkpoint the visitor's browser sent, so a visitor can write only a session whose
  random id it knows — the same as an app route reading it from the body.

## Done when
- `npm test` and `npm run typecheck` pass in `packages/next-observe`.
- Mutation check: drop the semantic branch → the new forwarding test fails; send it to every destination → the
  "never to the OTel backend" test fails; drop the session check → the 400 test fails.
- Scenario app (fresh Next.js, packed next-observe 0.4.6 + packed next-observer 0.3.82, `init --proxy`, no own semantic
  route, publish to `/__observe/api/semantic/sessions`): without `OBSERVE_API_KEY` and with it, checkpoints answer 201
  and the visits appear in Semantic and in a goal.
- Scope check passes.

## Later
- README: `recordAction` → `recorder.checkpoint({ reason: 'action', action })` (finding 2).
- Recorder: a checkpoint while another is in flight is queued and takes its trace id at call time (finding 3).
- Visitors: a browser id the proxy can send as `x-observe-browser-id` (finding 4).
- Investigation agents: a tool for goals and funnel drop-offs (finding 5).

Max lines: 120
Status: approved
