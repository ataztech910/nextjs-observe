---
title: n8n
---

# n8n workflows

Your app hands work to n8n: an order goes to a webhook, a workflow reserves stock, sends the e-mail, updates the CRM.
When a workflow fails, the app's traces look fine, and the failure stays in n8n. Connect n8n to the observer and its
runs show up next to your traces: how many ran, how many failed, which step broke, and the trace of the request that
started the run.

## Before you start

- You are signed in as the observer's owner: the n8n settings are in **Settings**.
- In n8n, create an API key (**Settings → n8n API**) with the scopes `workflow:list`, `workflow:read`,
  `execution:list` and `execution:read`. The observer only reads; it never starts or changes a workflow.
- n8n saves the runs you want to see. A workflow that doesn't save its successful runs shows only its failures.

## Connect n8n

1. Open **Settings → Integrations** and select **Connect n8n**.
2. **Project ID**: the same ID as your app in the observer (`shop` here). The runs are filed under it.
3. **n8n instance URL**, such as `http://localhost:5678`, and the **n8n API key**.
4. **Import history**: the last day, 7 days or 30 days. The charts never reach further back than this.
5. Select **Test connection**. The observer checks the key and lists the workflows it can see.
6. Tick the workflows to monitor and select **Save connection**.

![Settings → Integrations: the n8n form after Test connection, with the workflow Order intake ticked, above the saved connection with 12 runs imported](/img/docs/settings-n8n.png)

The saved connection shows how many runs were imported, how many workflows are synced, the last sync and any error.
The observer then looks for new runs about every 30 seconds. It keeps the key in the owner database and never sends it
back to the browser: to change the connection, select **Edit connection**; the key field stays empty and means "keep
the saved key". A new instance URL needs its own key.

The observer copies the facts of each run (status, trigger, time, duration, steps), not the data that passed through
the steps. A run n8n didn't save can't be imported later.

## The Flows page

**Flows** in the sidebar shows every monitored workflow. The filters at the top (project, n8n instance, workflow,
status, and a period of 24 hours, 7 or 30 days) apply to everything below them:

- **Runs**, **Failures**, **Failure rate** (among the successful and failed runs) and **p95 duration**;
- **Runs over time**: failures in red on top of the other runs;
- **Workflows**: one row per workflow with its runs, failures, failure rate, p95 and last run. Select a workflow to
  see its runs;
- **Run history**: every run with its status, trigger and duration, newest first. A retry says which run it retries.

![Flows: 12 runs of Order intake, 4 of them failed, on the runs chart and in the Workflows table](/img/docs/flows.png)

## A run

Select a run number in **Run history** to open it.

![A failed run of Order intake: the graph with Reserve stock failed, the step timeline and the step details, with View trace at the top](/img/docs/flow-run.png)

- **Workflow graph**: the steps as they were when the run happened (*Workflow version at execution*), with the path the
  run took drawn solid. When n8n no longer has that version, the graph says *Current workflow layout* or shows only the
  *Recorded steps*.
- **Step timeline**: each step with its attempt, status and duration. The failed step is selected when the page opens.
- **Step details**: the selected step's type, attempt, start and duration. A failed step shows its error type when n8n
  returns one, never the message: **View error details in n8n** opens that in n8n, with your n8n account.

At the top: **Open in n8n** opens the run there, and **Investigate run** opens a chat draft with the run's facts for the
[AI agents](./ai-agents.md): you can edit it before you send it.

## From a run to its trace

**View trace** appears when the run carries the trace id of the request that started it. The observer reads it from
the run's custom data, under `trace_id` or `traceId`. Two steps make that happen:

1. The app sends its trace id with the call. In a route handler instrumented by next-observe:

   ```ts
   import { trace } from '@opentelemetry/api'

   await fetch(process.env.N8N_ORDER_WEBHOOK!, {
     method: 'POST',
     headers: { 'content-type': 'application/json' },
     body: JSON.stringify({ ...order, trace_id: trace.getActiveSpan()?.spanContext().traceId }),
   })
   ```

2. The workflow saves it: right after the trigger, add an **Execution Data** node that saves `trace_id` with the value
   `{{ $json.body.trace_id }}`. In a Code node, `$execution.customData.set('trace_id', …)` does the same.

Now a failed run leads to the request that started it, with its spans and errors. The trace is there as long as the
observer keeps it.

## Boards and alerts

- On a [board](./boards.md), ask the board chat for a workflow by name and project, such as "Graph failures in Order
  intake over the last 7 days". The block covers the part of the period that the instance's import history reaches.
- In **Alerts**, an **n8n workflow failed** rule sends a message when a run fails: choose the n8n instance and, if you
  like, one workflow. It reacts to failures that happen after you turn it on, and the message links to the run.
