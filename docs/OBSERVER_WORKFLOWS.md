# Observer workflows

These screenshots use the built-in shop demo and local sample data. To explore the demo without connecting
a live application, start the collector with two scratch SQLite files.

```bash
npx next-observer@0.3.60 collector --demo \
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
selected application across Overview, Goals and Semantic, and a shared link can specify its own application.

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
you want a text reply first.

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
