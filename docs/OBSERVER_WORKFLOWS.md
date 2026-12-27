# Observer workflows

## Start Observer and create the owner

Run `npx next-observer` to start the standalone application. On an interactive local start it opens
the setup form in your browser. You can also visit `http://127.0.0.1:4318`. The app stores its
local data under `~/.next-observer` by default. Set `OBSERVE_DATA_DIR` to choose another location.

1. Enter your email and choose a password with at least twelve characters, an uppercase letter
   and a number. The rules update as you type. The color bar estimates strength on your device.
   Use the eye button to show or hide what you entered.
2. Select **Create owner**. This account is used for later sign-ins.

![Owner creation with password rules, a strength meter and the show password button](screenshots/observer-owner-setup.png)

### Run on an HTTPS server

Set `OBSERVE_PUBLIC_URL` to the external HTTPS origin and set `OBSERVE_API_KEY` for telemetry.
For `next-observer start` behind a reverse proxy on the same host, preserve the public Host and
set `X-Forwarded-Proto: https`. Open the HTTPS address and complete the same owner form. Access
to the site is best kept private until the owner is created. For a service started directly with
`collector`, the one-time setup link appears in the startup output. The link opens the owner form
and is valid until the owner is created or the service restarts.

### Activate a free installation

1. On **Activate your free copy**, select **Send me a free key**.
2. In the email, select **Copy activation key**. On the browser page, select **Copy key**. You can
   also select and copy the key shown in the email.
3. Return to the Observer tab, paste into **Activation key**, and select **Activate**.

