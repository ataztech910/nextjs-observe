# Alert rules live in the chosen records database, and a rule fires once across observers

Asked: "переедут в адбстракцию а не супабазу" (step 4 of docs/STORAGE_ARCHITECTURE.md: modules become Contexts;
Telegram and alert rules, part 1 of 2).

## Why
The alert rules (`alert_rules`: the rule, when it last fired, whether a goal is breached) are in each observer's own
SQLite file. A rule saved on one observer does not exist on another one on the same database (Vercel). Each observer
also keeps its own cooldown, so two observers both send the same goal alert.

## Design
- Collection `alert_rules`: key `id`; fields `rule` (json: name, enabled, cooldown, condition), `firedAt`,
  `breached` (boolean), `enabledAt`, `createdAt` (rules are listed in creation order).
- `AlertRules(store)` is a Context with `setStrategy`. `entries`, `list`, `legacy`, `change`, `fire` and `recover`
  become async.
- **A rule fires once across observers.** `fire` updates the rule only while it is still due, and returns whether
  this observer won:
  - not fired yet (`firedAt` is null), or fired at least the cooldown ago (`firedAt` ≤ now − cooldown);
  - for a goal, also not breached yet.
  
  A sender that does not win treats the rule as in cooldown, as today.
- Create (at most 50 rules) and update run in a transaction.
- `TelegramAlerts(db, records, transport)`: rules go to `records`; the settings and deliveries stay in `db` (part 2).
  `view`, `save`, `incident`, `heartbeatMisses`, `evaluateGoals` and `changeRules` become async.
- The upgrade from 0.3 channel toggles to rules at startup goes, with its test (no live installs). `save` still
  turns the old `incidents` / `external` toggles into rules.
- `OwnerAuthStore.telegramAlerts(records)`; `cli.ts` passes `alerts` with `n8n` and `mqtt`; the collector no longer
  builds its own.

## Files
- `packages/next-observer/src/alerts/rules.ts` — rules in `RecordStore`, `setStrategy`, async, `fire` claims the rule
- `packages/next-observer/src/alerts/telegram.ts` — rules from `records`, async callers, no startup upgrade
- `packages/next-observer/src/collector/server.ts` — awaits the alert calls; `alerts` only from options
- `packages/next-observer/src/auth/owner-store.ts` — `telegramAlerts(records)`
- `packages/next-observer/src/cli.ts` — passes `alerts: ownerAuth.telegramAlerts(records)`
- `packages/next-observer/test/alerts.test.ts` — store fixture, awaits; upgrade test goes; new: two observers
- `packages/next-observer/test/heartbeat-alerts.test.ts` — store fixture, awaits

## Out of scope
- Telegram settings and the delivery history (part 2, next PR). Until then two observers may both send one
  heartbeat or n8n alert when the rule has no cooldown: the delivery ID that deduplicates it is still per observer.
- Incident IDs come from each observer's own detector; one incident seen by two observers is two incidents.
- The UI and the alert API (unchanged).

## Done when
- `npm test` and `npm run typecheck` pass in `packages/next-observer`.
- New tests, on two `TelegramAlerts` with their own SQLite and one shared store:
  - a rule created on A is listed on B; A deletes it, B lists none;
  - a goal below its target sends one message from A and B together, not two;
  - with a 10-minute cooldown, a heartbeat rule that fired on A sends nothing from B (skipped: in cooldown);
  - `setStrategy` moves the rules to another store.
- Mutation checks:
  - `fire` without the breached condition: the goal test sends two messages;
  - `fire` without the cooldown condition: the cooldown test sends from B;
  - a `setStrategy` that keeps the old store: the strategy test fails.
- e2e on the packed tarball: two observers on one PostgreSQL. A rule created through the API on A is in
  `observer_records.alert_rules` and listed by B; neither SQLite file has an `alert_rules` table.
- `node scripts/scope/check-pr.mjs` passes.

## Later
- Part 2: `alert_settings` and `alert_deliveries` in the `RecordStore`; a delivery ID inserted once deduplicates an
  alert across observers; `TelegramAlerts` loses its `db`.

Max lines: 360
Status: approved
