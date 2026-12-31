# Docs: the Visitors page of the APM agent group, with a screenshot of Recorded traffic

Asked: "так - так как сайт это документация то там нужно подробно все фичи и как их использовать со скриншотами".
Fourth page of the design's APM agent (next-observe) group.

## Why
A product owner wants to know how many people came, not only how many visits, and how many of them reached a goal.
The observer counts a browser only when the app sends its own visitor ID with the checkpoints. The site has no page
on the `x-observe-visitor` header, what the proxy route does with it (only its SHA-256 leaves the app's server), that
next-observe sets no cookie, the `x-observe-browser-id` header for an app that writes checkpoints from its own
server, and where the counts appear (Overview → Recorded traffic, Goals).

## Files
- `website/scripts/screenshots.mjs` — a `recorded-traffic` shot on the main observer's demo: Overview scrolled to **Recorded traffic**, with **Unique browsers** chosen in **Activity over time**.
- `website/docs/visitors.md` — new page. Visit (session) vs visitor (browser). Sending the ID: `x-observe-visitor` with each checkpoint, 1 to 200 characters, through the proxy route; the route passes on only its SHA-256 as `x-observe-browser-id`, so the ID never reaches the observer. Where the ID comes from is the app's choice and its consent duty: next-observe sets no cookie; an example of the app's own ID. Without the proxy route (an app's server writing checkpoints): `x-observe-browser-id` must be 64 lowercase hex characters, a SHA-256. A session keeps the first browser it gets, and its earlier checkpoints get it too. IDs are counted per application. Where it shows: Overview → Recorded traffic (Recorded sessions, Unique browsers, sessions without a browser ID, Activity over time with Sessions / Unique browsers), Goals (Visitors, Per visitor, the `*` and the note for visits without a browser ID), with links to Goals and funnels and Semantic sessions.
- `website/sidebars.ts` — `visitors` in the APM agent group, after Semantic sessions.
- `website/static/img/docs/recorded-traffic.png` — new

## Out of scope
- Any change to next-observe or the observer.
- The UI page's own section on Recorded traffic (a later step).
- Retaking the other shots (retaken PNGs are restored).

## Done when
- `npm run screenshots -- recorded-traffic` writes the PNG and leaves no observer and no temp folder.
- Every statement is checked against `next-observe/src/proxy.ts`, `test/proxy.test.ts`, and the observer's
  `collector/semantic.ts`, `collector/semantic-goals.ts`, `collector/server.ts`,
  `ui/src/components/dashboard/recorded-traffic.tsx`, `ui/src/pages/goals-page.tsx`, `ui/src/pages/goal-page.tsx`.
- `npm run build` in `website/` passes. The page is checked in the browser: sidebar order, anchors, the image loads.

## Later
- The proxy and other backends; Performance work.
- The UI → Overview: a section on Recorded traffic.

Max lines: 170
Status: approved
