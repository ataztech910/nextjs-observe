# MQTT broker connections live in the chosen records database

Asked: "переедут в адбстракцию а не супабазу" (step 4 of docs/STORAGE_ARCHITECTURE.md: modules become Contexts;
MQTT part 1).

## Why
The MQTT broker connections (broker, user, password, topic filters, heartbeats) are in each observer's own SQLite file,
so a second observer on the same database (the Vercel acceptance test) has none of them. The plan has MQTT as one
PR. Here it is two, to stay under the line budget:
- **1, this PR**: connections → `RecordStore`.
- 2: the last message per topic (`mqtt_topics`) → `RecordStore`.

## Design
- Collection `mqtt_connections`: key `id`, unique `(project, url, username)`; `topics` and `heartbeats` as `json`.
- `MqttSettings(store, db, now)`:
  - it gets `setStrategy(store)`;
  - `list`, `missed` and the saved-connection lookups become async;
  - `db` stays only for its `MqttSubscriber` until part 2.
- `save` runs in one transaction:
  - the `(project, url, username)` collision `find`;
  - then `update` by id, or `insert`; `insert` false → 409, as today.
- `startSync()` still returns the stop function at once and loads the saved connections in the background. A
  connection that is loaded after the stop is not subscribed.
- Wiring as for n8n: `cli.ts` passes `mqtt: ownerAuth.mqttSettings(records)` to `startCollector`, and `server.ts` takes
  `options.mqtt` instead of building it. The heartbeat check and the alert-rule check await the async calls.
- **Broker clientId: your choice, option (a).** A shared connection is subscribed by every observer on the database.
  The MQTT clientId becomes `observer-<connection id>-<8 random characters per process>`, so two observers no
  longer disconnect each other. They both write the same per-topic rows.

## Files
- `packages/next-observer/src/settings/mqtt.ts` — connections in `RecordStore`, `setStrategy`, async reads
- `packages/next-observer/src/settings/mqtt-subscriber.ts` — clientId with a per-process suffix
- `packages/next-observer/src/auth/owner-store.ts` — `mqttSettings(records)`
- `packages/next-observer/src/collector/server.ts` — `mqtt` option; awaits `list` / `missed`
- `packages/next-observer/src/cli.ts` — passes `mqtt`
- `packages/next-observer/test/mqtt-settings.test.ts` — store fixture; new: second instance, `setStrategy`, concurrent save
- `packages/next-observer/test/mqtt-heartbeat.test.ts` — store fixture, awaits
- `packages/next-observer/test/heartbeat-alerts.test.ts` — store fixture, `mqtt` option, awaits
- `packages/next-observer/test/mqtt-subscriber.test.ts` — store fixture; new: two subscribers of one connection stay subscribed

## Out of scope
- `mqtt_topics` (part 2); heartbeat alert dedupe (Telegram PR).
- Holding a broker subscription on Vercel (serverless runtime, step 5).
- No conversion of old SQLite rows (no live installs).

## Done when
- `npm test` and `npm run typecheck` pass in `packages/next-observer`.
- New tests:
  - a connection saved by one `MqttSettings` is listed by a second one on the same store (another SQLite file);
  - `setStrategy` switches the store;
  - two concurrent saves of the same broker and user into one project give one connection and one 409;
  - two subscribers of the same connection against the test broker both stay subscribed.
- Mutation checks:
  - `setStrategy` that keeps the old store fails its test;
  - dropping the clientId suffix fails the two-subscriber test;
  - ignoring a false `insert` fails the concurrent-save test.
- e2e on the packed tarball: two observers on one PostgreSQL and a local test broker.
  - A broker saved on A is listed on B.
  - Both observers report `connected` for it.
  - Rows are in `observer_records.mqtt_connections`; there is no `mqtt_connections` table in either SQLite file.
- `node scripts/scope/check-pr.mjs` passes.

## Later
- Part 2: `mqtt_topics` in `RecordStore`.
- Throttle per-topic writes on a remote database (today every message is a write).

Max lines: 380
Status: approved
