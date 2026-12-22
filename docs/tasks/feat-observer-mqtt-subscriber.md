# FLOW-09b2: subscribe in the background and keep the last message per topic

Status: approved
Max lines: 380

Asked: "да" to the 09b2 spec: background subscription, the last message per topic, at most 500 topics per connection,
the connection state in the API.

## Why

09b3 shows the last message per topic and 09c flags a missed heartbeat. Both need Observer to stay subscribed and
remember when each topic last spoke. 09c also needs to tell a silent device from a disconnected Observer, so the API
reports the connection state.

## Files
- `packages/next-observer/src/settings/mqtt-subscriber.ts` — new: one long-lived client per saved connection (client ID `observer-<connection id>`, reconnects on its own); every message writes topic, time, size, `event_id` and `trace_id` (strings from a JSON payload), and the retained flag into `mqtt_topics`; never the payload; an empty message (a retained clear) is not recorded; at most 500 topics per connection, the longest silent one goes first; state connected / reconnecting with the last error
- `packages/next-observer/src/settings/mqtt.ts` — `startSync()`; `save()` restarts the subscription with the new topics; `list()` adds the state and the last messages per topic
- `packages/next-observer/src/collector/server.ts` — start the subscription with the server, stop it on close, next to `stopN8n`
- `packages/next-observer/test/mqtt-subscriber.test.ts` — new, against aedes: a message is recorded and its payload is not in the database; an empty retained message is not recorded, a retained one is marked; a non-JSON message only by size; new topics after save; reconnect after a broker restart; the topic limit; no client left after stop
- `packages/next-observer/package.json` — version 0.3.75
- `docs/specs/flows-monitoring.md` — status of 09b2, journal row

## Out of scope
- The Settings panel (09b3), heartbeat (09c), links to runs and traces (09d).
- Storing payloads or message history; WebSocket transport, client certificates.

## Done when
- `npm test` and `npm run typecheck` pass; the tests fail when payload storage is added, the empty-message filter or the
  topic limit is removed.
- Against the stand `observer-mqtt-flow09`: a published message shows up in `GET /api/settings/mqtt` with its
  `event_id`; after `docker restart observer-mqtt-flow09` Observer reconnects by itself; n8n keeps receiving messages.
