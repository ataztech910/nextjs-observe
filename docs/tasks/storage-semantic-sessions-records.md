# Sessions, visits and the visits chart are read from the checkpoints collection (step 3f3 of the semantic move)

Asked: "1" (the session list's search on `RecordStore` with `or`, a filtered count and `having`), then "да" to the
order 3f1–3f4.

## Why
Checkpoints are a `RecordStore` collection since 3e, but these are still raw SQLite over the `--semantic-db` file:
- the list of applications;
- the Overview's visits, with the browser counts;
- the visits chart;
- the session list;
- the Sessions page's search.
On Supabase there is no such file, so they must ask the collection.

## Design
In `SemanticStore`, each one becomes `aggregate` calls on the checkpoints collection:
- `recordedApplications`: `groupBy` app, ordered by app.
- `recordedVisits`:
  - one call over the window, by app: `countDistinct` session and browser;
  - one more with `browser isNull`: `countDistinct` session gives the sessions without a browser.
  - The apps' numbers are summed in JavaScript. An app's sessions and browsers are its own, as now.
- The visits chart: `bucket` over the timestamp and `groupBy` app, `countDistinct` session and browser, summed per
  bucket in JavaScript. `where timestamp lte` keeps today's end of the window (`endExclusive` and the previous period).
- `list`: `groupBy` app and session, the count and the max timestamp, newest first, 50 a page.
- `sessionIndex`:
  1. One `aggregate` for the page:
     - `where` app, session, automated (the `traffic` filter);
     - `groupBy` app and session;
     - the count, the min and max timestamp;
     - `automated` = the count of automated checkpoints, which gives `source`;
     - with a search text, `matches` = the count of checkpoints whose session, prompt or route `contains` it (`or`);
     - `having` max timestamp `gte` since, and `matches` `gt` 0;
     - newest first, 51 rows.
  2. One `aggregate` for the first text prompt of the page's sessions: min seq where `prompt isNull: false`.
  3. One `aggregate` grouped by app, session, seq, id, route and prompt for the first checkpoint (seq 1), the latest
     (seq = count) and the first prompt's.
     - Grouping by the plain fields reads them without the bodies. A session's sequence numbers start at 1 and have
       no gaps: `append` refuses a checkpoint whose predecessor is missing.
  4. The feedback counts: a new `SemanticFeedbackStore.counts(sessions)`, one `aggregate` on `product_feedback`
     grouped by app and session.
  - Steps 2–4 select the page's sessions with `or`.
  - The first prompt is cut to 200 characters in JavaScript (by code points, as SQLite's `substr`).
- The `semantic_contains` SQLite function goes: nothing uses it any more.
- Out of these, `SemanticStore` keeps raw SQL only in `activity` and `goalEvidence` (3f4).

## Files
- `packages/next-observer/src/collector/semantic.ts` — the five reads on the collection, `semantic_contains` removed
- `packages/next-observer/src/collector/semantic-feedback.ts` — `counts(sessions)`
- `packages/next-observer/test/semantic-checkpoints-records.test.ts` — tests:
  - search by a prompt or a route of a later checkpoint, and by the session id, any case;
  - a first prompt over 200 characters is cut;
  - the latest checkpoint and the feedback count of each session on a page;
  - a second page and `nextOffset`;
  - the visits with sessions without a browser, two apps sharing a browser id counted per app;
  - the chart's end of the window, with `endExclusive` and without.

## Out of scope
- `activity`, `goalEvidence` and the goal sessions (3f4); the Client giving semantic another `RecordStore` (3g).
- A field projection in `find` (the plain-field `groupBy` reads without bodies here).

## Done when
- `npm test` and `npm run typecheck` pass in `packages/next-observer`. The existing tests of the session list, the
  search, the Overview and the analytics pass unchanged.
- Mutation checks:
  - the search without the route in its `or` → the route search test fails;
  - the latest checkpoint taken at seq 1 → the latest checkpoint test fails.
- e2e on the packed tarball:
  - sem12.sh, feedback3c.sh and goals3d.sh print what they printed for 3f2;
  - the demo's Overview visits and chart match a run of the tarball from master: same sessions, browsers and series;
  - a session search by a route and by a prompt finds them.
- `node scripts/scope/check-pr.mjs` passes.

## Later
- 3f4: activity and goal evidence in JavaScript, goal sessions on the collection, `DatabaseSync` leaves `SemanticGoals`.
- 3g: the Client gives semantic the chosen `RecordStore`.

Max lines: 340
Status: approved
