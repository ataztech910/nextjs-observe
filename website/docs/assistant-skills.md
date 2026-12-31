---
title: Assistant skills
---

# Assistant skills

A skill is a short instruction file that tells your coding assistant how to do one job well: which steps, in which
order, what to check, how to answer. next-observer ships three [Agent Skills](https://agentskills.io) for Claude Code,
Codex and other assistants that read them.

| Skill | What the assistant does | Needs |
|---|---|---|
| **instrument-next-app** | adds the observer to your Next.js app | nothing |
| **connect-flow-monitoring** | walks you through connecting n8n and checks the first import | [MCP](./mcp.md) |
| **investigate-failed-flow** | explains a failed n8n run from the evidence, with links | [MCP](./mcp.md) |

## Install them

The skills are in the `skills/` folder of the next-observer package. Copy them into your assistant's skills folder:
`~/.claude/skills/` for Claude Code, `~/.codex/skills/` for Codex.

```bash
npm pack next-observer && tar -xzf next-observer-*.tgz package/skills
cp -R package/skills/* ~/.claude/skills/
```

The assistant picks a skill when your request matches its description, such as "add Observer to this app" or "why did
Order intake fail?". In Claude Code you can also start one by name: `/investigate-failed-flow`.

## instrument-next-app

For a Next.js 16 app with the App Router. The assistant asks before each change that isn't `init`'s own, and changes
only the lines a step needs:

1. Checks the app: Next.js 16, the App Router, Node.js 22.18 or newer, the package manager. Anything else: it stops
   and asks.
2. Runs `npx next-observer init --proxy` and follows every line of its report that says `manual`.
3. Marks the server code behind the important pages with `'use observe'`.
4. Records visits (semantic sessions, which [goals](./goals-and-funnels.md) count) and the actions you name, such as `add-to-cart` or
   `purchase`.
5. Adds a trace and a semantic database to the `observe` script, and `.observe/` to `.gitignore`.
6. Proposes goals and a funnel with exact conditions; you create them on the **Goals** page.
7. Asks you to run `npm run observe` and click through the site, then checks that traces, errors, visits and goals
   arrive, and reports the files it changed.

## connect-flow-monitoring

Needs the assistant [connected to the observer's MCP](./mcp.md). The assistant:

1. Checks its access. Without a valid key it tells you where to create one.
2. With no n8n connected, walks you through **Settings → Integrations → Connect n8n**: the URL, an n8n API key with
   the four scopes, the project of its key, the workflows and the import history. It never asks for the n8n key in
   the chat: you enter it in the observer.
3. Reads the import status: a sync error, a first import still running, the last sync, the runs stored.
4. With no runs yet, suggests one control run in n8n and checks that n8n saves its runs, then confirms the run.
5. Sums up: the source and project, the workflows, the imported runs, the last sync, and what is still missing.

## investigate-failed-flow

Needs the assistant [connected to the observer's MCP](./mcp.md). Ask "why did Order intake fail?" and the assistant:

1. Finds the workflow and the period (1, 7 or 30 days; 7 by default).
2. Finds the newest failed run and opens it: the failed step, its error type and attempt, the trigger, the linked
   trace.
3. Opens the last successful run and compares what both show: which steps ran, how long the failed step took there,
   whether the failure was a retry.
4. Answers in a few lines, each with its link: the failed run, the failed step, the last success and the difference,
   the trace.

Every statement comes from a tool result. The assistant gets the error **type**, not the message: when the evidence
doesn't say why, it says so, and may suggest a next check, marked as a suggestion.
