# FLOW-09c2: a Telegram alert for a missed MQTT heartbeat

Status: approved
Max lines: 360

Asked: "да" to the 09c2 spec: an **MQTT heartbeat missed** trigger in Alerts for one connection and optionally one
watched filter; one message per silence; the usual cooldown; a silence that began before the rule also alerts.

## Why

09c shows a silent device only to someone who opens Settings. The owner needs to hear about it, the same way an n8n
workflow failure reaches Telegram.

## Files
- `packages/next-observer/src/alerts/types.ts` — condition `{ kind: 'heartbeat', connectionId, filter? }`, source `heartbeat`
- `packages/next-observer/src/alerts/rules.ts` — validate the new condition
- `packages/next-observer/src/alerts/telegram.ts` — `heartbeatMisses()`: match rules, one delivery per silence (topic and its last live message), cooldown, link to Settings → Integrations; waits for the next check instead of failing when other deliveries are in flight
- `packages/next-observer/src/settings/mqtt-subscriber.ts` — the current misses of a connection with the last live message time
- `packages/next-observer/src/settings/mqtt.ts` — the current misses of all connections with project and filter; nothing new in the API
- `packages/next-observer/src/collector/server.ts` — check every 15 s; a heartbeat rule needs an existing connection and, if given, a watched filter
- `packages/next-observer/ui/src/components/alert-rules.tsx` — the trigger, connection and filter selects, the rule description
- `packages/next-observer/ui/src/pages/alerts-page.tsx` — the "Heartbeat" label for the new source in Delivery history (its label map must cover every source)
- `packages/next-observer/test/heartbeat-alerts.test.ts` — new: one message per silence, none again after a restart, a new silence alerts again, the rule's filter, cooldown, refusing a filter that is not watched
- `packages/next-observer/README.md` — the trigger in "Connect an MQTT broker"
- `packages/next-observer/package.json` — version 0.3.78
- `docs/specs/flows-monitoring.md` — 09c2 status, journal row

## Out of scope
- A "device is back" message; links to runs and traces (09d).

## Done when
- `npm test`, `npm run typecheck` and `npm run build` pass; tests fail when the per-silence deduplication or the
  rule's filter is removed.
- On the stand with a test Telegram transport: a silent device sends one message; a restart of Observer does not send
  it again; a device that came back and fell silent again sends a second one.
