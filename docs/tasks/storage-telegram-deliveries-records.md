# Telegram deliveries live in the chosen records database

Asked: "переедут в адбстракцию а не супабазу" (step 4 of docs/STORAGE_ARCHITECTURE.md: modules become Contexts;
Telegram and alert rules, part 2b-1, after #261); "дроби на 2" (2b went over its budget: the cooldown claim is 2b-2).

## Why
The delivery history is still in each observer's own SQLite file: the history page shows only what this observer sent,
and the delivery ID that stops one alert from being sent twice is checked per observer, so two observers on one
database both send the same heartbeat or n8n alert.

## Design
- Collection `alert_deliveries`: key `id` (`<source>:<event id>`, as today), the fields of today, index `(order)`.
  `order` is the start time plus a per-observer fraction, so the history keeps the insertion order within one
  millisecond (SQLite used `rowid`).
- The delivery is `insert`ed before Telegram is called; an observer whose insert loses returns the existing delivery
  and sends nothing.
- The in-flight limit (4) takes its slot before the first database call.
- The history keeps the newest 1000 deliveries, as today, except a `sending` one younger than 15 s.
- `TelegramAlerts(records, transport)` loses its `db`, and so does `OwnerAuthStore.telegramAlerts(records)`;
  `history()` is async. The SQLite table and its `rule` column upgrade go (no live installs).
- Known gap, closed by 2b-2: on a rule with a cooldown, the observer that loses the rule records "in cooldown" under the
  same delivery ID; if that record is written first, the winner's insert loses and nobody sends.

## Files
- `packages/next-observer/src/alerts/telegram.ts` — deliveries in `RecordStore`, no `db`
- `packages/next-observer/src/auth/owner-store.ts` — `telegramAlerts(records)` without the database
- `packages/next-observer/src/collector/server.ts` — awaits `history()`
- `packages/next-observer/test/alerts.test.ts` — no SQLite, awaits; new: one alert across observers, history limit
- `packages/next-observer/test/heartbeat-alerts.test.ts` — no SQLite, awaits

## Out of scope
- The cooldown claimed only after the insert wins (2b-2).
- Incident IDs come from each observer's own detector; one incident seen by two observers stays two incidents.

## Done when
- `npm test` and `npm run typecheck` pass in `packages/next-observer`.
- New tests:
  - two observers on one store: one heartbeat miss reported by both at once, on a rule without cooldown, sends one
    message, and both list it;
  - 1001 deliveries keep the newest 1000;
  - the `setStrategy` test also moves the deliveries.
- Mutation checks:
  - `put` instead of `insert` for the delivery: the two-observer test sends two messages;
  - trimming without the `order` sort: the limit test loses the newest delivery;
  - `setStrategy` that keeps the cached collections: the strategy test fails.
- e2e on the packed tarball: two observers on one PostgreSQL; a test alert from A (no bot token, recorded as skipped)
  is in B's history and in `observer_records.alert_deliveries`; neither SQLite file has an `alert_` table.
- `node scripts/scope/check-pr.mjs` passes.

## Later
- 2b-2: heartbeat, n8n and external alerts claim the rule's cooldown only after their delivery insert wins.
- Incident IDs that two observers agree on (type + subject + window), so a shared incident is sent once.

Max lines: 360
Status: approved
