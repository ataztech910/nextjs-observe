# A failing history trim does not stop an alert

Asked: the suggestion left in #263 ("a failing trim leaves the record in `sending` and blocks a retry").

## Why
After a delivery is recorded, the observer trims the history to 1000 deliveries. If that trim fails (the database
hiccups), the error stops the delivery: Telegram is never called, the record stays `sending`, and `exists()` blocks the
alert for good. The trim is housekeeping; the next delivery trims again.

## Design
- A failing trim logs a warning and the delivery goes on.
- Not changed: a failing status update after Telegram answered leaves the record `sending`, shown as `unconfirmed`
  after 15 s, and the alert is not retried. Telegram may have delivered it, so a retry could send it twice.

## Files
- `packages/next-observer/src/alerts/telegram.ts` — the trim does not throw
- `packages/next-observer/test/alerts.test.ts` — new: the trim fails, the alert is sent

## Out of scope
- Incident IDs that two observers agree on.

## Done when
- `npm test` and `npm run typecheck` pass in `packages/next-observer`.
- New test: the deliveries' `find` throws while a heartbeat miss is recorded; the message is sent and the history
  shows it as `sent`.
- Mutation check: a trim that throws again: the new test fails.
- `node scripts/scope/check-pr.mjs` passes.

## Later
- Boards in the `RecordStore` (step 4).

Max lines: 60
Status: approved
