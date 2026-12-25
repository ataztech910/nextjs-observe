# A checkpoint recorded while another is being sent waits its turn, and the requests after it join its trace

Asked: "двай все правим" (fix every finding of the new-site scenario check; this is finding 3)

## Why
An app records a step of a visit with the semantic recorder and right after it makes the request the step is about:
`add-to-cart`, then `POST /api/pay`. The recorder refuses a checkpoint while the previous one is still being sent
("Retry the pending semantic checkpoint before recording another"), so a real page — a navigation checkpoint still in
flight when the visitor clicks Buy — has to queue the calls itself. A queued call gets its trace id only when it runs,
after the payment request has already left, so the request joins the previous step's trace. On the funnel the visits
that dropped off at Purchase then show `traced: 0` and no cause. In the scenario check this happened on a fresh app;
only awaiting the checkpoint before the request fixed it.

## Files
- `packages/next-observe/src/semantic.ts` — `createSemanticRecorder`: a checkpoint takes its id, sequence, previous id,
  timestamp and trace id when `checkpoint()` is called, and is sent after the ones before it, in call order; no
  "already in flight" error any more. A write that fails stops the line: it stays for `retry()` (same bytes), the
  writes queued behind it are refused with the existing "Retry the pending semantic checkpoint…" error, and a new call
  after that is refused too until `retry()` succeeds — as today. `onlyIfChanged` compares with the last checkpoint
  recorded, sent or queued.
- `packages/next-observe/test/semantic.test.ts` — new tests: two checkpoints without awaiting are sent in order with
  sequence 1, 2 and the second's `previousId`; the second takes its trace id at call time (before the first is sent),
  so a request right after it carries the second's trace; a failure refuses the queued one, `retry()` resends the same
  bytes and recording works again. The existing tests stay as they are.
- `packages/next-observe/README.md` — Semantic sessions: checkpoints are sent one after another in call order, each
  takes its trace id when called, so a request made right after `checkpoint()` belongs to that step without awaiting it

## Out of scope
- `browserTraceContext`, the proxy, the observer; the checkpoint format.
- Version: next-observe 0.4.6 is already set in #217; this ships in the same release.

## Done when
- `npm test` and `npm run typecheck` pass in `packages/next-observe`.
- Mutation check: take the trace id when the write runs instead of at call time → the trace test fails; send queued
  writes without waiting for the one before → the order test fails; let the queued write through after a failure → the
  failure test fails.
- Scenario app with the packed tarball: the app's own queue removed, `track()` not awaited before `fetch('/api/pay')`;
  the funnel's Purchase step shows the drop-offs traced, with "Card declined by the payment gateway" as the cause.
- Scope check passes.

## Later
- Visitors: a browser id the proxy can send as `x-observe-browser-id` (finding 4).
- Investigation agents: a tool for goals and funnel drop-offs (finding 5).

Max lines: 120
Status: approved
