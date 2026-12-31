# Docs: the MQTT page, with screenshots from a local broker

Asked: "ага не забудь что у нас еще для флоу и иотов есть штуки" (flows and IoT first, on a real stand)

## Why
A reader with devices that publish to MQTT wants to know how to connect the broker to the observer, what the topic
table shows, how to catch a device that went silent, and how a device message leads to the n8n run and the trace it
started. The site has no MQTT page yet; the facts are only in the package README.

## Files
- `website/scripts/flows-stand.mjs` — `up` also starts mosquitto 2.1.4 (`nobs-test-mosquitto`, image
  `eclipse-mosquitto:2.1.4-alpine`, free loopback port) with a user `devices` and a random password (hashed in node,
  copied into the container, never on a command line); a second listener inside the container only, without a
  password, for publishing with `mosquitto_pub`. `stand.json` gets the broker URL, user and password (mode 600).
  `down` removes both containers.
- `website/scripts/screenshots.mjs` — with the stand up: publishes a retained message, connects MQTT through the
  settings API (project `shop`; filters `devices/+/events` and `devices/freezer-2/heartbeat`, each expected every
  1 minute), and takes two shots at the end of the run, once a heartbeat is missed:
  `mqtt-connect` (the form after Test connection, with Expected every per filter) and `settings-mqtt` (the connection:
  Connected, a missed heartbeat, a retained topic, a live message with the `event_id` of a failed order and Open run).
  Without the stand both are skipped, as the flow shots are.
- `website/docs/mqtt.md` — new: before you start, connect a broker, the topic table (what is kept, Retained),
  heartbeats (Expected every, Missed heartbeat, counted from subscribe), Open run → n8n run → trace (the `event_id`
  in an Execution Data node, 10 runs within 10 minutes), the alert rule in short.
- `website/sidebars.ts` — `mqtt` in Integrations, after n8n.
- `website/static/img/docs/mqtt-connect.png` — new
- `website/static/img/docs/settings-mqtt.png` — new

## Out of scope
- MCP and Assistant skills pages (next step), the Alerts page.
- Retaking the other 17 shots.
- Any change to the observer.

## Done when
- `npm run flows-stand -- up` starts both containers; `npm run screenshots -- settings-mqtt mqtt-connect` writes the
  2 PNGs; `npm run flows-stand -- down` leaves no container and no folder.
- Open run on the shot's live message opens the failed n8n run (checked once in the browser on the stand).
- Without the stand, `npm run screenshots` still writes the 14 shots and says the 5 stand shots were skipped.
- Every statement on the page is checked against the code or the stand.
- `npm run build` in `website/` passes; the page checked in the browser, all images load.

## Later
- MCP, Assistant skills; Scheduled checks, Playwright tests, Alerts; Production, APM agent, Deploy, Reference.
- The UI → Overview: describe Recorded traffic.

Max lines: 260
Status: approved
