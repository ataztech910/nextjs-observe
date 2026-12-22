# FLOW-09a: MQTT test stand and what n8n records for MQTT-triggered runs

Asked: "FLOW-09" — split agreed on 2026-12-22: 09a stand and checks without product code (Mosquitto in Docker, an
n8n flow with MQTT Trigger, does n8n keep event_id in custom data; results in the plan like FLOW-01), 09b MQTT
connection and last message per topic (metadata and event_id/trace_id only, no payload), 09c heartbeat, 09d message →
n8n run → trace.

## Why

09b–09d build on facts about the broker and n8n that nobody has checked yet: whether Observer can subscribe next to
n8n without taking its messages, what an MQTT-triggered run looks like in the n8n API, and whether `event_id` and
`trace_id` survive into the run's custom data. FLOW-01 did the same for the n8n API.

## Files
- `docs/specs/flows-monitoring.md` — FLOW-09 split into 09a–09d in the task table, a "Результаты FLOW-09a" section, journal entry

## Out of scope
- Any code in `packages/` (09b–09d).
- Payload storage: 09b stores metadata and the two IDs only.

## Done when
- Container `observer-mqtt-flow09` (eclipse-mosquitto 2, password auth, `127.0.0.1:11883` only, own volume) runs.
- An active n8n workflow in `observer-n8n-flow01` with MQTT Trigger runs on a published message; a second subscriber
  receives the same message; one message fails on purpose.
- Recorded in the plan: the run's `mode` and status for success and failure, where topic and message appear in the
  run data, whether custom data holds `event_id` and `trace_id`, behaviour with QoS 0/1, retained messages, an inactive
  workflow and a broker restart.

## Later
- 09b, 09c, 09d as separate tasks.

Max lines: 120
Status: approved
