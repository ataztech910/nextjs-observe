# FLOW-10b: Flows screenshots and a section in the workflow guide

Status: approved
Max lines: 100

Asked: "да" to preparing the FLOW-10b spec after #213 (FLOW-10a) was merged.

## Why

FLOW-10 asks for user docs on connecting n8n and MQTT, the MCP setup and Flows screenshots. The README already
describes n8n, MQTT, MCP and the skills in text, but there is no picture of Flows anywhere. `docs/OBSERVER_WORKFLOWS.md`,
the user guide the plan links to, has sections for Alerts, Boards and Investigations, but nothing on Flows.

## Files
- `docs/screenshots/observer-flows.png` — new: Flows with the run chart, workflow totals and Run history
- `docs/screenshots/observer-flow-run.png` — new: a failed run: graph with **Device error**, step timeline, **View trace**
- `docs/screenshots/observer-mqtt.png` — new: the MQTT panel with topics, **Missed heartbeat** and **Open run**
- `docs/screenshots/observer-flow-alerts.png` — new: **n8n workflow failed** and **MQTT heartbeat missed** rules and Delivery history
- `docs/OBSERVER_WORKFLOWS.md` — a section "Monitor n8n workflows and MQTT devices" with the four pictures, linking to the README for details
- `packages/next-observer/README.md` — the Flows and run pictures in "Connect n8n to Observer"
- `packages/next-observer/package.json` — version 0.3.80, so the npm page shows the pictures
- `docs/specs/flows-monitoring.md` — FLOW-10 status, journal row

Screenshots: 1440×900, from the built package on the Mosquitto + n8n stand, test owner only. They are written by the
browser tool straight into `docs/screenshots` (PNG cannot be written with the editor tools). Existing pictures stay
untouched.

## Out of scope
- Code; rewriting README text; the two findings from FLOW-10a.

## Done when
- The four pictures open and show no keys, passwords or real accounts.
- Every image link in the README and the guide points at an existing file; the README uses raw.githubusercontent
  links on master like its other pictures.
- The scope check passes.
