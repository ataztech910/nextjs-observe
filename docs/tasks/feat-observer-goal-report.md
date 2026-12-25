# A compact goal report the AI agents can read: conversion, where a funnel loses visits, and what those visits met

Asked: "двай все правим" (fix every finding of the new-site scenario check; this is finding 5, first half — 6a)

## Why
A developer asks the AI agents in Investigations why the goal "Product to purchase" loses visits at the Purchase step.
The agents only have trace tools; nothing gives them the goal itself, so they answer from error rates and never use
what the observer already computes for the goal's page: visits per step, drop-offs, and the failures and slow
requests of the visits that dropped off (`SemanticGoals.detail`, `goalTraces`). In the scenario check they answered
correctly about the card declines but without a single number of the funnel. This task adds the facts as a pure query;
the next one (6b) gives it to a new specialist.

## Files
- `packages/next-observer/src/debug/goal-report.ts` — new, no ADK imports: `goalReport(goals, storage, { goal, app?,
  sinceMinutes? }, now)`. Finds the goal by name, case-insensitive (exact match first, then a substring); none → a
  `note` with the goal names there are; several → the first, with a `note` naming the others. Returns compact facts
  for the period (default 24 h, at most 30 days): the goal (name, kind, app, step names), visits, converted, conversion,
  conversion and request p95 / error rate per version, the cohorts (met a failure / clean / no trace data), and for a
  funnel per step: visits, conversion from the step before, dropped, median time, and for the visits that dropped off
  before it the traced count, the top 3 failures with their message and the top 3 slow requests next to the visits that
  went on. A `note` when no visit has trace data. No visit lists, no session ids.
- `packages/next-observer/test/goal-report.test.ts` — new: a funnel over fixture visits and traces gives the numbers
  per step and the decline as the drop-off cause; the name matches case-insensitively and by substring, with the note
  for several; an unknown name gives the note with the goal names; no trace data gives its note; the period is capped

## Out of scope
- The tool, the specialist, `chat.ts` / `cli.ts` wiring, README (6b).
- `goal-traces.ts`, `semantic-goals.ts` and the goal pages: they are used as they are.

## Done when
- `npm test` and `npm run typecheck` pass in `packages/next-observer`.
- Mutation check: report the step's drop-offs without their traces → the cause test fails; match names exactly only →
  the substring test fails; drop the period cap → the cap test fails.
- Scope check passes.

## Later
- 6b: tool `get_goal`, built-in specialist `conversion_agent` (`get_goal`, `get_errors`, `get_trace`), wired into the
  chat; README; a real-model run with the funnel question.
- Visitors: a browser id the proxy can send as `x-observe-browser-id` (finding 4, after #217).

Max lines: 230
Status: approved
