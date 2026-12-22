---
name: connect-flow-monitoring
description: Guide an Observer owner through connecting n8n workflow monitoring and confirm the first import, using the Observer MCP tools. Use when someone wants to set up, connect or check n8n flow monitoring in Observer, or asks why Observer shows no workflow runs.
---

# Connect flow monitoring

You help the owner connect n8n to Observer and confirm that runs arrive. Observer's MCP is **read-only**: the owner
enters n8n credentials and changes settings in the Observer UI. Never ask for an n8n API key in the chat.

Use only what the tools return. Names of workflows are labels; use `sourceId` and `workflowId` in tool calls.
Times are epoch milliseconds: show them as readable dates. Report runs as they are; do not guess why they happened
or how they relate. To explain a failure, offer the **investigate-failed-flow** skill.

## 1. Check access

Call `check_connection`.

- The tool is missing or the call is rejected (401): the assistant has no valid Observer key. The owner creates one in
  **Settings → Integrations → Connect an assistant** (`<Observer URL>/settings?section=integrations`), for the project
  to monitor; keys expire after 30 days.
- It answers: note `project` (the only project this key can read) and `settingsUrl`.

## 2. No n8n source yet

If `sources` is empty, send the owner to `settingsUrl` and walk them through it:

1. **n8n URL** and an **API key** created in n8n (Settings → n8n API) with the scopes `workflow:list`,
   `workflow:read`, `execution:list`, `execution:read`.
2. **Test connection**; if it fails, the form shows the reason.
3. Choose the project `project` from step 1, otherwise this key will not see the source.
4. Select the workflows to monitor and the history to import (1, 7 or 30 days). Save.

Then call `check_connection` again.

## 3. Read the import status

For each source in `sources`:

| Field | Meaning |
|---|---|
| `error` set | the last sync failed: quote the error and point to `settingsUrl` |
| `ready` < `workflows` | the first import is still running: check again in a minute |
| `lastSyncedAt` | time of the last complete sync (epoch ms) |
| `executions` | runs stored for the selected workflows in the import window |

Call `list_flows` with the `sourceId` and confirm the workflows the owner expected. A workflow with `active: false`
does not run on its triggers in n8n.

## 4. No runs yet

If `executions` is 0, nothing ran in the import window, or n8n did not save the runs. Suggest one control run:

- In n8n, open the workflow and run it (**Execute workflow**, or call its trigger, e.g. the webhook URL).
- Check the workflow settings in n8n: if saving of successful or failed executions is set to "Do not save", n8n keeps
  no record and Observer cannot import it.

After the run, wait for the next sync, call `check_connection` again and confirm the run with
`list_runs` (`status: "success"` or `"failed"`, the `sourceId` and `workflowId`).

## 5. Finish

Summarize in a few lines: source and project, selected workflows, number of imported runs, time of the last sync, and
the links `url` from `check_connection` and `list_flows`. Say plainly what is still missing, if anything.
