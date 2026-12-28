# A heartbeat, n8n or external alert claims its rule only after its delivery is recorded

Asked: "переедут в адбстракцию а не супабазу" (step 4 of docs/STORAGE_ARCHITECTURE.md; part 2b-2, the known gap
left by #262); "дроби на 2".

## Why
Two observers on one database report the same heartbeat miss on a rule with a cooldown. A fires the rule first, B finds
it in cooldown and records "in cooldown" under the same delivery ID. If B's record is written before A's, A's insert
loses and nobody sends the alert.

## Design
- `start` gets an optional `claim` (the rule's `fire`). It runs only after the delivery insert won and only for a
  delivery that would be sent; if the claim fails, the delivery is updated to `skipped`, "Alert rule is in cooldown."
  If the claim throws (the database fails), the delivery record is deleted, so the next check retries the alert, as
  it did when the rule was fired before the insert.
- Heartbeat, n8n and external alerts pass `claim` instead of firing the rule first. Incidents and goals keep firing
  first: their IDs are not shared between observers (an incident ID is per observer, a goal ID is random).
- Behaviour change: a heartbeat, n8n or external rule starts its cooldown only when a message is really sent, not when
  Telegram is on but has no bot token.

## Files
- `packages/next-observer/src/alerts/telegram.ts` — `claim` after the insert
- `packages/next-observer/test/alerts.test.ts` — new: same miss, cooldown rule, B records first

## Out of scope
- Incident IDs that two observers agree on.

## Done when
- `npm test` and `npm run typecheck` pass in `packages/next-observer`.
- New test: two observers on one store, a rule with a 10-minute cooldown; A reaches the rule first and its delivery
  insert is held until B has recorded the same miss. One message is sent, and both list it as sent.
- New test: the rule's update throws once; the miss leaves no delivery, and the next check sends it.
- Mutation checks:
  - a throwing claim that keeps its record: the retry test fails;
  - firing the rule before the insert (today's order): the new test sends nothing;
  - a lost claim that is not recorded as skipped: the heartbeat cooldown test fails.
- `node scripts/scope/check-pr.mjs` passes.

## Later
- Incident IDs that two observers agree on (type + subject + window), so a shared incident is sent once.

Max lines: 130
Status: approved
