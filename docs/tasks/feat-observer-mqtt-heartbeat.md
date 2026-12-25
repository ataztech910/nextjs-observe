# FLOW-09c: flag a missed MQTT heartbeat

Status: approved
Max lines: 380

Asked: "да" to the 09c spec: an expected interval per topic filter, heartbeat from live messages only, counted from the
subscription when Observer was not listening; the Telegram notification is a separate step (09c2).

## Why

A device that stops sending is the failure 09c is for. Today the last message time also moves when the broker
re-sends a retained message on every reconnect, so a silent device would look alive after each broker restart; and an
Observer that was itself offline must not report every device as silent when it comes back.

## Files
- `packages/next-observer/src/settings/mqtt-types.ts` — heartbeat intervals (60 s, 5 min, 15 min, 1 h, 24 h), heartbeats per filter on the connection, heartbeat status per topic, filters still waiting for a first message
- `packages/next-observer/src/settings/mqtt.ts` — validate heartbeats (listed intervals, own filters only), store them (column added to `mqtt_connections` on an existing database), pass them to the subscriber
- `packages/next-observer/src/settings/mqtt-subscriber.ts` — the time of the last live (non-retained) message, column added to `mqtt_topics` on an existing database; the time of the first subscription; status `ok` / `missed` (silent longer than the interval, counted from the later of the last live message and the first subscription) / `unknown` (not subscribed); a filter without wildcards that never sent counts as missed after the interval
- `packages/next-observer/ui/src/pages/mqtt-settings.tsx` — "Expected every" per filter in the form; "Missed heartbeat" on topics and waiting filters; the number of missed topics on the connection
- `packages/next-observer/test/mqtt-heartbeat.test.ts` — new, against aedes with a controlled clock
- `packages/next-observer/README.md` — heartbeat in "Connect an MQTT broker"
- `packages/next-observer/package.json` — version 0.3.77
- `docs/specs/flows-monitoring.md` — 09c status, 09c2 row, journal row

## Out of scope
- The Telegram notification for a missed heartbeat (09c2), links to runs and traces (09d).

## Done when
- `npm test`, `npm run typecheck` and `npm run build` pass; tests fail when a retained message moves the live time,
  when the count ignores the subscription time, or when the migration of a 0.3.75 database is removed.
- On the stand in a browser: a topic silent longer than 1 min is flagged, a new message clears the flag, a broker
  restart that re-sends a retained message does not clear it.
