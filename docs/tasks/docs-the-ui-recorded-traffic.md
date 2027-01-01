# Docs: the Recorded traffic section on The UI page

Asked: "так - так как сайт это документация то там нужно подробно все фичи и как их использовать со скриншотами".
Left over from the Visitors page: The UI's Overview section does not mention the Recorded traffic panel.

## Why
Overview shows a Recorded traffic section above the request charts whenever Semantic sessions are on, but the UI
tour on The UI page describes only the request panels. A reader who sees "Recorded sessions" and "Unique browsers"
there finds no word about them on the page that explains the Overview.

## Files
- `website/docs/the-ui.md` — in the Overview section: a short paragraph on **Recorded traffic** (shown when Semantic sessions are on; Recorded sessions and Unique browsers against the period before, sessions without a browser ID, Activity over time switching Sessions / Unique browsers, one app or all recorded apps), the existing `recorded-traffic.png`, and links to Visitors and Semantic sessions.

## Out of scope
- The UI itself, other sections of the page, new screenshots (the Visitors page's shot is the same panel).

## Done when
- The text matches `ui/src/components/dashboard/recorded-traffic.tsx`, `ui/src/pages/dashboard-page.tsx` (shown only
  with `recordedVisits`) and `src/collector/server.ts` (filled only with Semantic on).
- `npm run build` in `website/` passes. In the browser: the image loads, the links resolve.

## Later
- The suggestions collected in the docs PRs (#310–#322).

Max lines: 20
Status: approved
