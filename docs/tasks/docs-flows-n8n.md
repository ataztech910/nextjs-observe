# Docs site: the page "n8n" (connect, Flows, a run), with screenshots from a real n8n stand

Asked: "так как сайт это документация то там нужно подробно все фичи и как их использовать со скриншотами", then "не
забудь что у нас еще для флоу и иотов есть штуки". The owner chose: a real stand (Docker: n8n, later mosquitto), and
flows and IoT before the rest of the plan.

## Why
Workflow monitoring is documented only in the package README, with screenshots made by hand. The site has nothing on
it. The demo has no n8n, so the screenshots need a real n8n with real runs.

## Design
- `website/scripts/flows-stand.mjs`, run as `npm run flows-stand -- up` and `npm run flows-stand -- down`. `up`:
  - starts the container `nobs-test-n8n` (`n8nio/n8n:2.16.1`, pinned, on a free loopback port);
  - creates the n8n owner through n8n's own setup API, and an API key with the workflow and execution scopes;
  - creates and activates the workflow **Order intake**: Webhook → Execution Data (`event_id`, `trace_id`) →
    Code "Reserve stock", which fails with "Inventory service timeout" when the order says so;
  - writes the URL, the owner and the key to `observer-flows-stand/` in the OS temp folder, mode 600, never printed.
  - `down` removes the container and that folder.
  - Mosquitto joins the stand in the MQTT step.
- `website/scripts/screenshots.mjs`, when the stand is up:
  - sends orders to the workflow: eight succeed and four fail. Their `trace_id`s are demo traces of the observer, so
    a run links to a trace;
  - connects n8n in the observer as the owner does: Settings, project `shop`, the stand's URL and key, the workflow,
    7 days. It goes through the same settings API the form uses, then waits for the first import.
  - New shots:
    - `settings-n8n`: the connection form, filled in, after **Test connection**;
    - `flows`: the Flows page;
    - `flow-run`: a failed run with its graph, the failed step and **View trace**.
  - Without the stand the flow shots are skipped, with a line that says how to start it.
- `website/docs/n8n.md` (group "Integrations"), in four sections:
  - connect n8n: key scopes, test, workflows, import period, what is stored and what not, the sync every 30 s;
  - the Flows page: filters, run chart, totals, run history;
  - a run: graph, step timeline, attempts, **Open in n8n**, **Investigate run**, the link to the trace through
    `traceId`/`trace_id` in custom data;
  - n8n on boards and the "n8n workflow failed" alert, in short, with links to Boards; the full Alerts page comes
    later.
- `website/sidebars.ts`: a new group "Integrations" with the page.

## Files
- `website/scripts/flows-stand.mjs` — new: the stand
- `website/scripts/screenshots.mjs` — runs and the n8n connection when the stand is up; 3 shots
- `website/package.json` — script `flows-stand`
- `website/docs/n8n.md` — new
- `website/sidebars.ts` — the Integrations group
- `website/static/img/docs/settings-n8n.png` — new
- `website/static/img/docs/flows.png` — new
- `website/static/img/docs/flow-run.png` — new

## Out of scope
- MQTT (next step: mosquitto in the stand, heartbeats, Open run from an event to the n8n run), MCP, Assistant skills.
- The observer and its demo; the existing screenshots and pages.
- Containers not created by the stand (`observer-n8n-flow01`, `observer-mqtt-flow09`) are not touched.

## Done when
- `npm run flows-stand -- up` starts the stand on a clean machine with the image present. `npm run screenshots --
  settings-n8n flows flow-run` writes the 3 PNGs. `npm run flows-stand -- down` leaves no container and no folder.
- Without the stand, `npm run screenshots` still writes the other 14 shots and says the flow shots were skipped.
- Every statement on the page is checked against the code or the stand.
- `npm run build` in `website/` passes; the page checked in the browser, all images load.

## Later
- MQTT page with its shots; then MCP and Assistant skills; then Scheduled checks, Playwright tests, Alerts (including
  the n8n and heartbeat triggers).

Max lines: 380
Status: approved
