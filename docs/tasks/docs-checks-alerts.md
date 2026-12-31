# Docs: the Scheduled checks page, with screenshots of real check runs

Asked: "так - так как сайт это документация то там нужно подробно все фичи и как их использовать со скриншотами"
(order agreed: then Scheduled checks, Playwright tests, Alerts). Step 1 of 3: Scheduled checks. Playwright tests and
Alerts are the next two steps.

## Why
A developer wants the observer to ask the app on a timer: is it up, fast enough, does it still refuse what it must.
The site has no page on `observe.checks.ts`, the Synthetic tests page, importing a test in the UI, or what happens when
a check keeps failing. The facts are only in the package README, and the UI management (import, schedule, pause,
delete) isn't described anywhere.

## Files
- `website/scripts/screenshots.mjs` — when a checks shot is chosen: starts a small local "shop" app (node http, free
  port) that answers `/`, `/api/products`, `/api/orders` (401), `POST /api/checkout` (400 on a bad quantity) and
  `/api/inventory` (503), and reports a server span per request to the observer with the request's `traceparent`, as
  an app with next-observe does; writes `observe.checks.mjs` (5 checks, every 5 s) into the run's temp folder, which
  becomes the observer's working directory, with `OBSERVE_APP_URL` at the app; imports one more test through
  the UI's API with a cron schedule. Shots: `checks` (the Synthetic tests page with passing and failing checks and
  their bars), `check-import` (the Import tests form with a JSON definition and a cron), `check-trace` (the trace of a
  failed check run, marked "check run"). The app is stopped with the observer.
- `website/docs/scheduled-checks.md` — new: the file and its fields, where paths go (`OBSERVE_APP_URL`), the
  Synthetic tests page (state, last answer, bars, trace link, Run now, Investigate), importing a test in the UI and
  its schedule / pause / delete, when the AI agents step in (2 in a row, 3 of 10, one anomaly for a down app, 5 min
  quiet, the budget).
- `website/sidebars.ts` — `scheduled-checks` in Observer; the Observer group in the design's order (… Your own
  specialists, Scheduled checks, Boards: Boards was before AI agents).
- `website/static/img/docs/checks.png` — new
- `website/static/img/docs/check-import.png` — new
- `website/static/img/docs/check-trace.png` — new

## Out of scope
- Playwright tests (step 2) and Alerts (step 3).
- Any change to the observer; retaking the other shots.

## Done when
- `npm run screenshots -- checks check-import check-trace` writes the 3 PNGs and leaves no observer, no app process
  and no temp folder.
- Without a checks shot, `npm run screenshots` writes the other 14 shots as before (no app, no checks file).
- Every statement on the page is checked against the code.
- `npm run build` in `website/` passes; the page checked in the browser, all images load.

## Later
- Playwright tests page (step 2), Alerts page (step 3); Production, APM agent, Deploy, Reference.
- The UI → Overview: describe Recorded traffic.

Max lines: 300
Status: approved
