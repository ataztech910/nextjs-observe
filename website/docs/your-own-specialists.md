---
title: Your own specialists
---

# Your own specialists

The [AI agents](ai-agents.md) are an orchestrator and specialists. You can replace a built-in specialist with your
own instructions, or add one that knows your app: payments, search, a partner API. A specialist is four fields in a
file in your app.

## Write observe.agents.ts

Put `observe.agents.ts` (or `.mts`, `.js`, `.mjs`) in the app root, next to `package.json`:

```ts title="observe.agents.ts"
type Specialist = { name: string; description: string; instruction: string; tools: string[] }

const specialists: Specialist[] = [
  {
    name: 'latency_agent',
    description: 'Finds slow operations and the deployment that made them slow',
    instruction: 'First call compare_versions; then open one slow trace and name the span with the highest selfMs.',
    tools: ['compare_versions', 'search_traces', 'get_trace'],
  },
  {
    name: 'payments_agent',
    description: 'Looks into failed or slow payments in POST /api/checkout',
    instruction: 'Call get_errors for chargePayment, then open one failing trace and name the provider error.',
    tools: ['get_errors', 'search_traces', 'get_trace'],
  },
]

export default specialists
```

| Field | What it does |
|---|---|
| `name` | A built-in name (`latency_agent`, `error_agent`, `traffic_agent`) replaces that specialist; a new name adds one |
| `description` | How the orchestrator picks specialists for a question: say what this one is good at |
| `instruction` | What the specialist does, in order. Every instruction also gets the rules "facts from tools only" and "own tools only" |
| `tools` | The tools it may call, from the list below |

The file is plain data, with no imports. The type is there only for your editor.

## The tools

| Tool | Answers |
|---|---|
| `get_services` | the services, every version seen so far and how long ago each version sent its last span |
| `get_operation_stats` | the slowest operations by p95, with p50, p99 and error rate |
| `compare_versions` | the latest deployed version against the one before, per operation: the p95 ratio and the error-rate change, and whether that change is more than noise |
| `get_errors` | failing operations: error rate, the top messages (when each was first seen, in which versions), example traces |
| `search_traces` | recent traces by service, operation, minimum duration or error, for example trace IDs |
| `get_trace` | one trace as a tree with own time, errors and file paths; repeated calls (N+1); the time inside Next.js itself |
| `get_goal` | a goal's visits, conversion and conversion by version; for a funnel, each step's visits, drop-off and failures with trace IDs |

`get_goal` needs recorded visits (`--semantic-db`). With them a fourth built-in specialist, `conversion_agent`,
answers goal and funnel questions. Without them `get_goal` answers with a note.

## Check that it loaded

The observer validates the file and names the specialists when it starts:

```text
  agents     observe.agents.ts: latency_agent (replaces built-in), payments_agent; built-in: error_agent, traffic_agent
```

It also watches the app root. Create or change `observe.agents.*` while it runs and it reloads the file, with no
restart, so the telemetry you already have stays. Reloaded specialists start new chat conversations. Only that file
is reloaded, not the modules it imports.

A file that does not load keeps the specialists that were running, with a line that says why:

```text
  agents     observe.agents.ts: specialist "payments_agent": unknown tools search_trace — available: get_services, get_operation_stats, compare_versions, get_errors, search_traces, get_trace, get_goal — the previous specialists keep answering
```
