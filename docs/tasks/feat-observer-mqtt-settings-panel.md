# FLOW-09b3: the MQTT panel in Settings → Integrations

Status: approved
Max lines: 360

Asked: "да" to the 09b3 spec: an MQTT panel under n8n with a form, the connection state and the last message per topic.

## Why

09b1 and 09b2 give the owner API and the background subscription; the owner still has no way to use them without
curl. This step puts them in Settings, the same way n8n is connected.

## Files
- `packages/next-observer/src/settings/mqtt-types.ts` — new, types only (like `n8n-types.ts`), so the UI can import them without `mqtt` and `node:sqlite`
- `packages/next-observer/src/settings/mqtt.ts` — take `MqttConnection` from `mqtt-types.ts`
- `packages/next-observer/src/settings/mqtt-subscriber.ts` — take `MqttState` and `MqttTopic` from `mqtt-types.ts`
- `packages/next-observer/ui/src/api.ts` — `mqttConnections`, `testMqttConnection`, `saveMqttConnection`
- `packages/next-observer/ui/src/pages/mqtt-settings.tsx` — new: **Connect MQTT**; form with Project ID, Broker URL, Username, Password (saved one kept when empty), topic filters one per line; **Test connection** first, **Save connection** after a successful test; per connection: broker, user, filters, Connected / Reconnecting with the reason, last successful check; per topic: last message time, `event_id`, `trace_id`, size, **Retained** with "Kept by the broker: doesn't prove the device is alive"; refreshes every 5 s
- `packages/next-observer/ui/src/pages/settings-page.tsx` — the panel after n8n
- `packages/next-observer/README.md` — "Connect an MQTT broker": where, what the broker user needs, what is stored (time, size, identifiers; never the payload), what Retained means
- `packages/next-observer/package.json` — version 0.3.76
- `docs/specs/flows-monitoring.md` — status of 09b3, journal row

## Out of scope
- Links from `event_id` / `trace_id` to the run and the trace (09d), heartbeat (09c).
- Deleting a connection (n8n has no delete in the UI either).

## Done when
- `npm run typecheck` and `npm run build` pass; `npm test` passes.
- In a browser on the packed tarball against `observer-mqtt-flow09`: a wrong password shows the reason; save works;
  a published message appears in the table without a reload; after `docker restart observer-mqtt-flow09` the state
  goes Reconnecting and back to Connected; checked at desktop and mobile width.
