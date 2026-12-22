# FLOW-09b1: save and test an MQTT broker connection (owner API)

Asked: "делаем" — FLOW-09b from `docs/specs/flows-monitoring.md`: "Владелец вводит брокер, логин и топики, нажимает
**Test connection** и привязывает подключение к проекту." 09b is over the 400-line limit, so it is split: 09b1 this
API, 09b2 the subscription and the last message per topic, 09b3 the panel in Settings → Integrations.

## Why

09b2 and 09b3 need a stored, verified broker connection. This step gives the owner API the n8n connection already
has: test without saving, save after a successful test, list without secrets. The facts from FLOW-09a decide the
details: Observer is a plain subscriber with its own client ID, password auth, `mqtt://` or `mqtts://`.

## Files
- `packages/next-observer/src/settings/mqtt.ts` — new: `MqttSettings` with table `mqtt_connections` (id, project, broker URL, username, password, topic filters, checkedAt); `test()` connects, subscribes to every filter, checks the broker granted each one, disconnects; `save()` tests first; `list()` never returns the password
- `packages/next-observer/src/auth/owner-store.ts` — `mqttSettings()` next to `n8nSettings()`
- `packages/next-observer/src/collector/server.ts` — owner-only `GET/POST /api/settings/mqtt` and `POST /api/settings/mqtt/test`, the same guard as `/api/settings/n8n`
- `packages/next-observer/test/mqtt-settings.test.ts` — new: against an in-process broker (aedes): wrong password, unreachable broker, a refused topic, success; save and list without the password; keeping the saved password when it is left empty; owner-only routes
- `packages/next-observer/package.json` — dependency `mqtt` 5.x, dev dependency `aedes` 2.x; version 0.3.74
- `docs/specs/flows-monitoring.md` — FLOW-09b split into 09b1–09b3, status of 09b1

## Out of scope
- Subscribing in the background and storing messages (09b2), the UI panel (09b3), heartbeat (09c), links to runs (09d).
- WebSocket transport, client certificates.

## Done when
- `npm test` and `npm run typecheck` pass; the tests fail when the granted-QoS check or the password masking is removed.
- Against the stand `observer-mqtt-flow09`: a test with the right password succeeds, with a wrong one fails with a
  readable reason, and n8n keeps receiving messages meanwhile.

## Later
- 09b2, 09b3.

Max lines: 330
Status: approved
