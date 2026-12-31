---
title: AI agents
---

# AI agents

The observer's AI agents look into a problem the way you would: they check which operations got slower or started
failing, compare the deployed versions, open a few traces and name the span that took the time or threw the error.
They get every fact from tools over your telemetry. The evidence cards under a report are built by code from those
tool results, not written by the model.

These are not the **APM agent**: next-observe, in your app, only collects telemetry. The AI agents run in the
observer and only read what it stored.

## Who does the work

An **orchestrator** hands the question to **specialists**, each with its own tools:

| Specialist | Looks at | Tools |
|---|---|---|
| `latency_agent` | slow operations, p50/p95/p99, regressions between deployed versions, N+1 calls | operation stats, version comparison, trace search, one trace |
| `error_agent` | failing operations, their messages, where an error starts and what it breaks, whether it is new; wrong data | errors, version comparison, trace search, one trace |
| `traffic_agent` | which services report, the versions deployed, services gone silent | services, operation stats |
| `conversion_agent` | goals and funnels, with recorded visits only: where visits drop off, which version converts worse, the errors behind it | a goal and its funnel, errors, one trace |

You can change them or add your own: see [Your own specialists](your-own-specialists.md).

## Who starts an investigation

- **The observer, on its own.** The anomaly detector watches incoming traces: errors over 20% of requests, more than
  30% of requests slower than 1000 ms, or no spans for 120 s after traffic was flowing. When that happens, it starts an
  investigation. By default it does so at most 5 times an hour (`OBSERVE_AUTO_INVESTIGATIONS`: `5`, `5/30m`, `5/2h`, or
  `0` for only when asked). `OBSERVE_DETECTOR=off` turns the detector off.
- **You, from a page.** **Investigate** on the Overview's regression banner, on a defect in Errors or on a trace
  hands that question to the agents with the facts already filled in.
- **You, in words.** On **Investigations**, select **New investigation** and type the question under "What should we
  investigate?", for example "why did checkout get slower after v2?". Under an open investigation the same field
  asks a follow-up.

## Read an investigation

![Investigations: the history on the left, and an investigation the detector started, with each specialist's tool calls and the first evidence cards](/img/docs/investigations.png)

The **history** on the left lists every investigation, yours and the observer's, with its state. Select one to read
it again. The observer keeps the last 100 in memory, so a reload or another browser shows the same list. A restart
starts clean.

An investigation shows:

1. **What started it**: the anomaly with its numbers, or your question.
2. **The tool calls**, as they happen: which specialist the orchestrator asked, and each tool that specialist called,
   with its arguments.
3. **The report**: the answer in words.
4. **Evidence cards**, built from the tool results.

![Evidence cards: recent traces, a hotspot in lib/payment.ts, and three failing operations with their messages and example traces](/img/docs/investigation-cards.png)

| Card | Shows |
|---|---|
| Regression | an operation's p50 and p95 before and after a deployment, with the calls and error rate of each version |
| Recent traces | the requests the agents looked at; each one opens its trace |
| Hotspot | the span that took the time, its share of the trace and the file in your code |
| Failing | an operation with its error rate, its message and example traces |
| N+1 | the same call repeated in one request, how many times and how long in total |
| Wrong data | a check the app recorded itself (`integrity_check` with `ok: false`): what was expected and what came back |
| No traffic | a service that stopped sending spans |

**Pin to board** puts a card on a [board](boards.md) as a live block. **Stop**, next to "working…" (or "agents are
investigating on their own…"), ends an investigation. What was found until then stays on the page. The next question starts a new conversation.

## Without a model

`OBSERVE_AI=mock` is the default. It runs the whole pipeline: the detector, the orchestrator, the specialists, their
tools and the cards. A deterministic stand-in plays the model, so it needs no tokens, no key and no network. The
**MOCK — no real model** label says so, and the report is the raw tool results, as in the screenshot above. To get a
report written in words, choose a model: see [Models](models.md).
