# Docs: the MCP and Assistant skills pages

Asked: "так - так как сайт это документация то там нужно подробно все фичи и как их использовать со скриншотами"
(order agreed: flows and IoT, then MCP and Assistant skills)

## Why
An owner who uses Claude Code or Codex wants to ask the assistant about failed workflows without opening the observer:
how to create the key, which command connects the assistant, what it can read, and which skills to install. The facts
are only in the package README; the site has no page for them.

## Files
- `website/scripts/screenshots.mjs` — one more stand shot, `settings-mcp`: Connect an assistant opened, a read-only
  key created for the project `shop` and shown once, the endpoint and the key list with Revoke. The key belongs to the
  run's throwaway observer, which is deleted after the run. Skipped without the stand, like the other stand shots.
- `website/docs/mcp.md` — new: before you start, create a key, connect Claude Code / Codex / another Streamable HTTP
  client, what the assistant can read (the 5 tools, one project, redacted, links back), a hosted observer behind
  HTTPS, revoke and expiry.
- `website/docs/assistant-skills.md` — new: what a skill is, the 3 skills (what each does, which need MCP), how to
  install them for Claude Code and Codex, how to start one. No screenshot: a skill is a file for the assistant.
- `website/sidebars.ts` — `mcp`, `assistant-skills` in Integrations.
- `website/static/img/docs/settings-mcp.png` — new

## Out of scope
- Any change to the observer, the skills or the MCP server.
- Retaking the other shots.
- Scheduled checks, Playwright tests, Alerts (next step).

## Done when
- On the stand, `npm run screenshots -- settings-mcp` writes the PNG; `flows-stand down` leaves nothing behind.
- The MCP endpoint checked once on the stand with the created key: `tools/list` returns the 5 tools and
  `list_failed_runs` the 4 failed runs; a request without the key is refused.
- Without the stand, `npm run screenshots` still writes the 14 shots and says the 6 stand shots were skipped.
- Every statement on both pages is checked against the code.
- `npm run build` in `website/` passes; the pages checked in the browser, the image loads.

## Later
- Scheduled checks, Playwright tests, Alerts; Production, APM agent, Deploy, Reference.
- The UI → Overview: describe Recorded traffic.

Max lines: 220
Status: approved
