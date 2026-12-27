# Telegram settings live in the chosen records database

Asked: "переедут в адбстракцию а не супабазу" (step 4 of docs/STORAGE_ARCHITECTURE.md: modules become Contexts;
Telegram and alert rules, part 2a of 3, after #260); "дроби на 2" (the settings and the deliveries are two PRs).

## Why
The Telegram settings (bot token, chat, on/off) are in each observer's own SQLite file. A bot saved on one observer
does not exist on another one on the same database (Vercel), so that observer sends nothing.

## Design
- Collection `alert_settings`: one record, key `id` = `telegram`, field `settings` (json, as stored today).
- `TelegramAlerts(db, records, transport)` becomes a Context of the `RecordStore` Strategy for its settings, with
  `setStrategy` (it passes the store on to its `AlertRules`). Reading and saving the settings become async; every
  caller is async already except `test`.
- The deliveries stay in `db` (part 2b, next PR). The SQLite `alert_settings` table goes (no live installs).

## Files
- `packages/next-observer/src/alerts/telegram.ts` — settings in `RecordStore`, `setStrategy`
- `packages/next-observer/test/alerts.test.ts` — new: a bot saved on A is used by B; `setStrategy`

## Out of scope
- The delivery history and the delivery ID that deduplicates an alert across observers (part 2b).

## Done when
- `npm test` and `npm run typecheck` pass in `packages/next-observer`.
- New tests:
  - two `TelegramAlerts` with their own SQLite and one store: a bot saved on A shows on B (`hasBotToken`), and B's
    test alert is sent with it;
  - `setStrategy` moves the settings and the rules to another store.
- Mutation checks:
  - reading the settings from the old store after `setStrategy`: the strategy test fails;
  - `setStrategy` that does not pass the store to the rules: the strategy test fails.
- e2e on the packed tarball: two observers on one PostgreSQL; a chat ID saved on A (no bot token, so nothing goes to
  Telegram) is shown on B and is in `observer_records.alert_settings`; neither SQLite file has `alert_settings`.
- `node scripts/scope/check-pr.mjs` passes.

## Later
- Part 2b: `alert_deliveries` in the `RecordStore`; the delivery is inserted before Telegram is called and only the
  observer whose insert wins asks for the rule and sends; history limit test; `TelegramAlerts` loses its `db`.

Max lines: 110
Status: approved
