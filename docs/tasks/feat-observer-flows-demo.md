# FLOW-10a: run the flows demo end to end on the published package

Status: approved
Max lines: 80

Asked: "да" to the FLOW-10 spec. Answers: split into 10a (demo) and 10b (docs and screenshots); Telegram through a test
transport; steps 4 and 5 with real models, bounded; the failing step stays the stand's IF → Stop and Error.

## Why

FLOW-10 closes the flows plan with the demo in `docs/specs/flows-monitoring.md` → "Проверка демо". Each part was
checked in its own step, but never as one chain on the published package: device message → failed run → alert →
run, step and trace → assistant → board.

## How it runs (nothing in the repo changes except the results)

One Node script in the scratchpad runs `next-observer@0.3.79` from npm on the stand, and stops everything in `finally`:
- Observer from the package's `dist` with an owner, a test Telegram transport, and the board chat on a real model. The
  Gemini test key turned out to be invalid; by the owner's choice the model is Kitana on their Claude CLI;
- the n8n source (project `shop`, MQTT workflow) and the MQTT connection in the same project;
- a trace over OTLP, then a device message with `event_id`, `trace_id` and `fail: true`.

Steps checked, as in the plan:
1. The successful and the failed run are in Flows (history and the run API).
2. The device message gives a failed run; the failing step is **Device error** (Stop and Error, not an API call).
3. One captured Telegram message links to the run; the run shows the failed step and **View trace**.
4. One bounded `claude -p` run with the MCP config and the package's skills, asked "Почему последний запуск упал?":
   the answer names the run and the step, links the run, and matches the `tool_result` items.
5. The board chat builds a block with this workflow's failures for the period; its number equals the failures in
   Run history for the same period.

## Files
- `docs/specs/flows-monitoring.md` — a "Результаты FLOW-10a" section, the FLOW-10 status and a journal row

## Out of scope
- Any code, README or screenshots (FLOW-10b). Fixes for problems the demo finds: they become their own tasks.
- A real Telegram bot; an API call step in the stand workflow.

## Done when
- The script ran once with all five steps checked, the result recorded with run IDs and the facts the assistant used.
- Nothing of mine is left listening; no secrets in the output or the doc.
