# The Goals docs name the call that records an event

Asked: "двай все правим" (fix every finding of the new-site scenario check; this is finding 2)

## Why
A developer reads the Goals section of the next-observer README to set up an event goal. It says the event is "an
action the app records with `recordAction`", but no such function exists in `next-observe`: an event is a checkpoint
with `reason: 'action'` and an `action` (`type`, optional `payload`), recorded with the semantic recorder's
`checkpoint()`. In the scenario check on a fresh app the name led nowhere; the right call had to be found in the source.

## Files
- `packages/next-observer/README.md` — Goals: "an action the app records with `recorder.checkpoint({ reason: 'action',
  state, action: { type, payload } })` (next-observe/semantic; `state` is required), the counterpart of `reachGoal`"
- `packages/next-observer/src/collector/semantic-goals.ts` — the header comment says the same instead of `recordAction`

## Out of scope
- `docs/specs/product-analytics.md` (the original design note, in Russian) and any behaviour; no version change (the
  README ships with the next next-observer release).

## Done when
- No `recordAction` left in `packages/` (`grep -rn recordAction packages --exclude-dir=node_modules --exclude-dir=dist`).
- `npm run typecheck` passes in `packages/next-observer` (comment-only change in code).
- Scope check passes.

## Later
- Recorder: a checkpoint while another is in flight is queued and takes its trace id at call time (finding 3).
- Visitors: a browser id the proxy can send as `x-observe-browser-id` (finding 4).
- Investigation agents: a tool for goals and funnel drop-offs (finding 5).

Max lines: 12
Status: approved
