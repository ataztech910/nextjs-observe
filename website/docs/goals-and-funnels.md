---
title: Goals and funnels
---

# Goals and funnels

A goal counts the recorded visits that reached something that matters to you: a page, an action, or a series of steps
in order. Next to each goal the observer puts what the server did during those visits, so you can tell whether a
slow or failing request cost you conversions.

Goals are counted over the visits your app records with next-observe's
[semantic sessions](https://github.com/ataztech910/nextjs-observe/tree/master/packages/next-observe#semantic-sessions):
the pages a visitor saw and the actions they took. Without recorded visits the Goals page says so and offers nothing
to count.

The screenshots show the demo data: 360 visits of a shop and four goals. Start the same data on your machine with:

```bash
npx next-observer collector --demo --trace-db ./demo-traces.sqlite --semantic-db ./demo-sessions.sqlite
```

## The goals of an application

**Which goals do people reach, and how often?**

![Goals: four goals of the shop with conversion, visits, reaches, visitors and a bar per day](/img/docs/goals.png)

Pick the application (when more than one records visits) and the period: 24 h, 7 days or 30 days. For each goal:

| Column | What it counts |
|---|---|
| Conversion | Converted visits ÷ visits, with the change from the period before |
| Visits | Visits with the goal reached / all visits in the period |
| Reaches | Every time the goal was reached; one visit can reach it more than once |
| Visitors | Browsers that reached the goal / all browsers |
| Per visitor | Reaches ÷ visitors who reached it |
| By day | Visits and conversions per day |

The pencil edits a goal; the bin archives it. Select a goal's name to open its page.

## Create a goal

![The New goal form with a funnel of two steps](/img/docs/goal-new.png)

1. Select **New goal** and give it a name.
2. Choose what reaches it under **Reached when**:
   - **Event**: an action the app recorded, such as `checkout.paid`;
   - **Page view**: a page, such as `/checkout`;
   - **Page depth**: a visit that views this many pages or more;
   - **Any of these**: any of several pages or events;
   - **Funnel**: two to five steps that must happen in this order in one visit. Other pages and actions in between
     are fine.
3. Set the conditions. A page **is**, **contains**, **starts with** or **matches** a regular expression; an event
   **is**, **contains** or **matches**. The value field suggests the routes and events already recorded, with how
   many visits had them. An event condition can also require a field of the event to have a value (**Only when
   field**). **+ or…** adds another condition to the same goal or step: any of them counts.
4. Select **Create goal**. It is counted over the visits already recorded, too.

You can also start a goal from a recorded session: on the **Semantic** page, select a session and **Create goal on a
board**, or select one event and **Use this event for a goal**. That opens a [board](boards.md) chat with a draft,
which needs a model (`OBSERVE_AI=real`).

## A goal's page

**How many visits got there, and where did the others stop?**

![The Purchase funnel: conversion, visits, reaches, visitors and four steps with their drop-off](/img/docs/goal-funnel.png)

The page shows the same four numbers as the list, for the chosen period. A funnel then shows each step:

- how many visits reached it, as a share of all visits (step 1) or of the step before;
- how many dropped off before it, and the median time from the step before;
- **Visits that stopped here**: up to ten of them. **Open session** shows what the person did, on the Semantic page.

Below the funnel:

- **Visits and conversions** by hour or by day;
- **By app version**: did a deployment change the conversion? In the demo, v1 converts 19% and v2 11.5%;
- **By entry page**: where the visits started;
- **Where it was reached**: the pages where the goal was reached;
- **Visits**: the ones that reached it first.

## Next to the traces

**Did slow or failing requests cost conversions?**

![Next to the traces: conversion with request p95 and failures by version, visits that met a failure, and where visits dropped off](/img/docs/goal-traces.png)

This part joins the goal's visits with the server work recorded during them. It is a link, not proof of a cause: it
tells you which traces to look at.

- **By app version**: conversion next to the requests, their p95 and the share that failed. In the demo, v2 has a p95
  of 2.98 s and converts worse.
- **Visits that met a failure**: conversion of visits that met a failed request before reaching the goal, of visits
  without failures, and of visits without trace data.
- **Where visits dropped off** (funnels): for each step, the failures and the slow operations in the traces of the
  visits that stopped before it, compared with the visits that went on. Here 35 visits that stopped before "Added to
  cart" met the inventory timeout.

This needs checkpoints that carry trace IDs, and the matching spans still within the trace retention.
