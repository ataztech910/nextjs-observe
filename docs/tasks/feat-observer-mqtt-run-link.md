# FLOW-09d: open the n8n run of an MQTT message

Status: approved
Max lines: 320

Asked: "ок" to writing the FLOW-09d spec: "a message with `event_id` opens the n8n run with the same `event_id` in custom
data, and through it the trace by `trace_id`; without an identifier there is no link".

## Why

Settings → Integrations shows the last message of each MQTT topic with its `event_id`, but the owner cannot get from
there to the n8n run that handled it. Today they open n8n and search by hand.

On the stand (n8n 2.16.1), `customData` comes back only in a single run or a list with `includeData=true`, that is
with the whole run data. The public API cannot filter runs by it, and the runs Observer imports do not hold it.
So Observer looks the run up when the owner asks for it, and stores nothing new:

- candidates: imported runs of the n8n connections of the same project, started within 10 minutes of the time Observer
  received the message, closest first, at most 10;
- for each, one `GET /executions/:id?includeData=true`, until `customData.event_id` matches;
- found: the run page `/flows/:sourceId/runs/:runId`. That page already shows the trace when the run's `customData` has
  a `trace_id` and Observer has the trace (FLOW-05/06);
- not found: "No n8n run with this event_id was found within 10 minutes of the message." A run that has not been
  imported yet (sync every 30 s) shows up on the next try.

## Files
- `packages/next-observer/src/settings/n8n-flow-report.ts` — `findByEvent(project, eventId, at)`: candidates, lookup, 404 message
- `packages/next-observer/src/collector/server.ts` — owner-only `GET /api/flows/runs/by-event?project=&eventId=&at=`
- `packages/next-observer/ui/src/api.ts` — `flowRunByEvent()`
- `packages/next-observer/ui/src/pages/mqtt-settings.tsx` — **Open run** next to an `event_id` in the topic list and table; on success it navigates to the run, otherwise it shows the reason inline
- `packages/next-observer/test/mqtt-run-link.test.ts` — new: picks the run with the same `event_id` (not the closest one), only in the same project and window, at most 10 lookups, 404 text, owner-only route
- `packages/next-observer/README.md` — a paragraph in "Connect an MQTT broker"
- `packages/next-observer/package.json` — version 0.3.79
- `docs/specs/flows-monitoring.md` — 09d status, journal row

## Out of scope
- Storing `event_id` during the sync, or a schema change to `n8n_executions`.
- A direct trace link from the MQTT row (the run page has it). Messages older than the last one per topic.
- Anything in MCP or the AI agents.

## Done when
- `npm test`, `npm run typecheck` and `npm run build` pass. The tests fail when the lookup takes the closest run
  instead of the matching `event_id`, or ignores the project.
- On the stand: a message published to `observer/devices/+/events` with `event_id` → **Open run** opens that n8n run in
  Observer. A message with `trace_id` whose trace Observer has → the run page shows the trace. A message without
  `event_id` has no button. Desktop and mobile widths.

## Later
- A direct trace link from the MQTT row; the run link in the heartbeat alert message.
