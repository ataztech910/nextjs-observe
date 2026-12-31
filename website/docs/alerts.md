---
title: Alerts
---

# Alerts

The observer notices a problem: a check keeps failing, purchases drop, a workflow fails, a device goes quiet. Alerts
send it to Telegram, so you hear about it before your users tell you. You choose the events in **alert rules**. Each
message links back to the observer, and to the trace when there is one.

Alerts belong to the owner: the **Alerts** page and its API need an owner sign-in (`--auth-db` or `OBSERVE_AUTH_DB`).
The rules, the Telegram settings and the history are kept in the observer's database.

![Alerts: five rules, the Telegram destination and the start of the delivery history](/img/docs/alerts.png)

## Add a rule

**Add rule** opens the editor. Every rule has a name, a trigger, **Minimum time between alerts** (the cooldown, from
0 to 1440 minutes) and **Active**. An observer keeps up to 50 rules.

![The New rule editor for a goal below target: conversion rate under 5% over the last 24 hours, at least 20 visits, 60 minutes between alerts](/img/docs/alert-rule.png)

| Trigger | Fields | When it fires |
|---|---|---|
| **Observer incident** | incident type (high error rate, high latency, no traffic, data integrity failure, synthetic check failed, or all), severity (warning and critical, or critical only), service | the detector or a [failing check](./scheduled-checks.md#when-the-ai-agents-step-in) raises an incident that matches; once per incident |
| **External event** | application ID, or all | the app reports an event through [the API](#send-your-apps-own-events) |
| **Goal below target** | goal, metric (converted visits or conversion rate in %), threshold, rolling window (1 h, 24 h, 7 days), minimum visits | checked once a minute. It fires when the window has at least the minimum visits and the value is below the threshold, then again only after the goal recovers and falls below again |
| **n8n workflow failed** | [n8n](./n8n.md) instance, workflow or all monitored ones | a run imported from n8n failed after the rule was turned on; once per run |
| **MQTT heartbeat missed** | [MQTT](./mqtt.md) broker, topic filter with a heartbeat, or all | checked every 15 seconds; one message per silence. A topic alerts again only after a new live message and a new miss |

The service list of an incident rule comes from the traces; you can also type an exact `service.name`. An External
event rule needs an ingest key (`OBSERVE_API_KEY`). Goal rules need [Semantic](./goals-and-funnels.md) recording. The
n8n and MQTT triggers can be chosen once a connection exists in **Settings → Integrations**.

**Edit**, **Pause** / **Resume** and **Delete** are on each rule. When you change a rule's trigger or turn it back on,
its cooldown starts over.

## Connect Telegram

1. Create a bot with [@BotFather](https://t.me/BotFather) and copy its token.
2. Add the bot to the chat, group or channel that should get the alerts. The chat ID is a number (`-1001234567890` for
   a group or channel) or a public channel's `@name`.
3. In **Telegram**, enter **Bot token** and **Chat ID**, tick **Enable Telegram notifications** and **Save settings**.
4. **Send test notification**. The test goes out even with notifications off, so you can check the destination first.

The token is never shown again: the field says "Token saved". Enter a new one to replace it. To remove it, turn
notifications off first; then **Remove saved bot token** appears.

A message carries the alert's title and its details. It also links into the observer (the chat with the AI agents, the
goal, the workflow run or the MQTT settings), and to the trace when there is one. Examples of details: the check's name and why it failed; a goal's value, threshold and visits; a run
number; when a topic last sent. The links use the observer's public address (`OBSERVE_PUBLIC_URL`). Without one they
use the address the observer listens on.

## Send your app's own events

The app can raise alerts of its own, for example a refund the payment provider refused:

```bash
curl -X POST https://observer.example.com/api/alerts/events \
  -H "x-api-key: $OBSERVE_API_KEY" -H 'content-type: application/json' \
  -d '{"app":"shop","id":"refund-4411","title":"Refund failed","body":"The payment provider refused the refund of order 1012.","traceId":"4bf92f3577b34da6a3ce929d0e0e4736"}'
```

| Field | | |
|---|---|---|
| `id` | required | the event's ID, up to 160 characters. The same ID (in the same `app`) is delivered once; sending it again returns the first delivery |
| `title` | required | up to 160 characters |
| `body` | required | up to 2500 characters |
| `app` | optional | matched against the rule's application ID |
| `traceId` | optional | 32 hex characters: the message links to that trace |

The key is the ingest key the app already sends traces with. Without any External event rule the observer answers
403. The answer is the delivery, with its status.

## Delivery history

Every delivery is recorded, newest first. The page shows the last 100:

![The delivery history: a failed workflow, a test notification and two external events, all skipped because Telegram isn't connected](/img/docs/alert-history.png)

| Status | Means |
|---|---|
| **Sending** | handed to Telegram, no answer yet |
| **Sent** | Telegram confirmed it; **Details** shows the message number |
| **Failed** | Telegram refused it: the bot token, the chat (or the bot can't post there), or a rate limit. Also when four deliveries are already on their way |
| **Unconfirmed** | no answer from Telegram, or none recorded within 15 seconds; the message may or may not have arrived |
| **Skipped** | not sent, with the reason: no bot token and chat ID, notifications off, the rule is in its cooldown, or no active rule matched the event |

In the screenshot Telegram isn't connected, so every delivery is skipped. With notifications off, external events and
failed workflows are still recorded as skipped. Incidents, goals and heartbeats aren't recorded until notifications
are on.

Several observers on one database share the rules and the history; of those that see the same alert, only one
sends it.
