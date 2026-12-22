# FLOW-08: two assistant skills for flow monitoring, checked in a real MCP client

Asked: "FLOW-08" — from `docs/specs/flows-monitoring.md`: "Первый скилл проводит через подключение и проверку
импорта. Второй находит сбой, сравнивает его с успешным запуском и возвращает ссылки на доказательства. Оба сценария
проверены в поддерживаемом MCP-клиенте."

## Why

An owner connects an external assistant (Claude Code, Codex) to Observer's MCP from FLOW-07. Without guidance the
assistant does not know the order of the tools, invents causes, or answers without links. Two skills give it the two
scenarios from the plan. The second one needs the last successful run to compare with, and MCP today returns only
failed runs, so MCP gets one more read-only tool.

## Files
- `packages/next-observer/src/mcp/server.ts` — new read-only tool `list_runs` (status filter: success, failed, running, waiting, canceled), the same shape as `list_failed_runs`; `check_connection` also returns `settingsUrl` (Settings → Integrations) so an assistant can send the owner there when nothing is connected
- `packages/next-observer/test/flows-mcp.test.ts` — `list_runs` returns only the asked status and only the authorized project; `settingsUrl` is present
- `packages/next-observer/skills/connect-flow-monitoring/SKILL.md` — new: check access → no source: send to Settings → sources and selected flows → import status → no runs yet: how to make a first control run in n8n
- `packages/next-observer/skills/investigate-failed-flow/SKILL.md` — new: find the failure by flow and period → open the failed step → compare with the last successful run of the same flow → answer with facts only and links to the runs, the step and the trace
- `packages/next-observer/package.json` — ship `skills/` in the package; version 0.3.73
- `packages/next-observer/README.md` — where the skills are and how to install them for Claude Code and Codex; `list_runs` in the MCP paragraph
- `docs/specs/flows-monitoring.md` — FLOW-08 status and journal entry

## Out of scope
- Write actions over MCP (connecting n8n, saving settings or alerts stay in the owner UI).
- Changes to the existing four MCP tools beyond the added `settingsUrl` field.
- MCP prompts/resources, UI changes, FLOW-09 (MQTT).

## Done when
- `npm test` and `npm run typecheck` in `packages/next-observer` pass; the new tests fail when the status filter or the
  project check in `list_runs` is removed (mutation check).
- On the packed package with the real n8n test stand (`observer-n8n-flow01`): Claude Code, connected to the local
  Observer MCP with a project key and given each skill, runs both scenarios — one `claude -p` run per skill, stopped in
  the same command. The answer of the second contains a run link, the failed step and the comparison with a successful
  run, all matching what the Observer UI shows.

## Later
- Ship the skills from the Observer UI ("Connect an assistant" shows the install command).
- A skill for latency regressions (p95) once MCP exposes stats.

Max lines: 300
Status: approved