![Observer's activation screen after requesting a free key](screenshots/observer-activation.png)

![Example of the branded Observer activation email with the copy link](screenshots/observer-activation-email.png)

![Browser copy page after copying a sample activation key](screenshots/observer-copy-activation-key.png)

Standalone Observer uses the hosted issuer by default. The key is bound to the installation and
owner email. Activation and subsequent sign-ins verify the saved key locally. A configured
self-hosted issuer can send its own plain-text activation message.

## Choose a telemetry backend

| Configuration | Traces | Metrics |
| --- | --- | --- |
| Local standalone defaults | SQLite | In memory |
| `OBSERVE_STORAGE=postgres`, `OBSERVE_DATABASE_URL` | PostgreSQL, including Supabase Postgres | PostgreSQL |
| `OBSERVE_TELEMETRY_STORAGE=postgres`, `OBSERVE_TELEMETRY_DATABASE_URL` | PostgreSQL, telemetry only | PostgreSQL |

Supabase can use the Session pooler on an IPv4-only host. Use TLS with certificate verification, and keep the
connection URL in the service's secret environment.
[PostgreSQL setup](../packages/next-observer/README.md#use-your-own-postgresql) covers the layers, retention and
migration from a SQLite trace snapshot.

Owner accounts, sign-in sessions and activation stay in the owner SQLite file, or in PostgreSQL with
`OBSERVE_STORAGE=postgres` (or `OBSERVE_AUTH_STORAGE=postgres`). Settings stay in the owner SQLite file. Boards and their
chat history use the trace SQLite path, synthetic test configuration uses that path's sidecar file,
and recorded sessions, goals, feedback and tasks use the semantic SQLite file. The external
telemetry backends leave those paths in use. Supabase Auth is not currently an Observer login provider.

## Try the workflows with sample data

The following screenshots use the built-in shop demo and local sample data. To explore them without
connecting a live application, start the collector with two scratch SQLite files.

```bash
npx next-observer collector --demo \
  --trace-db ./observer-demo-traces.sqlite \
  --semantic-db ./observer-demo-sessions.sqlite
```

Open `http://127.0.0.1:4318`. The demo records sample visits, goals, request traces and a checkout
regression. It runs with the mock investigation model by default. To create and edit boards by chat,
configure a model and use `OBSERVE_AI=real`. To upload and run your own Playwright tests,
[start Observer with a Playwright runner](OBSERVER_PLAYWRIGHT_RUNNER.md).

## See recorded traffic on Overview

Use **Service or application** to select the project. Choose a preset such as **30d**, **90d** or **1y**,
or open **Dates** for a particular calendar day or range. The selection applies to **Recorded traffic**
and the request charts. Switch **Activity over time** between **Sessions** and **Unique browsers** to
compare the selected period with the preceding one.

A session is a recorded visit. A unique browser is counted by browser ID, so a returning browser can
have several sessions. Sessions missing a browser ID still count as sessions. The browser remembers the
selected application across Overview, Goals and Semantic, and a shared link can specify its own application. Different sites can report to the same Observer with distinct application IDs. Use those IDs
when filtering recorded traffic or building a comparison board.

![Overview with the date picker, recorded sessions, unique browsers and the activity chart](screenshots/observer-recorded-traffic.png)

## Inspect a session and create a goal

Open **Semantic**, choose an application and select a session. The timeline groups the recorded page changes,
actions, prompts, replies, renders and errors. Select a checkpoint for its details. **Replay** opens it in
the connected application when that application has replay configured. A linked trace shows the server work
recorded for that checkpoint.

Choose **Create goal on a board** for context from the full session, or **Use this event for a goal** to
focus on a particular event. Choose an existing board or **New board**, then **Open board chat**. The chat
opens with an editable draft. Describe the behavior you want to count and send it. The builder reuses a
matching goal for the selected application or creates one from the recorded routes and event types. The
session supplies the example. The goal counts matching visits across that application.

![A selected cart action and the board picker for creating a goal](screenshots/observer-session-to-goal.png)

## Read funnel drop-off and compare it with traces

Open **Goals** for conversions by application. A funnel counts visits that complete two to five steps in
order during the same visit. Each row gives the visit count, conversion from the previous step, drop-off and
typical time between steps. Open a dropped visit from the funnel or a matching visit from the goal's visit
list to see its session.

![A checkout funnel with visits, step conversion and drop-off](screenshots/observer-goal-funnel.png)

Scroll to **Next to the traces** to compare conversion by app version with request p95 and failure rate.
The report groups visits by whether they encountered an error before converting, and it includes a group for
visits without trace data. A funnel also compares common failures and slow operations around each drop-off.
Use those differences to choose traces to investigate. A correlation identifies where to look for evidence
of the cause. The report needs checkpoints with trace IDs and matching spans within retention.

![Goal conversion next to request latency, failures and funnel drop-off traces](screenshots/observer-goal-traces.png)

## Create, edit and pin boards

Use the blue board chat to request live charts, goal numbers, funnel steps or trace comparisons. For example,
ask for a seven-day view of paid conversion and checkout errors. Ask for recommendations without editing if
you want a text reply first. To compare applications, name both in the request and use the same time window
and metric. The board can render each application's goal in its own block.

Use the pencil beside the title to rename a board. On desktop choose **Edit layout** and drag a block by its
grip, or select a block and resize it from the bottom-right handle. Neighbors move when a block needs space.
Changes save as you finish each move. Use **Done** to return to the ordinary view.

**Add to Overview** puts the board next to the standard dashboard. Overview can show up to ten boards as
tabs, stacked sections, or sections that start collapsed.

![A board in layout editing mode with goal blocks, a chart and trace comparisons](screenshots/observer-board-edit.png)

## Investigate a regression

Open **Investigations** from the sidebar, or use **Investigate** on a trace. The red workspace includes
investigation history and the evidence cards for the selected conversation. Ask which version introduced
an error or where a request spends its time. Pin a card to a board, or copy a prompt with the measured
evidence for a coding agent.

The **Traces** list can filter traffic to real visits or Observer check runs. Use **Older** and **Newer**
to move through the results for the current filters.

![The Investigations workspace with a demo question, history and trace evidence](screenshots/observer-investigations.png)

## Configure AI and track usage

In **Settings → AI models**, choose a provider. For Gemini, Anthropic or OpenAI, enter or reuse an
API key and select a model from the list. You can also enter a model ID manually. Check the suggested
rates against your account before saving. Observer uses these rates to estimate costs for future calls.

**Usage & Costs** appears in the sidebar when a real model is active. Use **Investigations** and
**Boards** to see how much each workspace uses. Select **Applications** and an application to see
usage reported by a connected project. Predictboard Studio reports new turns after saving the reply.
Open a linked trace to inspect a request when trace data is available. Token counts and costs depend
on the provider metadata and the rates supplied by Observer or the connected application.
See [how to report usage from another application](../packages/next-observer/README.md#models-for-the-ai-agents).

![Usage & Costs filtered to Predictboard Studio with sample token counts and an estimated cost](screenshots/observer-application-usage.png)

## Configure alert rules and check Telegram delivery

1. Open **Alerts** as the owner. In **Telegram**, save the bot token and chat ID, then enable notifications.
   **Send test notification** sends a real message to that destination.
2. In **Alert rules**, select **Add rule**. Choose an incident, goal threshold or external event.
   For an incident, choose a service from recorded traces, use **All services**, or enter the trace's
   service name manually. For a goal, choose the application, metric, rolling window and threshold.
   For external events, enter the application ID reported by the sender.
3. Save the rule. Use **Edit**, **Pause** or **Delete** to manage it. Check **Delivery history** for the
   matching rule and delivery status. An unconfirmed entry means Observer could not verify the outcome.

![Alerts with incident filters and the Telegram destination form](screenshots/observer-alert-rules.png)

The registration demo can send external events with the application ID `predictboard-registration-demo`.
Use an external rule for that ID when you want demo notifications in the same Observer as live traffic.
See the [Telegram and external event setup](../packages/next-observer/README.md#telegram-alerts).

## Monitor n8n workflows and MQTT devices

1. Open **Settings → Integrations → Connect n8n** as the owner. Enter the project ID, the instance URL and an
   API key with read access to workflows and executions, select **Test connection**, then choose the workflows.
2. Open **Flows**. Filter by project, instance, workflow, status and period to see runs, failures and p95.
   **Run history** lists each run; a run ID opens its graph and step timeline.

![Flows with run totals, the runs chart and a monitored n8n workflow](screenshots/observer-flows.png)

3. On a failed run, the graph shows the branch that ran and the failed step. Select a step for its attempts and
   timing. **View trace** appears when the run's custom data carries a `trace_id` Observer has recorded;
   **Investigate run** opens a draft in Investigations, **Open in n8n** opens the execution there.

![A failed run with the Device error step selected and the View trace action](screenshots/observer-flow-run.png)

4. To watch devices, select **Connect MQTT** in the same section. After **Test connection**, Observer stays
   subscribed and lists the last message per topic. Set **Expected every** for a filter to flag silent devices
   with **Missed heartbeat**. **Open run** opens the n8n run whose custom data has the message's `event_id`.

![The MQTT panel with a topic that missed its heartbeat and Open run next to each event_id](screenshots/observer-mqtt.png)

5. In **Alerts**, add an **n8n workflow failed** or an **MQTT heartbeat missed** rule. Each failure or silence
   sends one Telegram message with a link back to the run or to the MQTT panel.

![Alert rules for a failed workflow and silent devices, with both deliveries in Delivery history](screenshots/observer-flow-alerts.png)

To let an assistant such as Claude Code read the same data, create a project key in **Settings → Integrations →
Connect an assistant** and add the two skills shipped with the package. See
[n8n](../packages/next-observer/README.md#connect-n8n-to-observer),
[MQTT](../packages/next-observer/README.md#connect-an-mqtt-broker) and
[assistant](../packages/next-observer/README.md#connect-an-assistant-to-workflow-monitoring) setup in the README.

## Turn product feedback into a development task

Start with feedback recorded from the product alongside its checkpoint. In **Semantic → Product feedback**,
review the issue and the expected behavior, then approve and consolidate related feedback from the same
application. In **Tasks**, review and approve the draft. The approved task has its evidence, a copyable
coding prompt and JSON and Markdown exports.

An installation can also configure a task worker for the selected application. **Run with Kitana**
queues a local implementation using a configured coding CLI and an isolated Git worktree. **Create issue**
queues a GitHub issue when the repository and an authenticated GitHub CLI are configured. These actions
are available on approved tasks when the matching workflow is enabled.

![An approved feedback task with its coding prompt and configured worker actions](screenshots/observer-feedback-task.png)

## Manage synthetic tests

Open **Synthetic tests** to see HTTP and Playwright check history. Use **Import tests** to import a JSON
definition, choose a deployed Playwright spec from the project, or upload a standalone TypeScript spec
when the isolated runner is configured. Uploads with the same name get a suffix such as
`checkout-2.spec.ts`.

Use **Run now** for a manual check and edit the five-field UTC cron to set recurring runs. You can pause,
resume or remove a test from the schedule. The [runner setup guide](OBSERVER_PLAYWRIGHT_RUNNER.md)
covers the Linux systemd installation, test files, and the Docker option.
