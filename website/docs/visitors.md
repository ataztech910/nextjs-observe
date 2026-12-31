---
title: Visitors
---

# Visitors

A **visit** is one semantic session. A **visitor** is a browser, which may come back for several visits. The observer
counts visits on its own. It counts visitors only when the app tells it which browser a visit came from, with an ID of
the app's own. next-observe never invents one and sets no cookie.

Visitors are counted over [Semantic sessions](./semantic-sessions.md): record checkpoints first.

## Send the visitor ID

Add the `x-observe-visitor` header to the recorder's `publish` request:

```ts
const recorder = createSemanticRecorder({
  app: 'shop',
  sessionId,
  publish: (body) =>
    fetch('/__observe/api/semantic/sessions', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-observe-visitor': visitorId },
      body,
    }).then((res) => res.json()),
})
```

The ID is 1 to 200 characters. A longer or empty one is refused with `400`.

The request goes through the proxy route (see [Install and configure](./install-and-configure.md#in-production)). The
route does not pass the ID on. It sends only the ID's SHA-256 to the observer, as `x-observe-browser-id`. The ID itself
never leaves the app's server, and the observer only ever sees the hash.

## Where the ID comes from

That is the app's decision, and so is the visitor's consent. Use what the app already has: a signed-in user's ID, or
a random ID kept in the browser once the visitor agreed. For example:

```ts
// your app's code, after consent
function visitorId(): string {
  let id = localStorage.getItem('visitor-id')
  if (!id) {
    id = crypto.randomUUID()
    localStorage.setItem('visitor-id', id)
  }
  return id
}
```

Without the header the visit is still recorded and counted as a visit. It just has no visitor.

## Writing checkpoints from the app's server

An app that sends checkpoints from its own server, not through the proxy route, sets `x-observe-browser-id` itself:
the SHA-256 of the visitor ID as 64 lowercase hex characters. Anything else is refused with `400`. With an ingest key
it goes with `x-api-key` and the visit's `x-observe-session`, as the proxy route sends them.

## How the observer counts

- A session keeps the first browser ID it gets. Checkpoints recorded before the ID arrived get it too.
- IDs are counted per application. With **All recorded apps**, the counts of each app are added up: a browser that
  visits two apps counts once in each.
- A visit without a browser ID counts as a visit and in conversions, but not as a visitor.

## Where you see it

**Overview → Recorded traffic** shows the period's **Recorded sessions** and **Unique browsers**, each against the
period before. If some sessions came without a browser ID, the number is shown under Unique browsers. **Activity over
time** switches between **Sessions** and **Unique browsers**.

![Overview, last 7 days: Recorded traffic with 360 recorded sessions, 172 unique browsers, and unique browsers per period over the week](/img/docs/recorded-traffic.png)

In **Goals** ([Goals and funnels](./goals-and-funnels.md)):

- **Visitors**: browsers that reached the goal / all browsers;
- **Per visitor**: how often a visitor who reached the goal reached it;
- a `*` after Visitors means some visits had no browser ID: they are counted in Visits, not here. A goal's own page
  says how many.
