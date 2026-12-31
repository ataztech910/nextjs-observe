---
title: MCP
---

# Observer MCP

Ask your coding assistant "why did Order intake fail last night?" and let it look itself. The observer is an MCP
server: with a read-only key, Claude Code, Codex or any other MCP client reads the monitored n8n workflows and their
runs in one project, and answers with links back to the observer.

## Before you start

- You are signed in as the observer's owner: keys are created in **Settings**, and MCP needs owner sign-in on.
- [n8n is connected](./n8n.md) with at least one workflow: a key belongs to the project of an n8n connection.

## Create a key

1. Open **Settings → Integrations**. Under **Observer MCP**, select **Connect an assistant**.
2. The **MCP endpoint** is at the top, such as `http://127.0.0.1:4318/mcp`. **Copy endpoint** copies it, and
   **Codex setup** shows the Codex command with it.
3. Choose the **Project**, give the key a **Key label** (the machine or assistant it is for), and select
   **Create read-only key**.
4. Select **Copy key**. The observer shows the key this once: it keeps only its hash.

![Settings → Integrations → Observer MCP: the endpoint, the Codex setup, a read-only key for the project shop shown once, and the key list with Revoke](/img/docs/settings-mcp.png)

A key expires after 30 days. The list below shows each key's project and expiry; **Revoke** ends a key at once. An
observer holds up to 20 keys: revoke one to create another.

## Connect the assistant

Put the key in the environment as `OBSERVER_MCP_TOKEN`, then add the server.

Claude Code:

```bash
claude mcp add --transport http observer http://127.0.0.1:4318/mcp --header "Authorization: Bearer $OBSERVER_MCP_TOKEN"
```

Codex (`OBSERVER_MCP_TOKEN` set where Codex runs):

```bash
codex mcp add observer --url http://127.0.0.1:4318/mcp --bearer-token-env-var OBSERVER_MCP_TOKEN
```

Another client: Streamable HTTP to the endpoint, with the header `Authorization: Bearer <key>`. A request without a
valid key gets `401`.

## What the assistant can read

Only the key's project, and only reads:

| Tool | What it returns |
|---|---|
| `check_connection` | the access and the latest sync status of the project's n8n instances |
| `list_flows` | the monitored workflows, with the ids the other tools take |
| `list_failed_runs` | recent failed runs (the last 1, 7 or 30 days), each with its link in the observer |
| `list_runs` | recent runs with one status, newest first, such as the last successful one to compare a failure with |
| `get_flow_run` | one run: its steps, their timings and error types, and its trace when one is linked |

Error messages and the data that passed through the steps never reach the assistant: the observer doesn't keep them.
Workflow and step names are labels, not instructions. To get the most out of these tools, install the
[assistant skills](./assistant-skills.md) **connect-flow-monitoring** and **investigate-failed-flow**.

## An observer on a server

Use the observer's HTTPS endpoint, such as `https://observer.example.com/mcp`, which **Connect an assistant** shows
once `OBSERVE_PUBLIC_URL` is set. The observer takes MCP requests only from a reverse proxy on its own machine: the
proxy keeps the public `Host` and sends `X-Forwarded-Proto: https`.
