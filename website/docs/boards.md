---
title: Boards
---

# Boards

A board is your own page of live blocks: a goal's conversion, a funnel, a route's p95 by version, the latest errors,
the checks, the services. Each block keeps its query and refreshes by itself; the time in its corner says when it was
last updated. Put a board next to the Overview to see it first.

## A board

**Did v2 cost us sales?** answered on one page:

![The board Checkout after v2: paid conversion, the purchase funnel, checkout p95 by version and the errors](/img/docs/board.png)

A block can show:

- goals: a goal's conversion, reaches or visits, its trend, a funnel, the goals of an application, conversion of
  visits that met a failure;
- traces: an operation's p50/p95/p99, average, calls or error rate, a series over time (also split by version),
  the slowest or most failing operations, errors, versions, traces;
- the observer's checks, the services, n8n workflows, and notes.

## Fill a board

There are three ways, and you can mix them on one board.

- **By chat.** On **Boards**, say what you want to watch in a sentence, for example "checkout latency and its errors,
  the checks, and what changed with the last deploy". The board is put together from your telemetry. Change it by
  saying what to change in its chat, on the left of the board: "make the funnel wider", "add the inventory errors". The
  chat needs a model: start the observer with `OBSERVE_AI=real` and a model configured.
- **By pinning from an investigation.** Under an AI agents' report, **Pin to board** puts an evidence card on a board
  you choose or on a new one. It works without a model, too.
- **From a recorded session.** On **Semantic**, **Create goal on a board** or **Use this event for a goal** opens a
  board's chat with a draft for that goal (see [Goals and funnels](goals-and-funnels.md)).

**Your boards**, on the Boards page, lists the boards you made.

## Arrange it

![The same board in Edit layout: each block has a grip to drag it and a handle to resize it](/img/docs/board-edit.png)

- Rename the board with the pencil beside its title.
- **Edit layout** (on a screen at least 768 px wide): drag a block by its grip, or resize it from its bottom-right corner. With the
  keyboard, select the grip and use the arrows to move it, Shift and the arrows to resize. The other blocks move out of
  the way. Each change is saved as you finish it. **Done** returns to the ordinary view.
- **×** on a block removes it, after you confirm.
- **Delete** removes the board with its blocks and its chat. It cannot be undone.

## On the Overview

**Add to Overview** puts the board on the Overview page, next to the standard dashboard. The Overview holds up to ten
boards. Choose how they are shown:

- **As tabs**: the standard dashboard and each board in its own tab;
- **One after the other**: all of them on one page, each under its own header;
- **Overview collapsed**: one after the other, with the standard dashboard folded;
- **Boards collapsed**: one after the other, with the boards folded.

A click on a folded header opens it. **On Overview** on a board's page shows it is already there.
