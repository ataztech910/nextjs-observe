# The last MQTT message per topic lives in the chosen records database

Asked: "переедут в адбстракцию а не супабазу" (step 4 of docs/STORAGE_ARCHITECTURE.md: modules become Contexts;
MQTT part 2, after #258).

## Why
Since #258 the broker connections are shared. The last message per topic (time, size, retained, `event_id`,
`trace_id`, last live time) is still in each observer's own SQLite file. So an observer that does not hold the
broker subscription (Vercel) shows no messages and no heartbeat data. This is the last MQTT step: after it MQTT
touches no SQLite.

## Design
- Collection `mqtt_topics`: key `(connectionId, topic)`, index `(connectionId, at)`; `retained` boolean.
- `MqttSubscriber(store, now, reconnectMs)` is a Context with `setStrategy`, passed on by `MqttSettings`.
  `MqttSettings(store, now)` loses its `db`, and so does `OwnerAuthStore.mqttSettings(records)`.
- **Writes go through a Strategy, `TopicWrites`** (`record(entry)`, `flushed()`, `stop()`), so that a queue with
  Redis and BullMQ can replace it in the Docker version (see Later). This PR has one Concrete Strategy,
  `MemoryTopicWrites`, which merges messages in memory:
  - each topic keeps only its newest pending message; the live time is the newest message that was not retained in
    the window, else the stored one;
  - every 2 s the pending topics are written, one flush at a time. A topic costs one write per window, whatever the
    message rate;
  - a read (`topics`, `waiting`, `missed`) first flushes, so a page shows what was just recorded. The message time
    is taken on arrival;
  - the write itself: `insert`; if the topic exists, `update` time, size, retained, identifiers and, for a live
    message, the live time;
  - only a new topic adds a row. So after a flush with an `insert`, the rows beyond the 500 newest of that
    connection are deleted (`find` ordered by `at` desc, offset 500);
  - (re)connect: the old client stops, pending writes are flushed, then the topics no filter matches any more are
    deleted.
- `topics`, `waiting` and `missed` become async; `MqttSettings.list`, `save` and `missed` await them.
- The SQLite table, its 0.3.75 upgrade and its test go (no live installs, no conversion).
- Two subscribed observers both write the same rows, as decided in #258.

## Files
- `packages/next-observer/src/settings/mqtt-subscriber.ts` — topics in `RecordStore`, write queue, async reads, no `db`
- `packages/next-observer/src/settings/mqtt.ts` — no `db`; passes the store; async views
- `packages/next-observer/src/auth/owner-store.ts` — `mqttSettings(records)` without the database
- `packages/next-observer/test/mqtt-subscriber.test.ts` — store fixture, awaits; new: a second subscriber on the
  same store reads the topics the first recorded
- `packages/next-observer/test/mqtt-heartbeat.test.ts` — store fixture, awaits; the SQLite upgrade test goes
- `packages/next-observer/test/heartbeat-alerts.test.ts` — no `db` for `MqttSettings`
- `packages/next-observer/test/mqtt-settings.test.ts` — no `db` for `MqttSettings`
- `docs/STORAGE_ARCHITECTURE.md` — the `TopicWrites` Strategy and the BullMQ step in the order of work

## Out of scope
- The BullMQ Concrete Strategy, Redis and its Docker setup (own step, see Later).
- Heartbeat alert dedupe (Telegram PR); holding a broker subscription on Vercel (step 5).

## Done when
- `npm test` and `npm run typecheck` pass in `packages/next-observer`; the existing subscriber and heartbeat tests
  pass on the store. These cover the payload never kept, retained handling, the 500-topic limit, forgetting
  unsubscribed topics, and the live time after a retained re-send.
- New tests:
  - topics recorded by one subscriber are read by a second, unsubscribed one on the same store;
  - 200 messages on one topic within a window cost at most 2 writes;
  - a live message followed by a retained one in the same window keeps the live time.
- Mutation checks:
  - writing every message at once fails the write-count test;
  - taking the live time from the newest message, retained or not, fails the same-window test;
  - writing the live time for a retained message fails the existing retained-live-time test;
  - trimming without the `at` order fails the 500-topic test;
  - a `setStrategy` that keeps the old store fails a strategy assertion in the new test.
- e2e on the packed tarball: two observers on one PostgreSQL and a local broker; a message is published.
  - The topic is in `observer_records.mqtt_topics`.
  - A and B list it.
  - Neither SQLite file has an `mqtt_` table.
- `node scripts/scope/check-pr.mjs` passes.

## Later
- **BullMQ Concrete Strategy of `TopicWrites` for the Docker version** (its own PRs, after the acceptance test):
  - `OBSERVE_REDIS_URL` selects it;
  - one job per topic with BullMQ deduplication (`replace`, 2 s), and a worker that writes to the `RecordStore`;
  - several observers share one queue, so a message is written once and not by each observer;
  - writes survive a restart and are retried when the database fails;
  - `deploy/observer` gets a compose file with Redis.
- A batch write in `RecordStore` (one query for many topics).

Max lines: 390
Status: approved
