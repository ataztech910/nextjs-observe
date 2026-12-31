# Docs: the Alerts page, with screenshots of real alert rules and deliveries

Asked: "так - так как сайт это документация то там нужно подробно все фичи и как их использовать со скриншотами"
(order agreed: Scheduled checks, Playwright tests, Alerts). Step 3 of 3: Alerts. For the delivery history the owner
chose real events with Telegram not connected: their deliveries are honestly "Skipped", and the page explains every
status.

## Why
The owner wants a Telegram message when something goes wrong: an incident, an event the app reports itself, a goal
below target, a failed n8n workflow, an MQTT device gone quiet. The site has no page on the Alerts screen: the five
triggers and their fields, the cooldown, the Telegram destination, `POST /api/alerts/events` for the app's own events,
and what the delivery history's statuses mean.

## Files
- `website/scripts/screenshots.mjs` — three shots that need the n8n stand (`flows: true`), taken last:
  - `alerts`: the Alerts page with five rules made through the UI's API (synthetic check failed, the shop's external
    events, a goal below target, the stand's workflow failed, the scanners' heartbeat) and the Telegram form;
  - `alert-rule`: the New rule editor filled in for a goal below target, not saved;
  - `alert-history`: the delivery history after real events. Two app events through `POST /api/alerts/events` (one
    with a matching rule, one without), a test notification, and one more failed order in n8n after the rule exists.
    All are "Skipped" with their reason; nothing is sent to Telegram.

  When an alerts shot is chosen, the run gets a throwaway ingest key (`OBSERVE_API_KEY`; external events need one),
  and the local shop sends it with its spans.
- `website/docs/alerts.md` — new:
  - the triggers and their fields: incident type / severity / service, external app ID, goal metric / threshold /
    window / minimum visits, n8n instance / workflow, MQTT broker / topic filter;
  - how often each is checked, the cooldown, one message per silence or per breach;
  - the 50-rule limit;
  - the Telegram bot token and chat ID: kept, the token never shown again; Send test notification;
  - what a message carries (title, details, a link to the observer and to the trace);
  - `POST /api/alerts/events` with `x-api-key`: fields, the same event ID counted once;
  - the delivery history: the last 100, the five statuses and their reasons;
  - what is recorded while Telegram is off.
- `website/sidebars.ts` — `alerts` in Observer, after Playwright tests (the design's order).
- `website/static/img/docs/alerts.png` — new
- `website/static/img/docs/alert-rule.png` — new
- `website/static/img/docs/alert-history.png` — new

## Out of scope
- Any change to the observer, and so no "Sent" row: the Telegram API address is fixed in the observer.
- Retaking the other shots.
- Production, APM agent, Deploy and Reference pages.

## Done when
- With the stand up, `npm run screenshots -- alerts alert-rule alert-history` writes the 3 PNGs. Afterwards there is no
  observer, no shop, no temp folder, and no request to Telegram.
- Without the stand the three shots are skipped with the stand message.
- Every statement on the page is checked against the code.
- `npm run build` in `website/` passes; the page is checked in the browser and all images load.

## Later
- The Production pages (On a server, Owner and sign-in, Databases), APM agent, Deploy, Reference.
- With Telegram off, incident, goal and heartbeat alerts leave no record, while workflow and external ones are recorded
  as skipped. This could be made consistent.

Max lines: 300
Status: approved
