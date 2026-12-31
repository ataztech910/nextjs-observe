---
title: MQTT
---

# MQTT devices

Scanners, freezers and sensors report over MQTT. When a device goes quiet, nothing fails in your app: the messages just
stop. Connect your broker to the observer and it shows when each device topic last sent a message, flags a device that
missed its heartbeat, and leads from a device message to the [n8n run](./n8n.md) it started and from there to the trace.

## Before you start

- You are signed in as the observer's owner: the MQTT settings are in **Settings**.
- A broker user that may subscribe to the topics you want to watch. The observer only subscribes; it never publishes.
  An open broker works without a user.

## Connect a broker

1. Open **Settings → Integrations** and select **Connect MQTT**.
2. **Project ID**: the same ID as your app in the observer (`shop` here).
3. **Broker URL**: `mqtt://host:1883`, or `mqtts://host:8883` for TLS, without a user or path in it.
4. **Username** and **Password** of the broker user. Leave both empty for an open broker.
5. **Topic filters**, one per line, such as `devices/+/events`: `+` matches one level, `#` the rest.
6. **Heartbeat**: for each filter, how often its devices should report (*Expected every 1 min* up to *24 hours*), or
   *Off*.
7. Select **Test connection**. The observer connects, subscribes to each filter and disconnects again.
8. Select **Save connection**.

![Settings → Integrations → MQTT: the form after Test connection, with two topic filters, each expected every minute](/img/docs/mqtt-connect.png)

The observer then stays subscribed with its own client ID, next to your other subscribers, and reconnects by itself.
It keeps the password in the owner database and never sends it back to the browser: when you edit the connection,
leave the password empty to keep the saved one.

## The topics

The saved connection shows **Connected** once the broker accepted the subscription, or **Reconnecting…** with the
reason, and how many topics missed their heartbeat. Below it, one row per topic:

![The MQTT connection: Connected, 2 topics missed the heartbeat; a scanner's live message with an event_id and Open run, a retained message, and a freezer that never reported](/img/docs/settings-mqtt.png)

- **Last message**: when the topic last sent something, and its size.
- **event_id** and **trace_id**: the fields of that name in a JSON message, or — when there are none.
- **Retained**: the broker kept this message and sent it when the observer subscribed. It doesn't prove the device is
  alive.
- **No message since subscribed**: a filter without `+` or `#`, with a heartbeat, that has sent nothing yet.

The observer never stores the message itself: only its time and size and those two fields. An empty message (the way
to clear a retained one) is ignored, and a connection keeps at most 500 topics.

## Heartbeats

A topic shows **Missed heartbeat** when no live message came for longer than its filter's interval. A retained message
doesn't count. The time is counted from the later of the last live message and the moment the observer subscribed, so
a restart of the observer doesn't flag every device at once; a topic shows no status while the observer isn't
subscribed. In the shot, `scanner-2` has only its retained message and `freezer-2` never reported: both missed.

To hear about it, add a rule in **Alerts** with the trigger **MQTT heartbeat missed**, for one broker and one filter
or all filters with a heartbeat. The observer checks every 15 seconds and sends one message per silence, with a link
back to Settings → Integrations. The topic alerts again only after a live message came and the device fell silent
again.

## From a message to the run and the trace

A topic whose last message carries an `event_id` has **Open run**. It opens the n8n run that saved the same `event_id`
in its custom data, and that run's **View trace** leads to the trace when it saved a `trace_id` as well:

1. The device puts an `event_id` in its message, such as `{"event_id": "order-1012"}`.
2. The n8n workflow it triggers saves that id in an **Execution Data** node, as in
   [From a run to its trace](./n8n.md#from-a-run-to-its-trace).

n8n can't search runs by custom data, so the observer looks at up to 10 imported runs of the same project's n8n
connections that started within 10 minutes of the message, closest first. A run that hasn't been imported yet (the
observer imports every 30 seconds) is found on the next try.
