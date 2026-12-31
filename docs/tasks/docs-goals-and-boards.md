# Docs site: the pages "Goals and funnels" and "Boards", with screenshots from the script

Asked: "так как сайт это документация то там нужно подробно все фичи и как их использовать со скриншотами" → after
"The UI" (#298), "мержи и продолжай": the next pages of the plan in `docs/tasks/docs-the-ui.md`.

## Why
Goals, funnels and boards are documented only in `docs/OBSERVER_WORKFLOWS.md` on GitHub, with screenshots made by hand
in October. The site, which is the documentation, has nothing on them.

## Design
- `website/scripts/screenshots.mjs`:
  - Starts the demo with recorded visits too: `--semantic-db` (and `--trace-db`) in a temporary folder, removed
    afterwards. The demo then has visits of the shop and four goals, among them the "Purchase funnel".
  - Sets the browser locale to `en-US`, so dates on the shots are in English.
  - Before the board shot, builds a board through the observer's boards API with the same `add` action the board
    builder uses: "Checkout after v2" with paid conversion, the purchase funnel, checkout p95 by version and errors.
    Building a board by chat needs a real model, and the docs say so.
  - `npm run screenshots -- goals board` takes only the named shots; without names, all of them. This PR adds only
    the new PNGs and leaves the 5 existing ones alone.
  - New shots: `goals`, `goal-new` (the New goal form), `goal-funnel` (a goal's page: the numbers and the funnel),
    `goal-traces` ("Next to the traces" on the same page), `board`, `board-edit` (Edit layout).
- `website/docs/goals-and-funnels.md` covers:
  - what a goal counts, and what it needs: recorded visits (semantic sessions in the app; the link goes to the
    package README until the APM agent pages exist);
  - the Goals list and its columns;
  - creating a goal: event, page view or funnel, and its conditions;
  - a goal's page: period, conversion, visits, reaches, visitors, the funnel with drop-off and the visits that stopped
    at a step, by version, by entry page;
  - "Next to the traces": a link, not proof of a cause.
- `website/docs/boards.md` covers:
  - what a board is (live blocks over traces, goals, checks);
  - three ways to fill it: by chat (needs `OBSERVE_AI=real`), by pinning an evidence card from an investigation, by
    creating a goal on a board from a session;
  - renaming;
  - Edit layout (drag, resize, Done);
  - Add to Overview (up to ten boards: tabs, stacked, collapsed);
  - Delete.
- `website/sidebars.ts`: both pages under Observer, after The UI.

## Files
- `website/scripts/screenshots.mjs` — recorded visits, en-US, the board, shots by name, the new shots
- `website/docs/goals-and-funnels.md` — new
- `website/docs/boards.md` — new
- `website/sidebars.ts` — the two pages
- `website/static/img/docs/goals.png` — new
- `website/static/img/docs/goal-new.png` — new
- `website/static/img/docs/goal-funnel.png` — new
- `website/static/img/docs/goal-traces.png` — new
- `website/static/img/docs/board.png` — new
- `website/static/img/docs/board-edit.png` — new

## Out of scope
- Semantic (sessions page) and recording visits in the app: APM agent pages, later.
- The observer UI; the 5 existing screenshots; `docs/OBSERVER_WORKFLOWS.md`.

## Done when
- `npm run screenshots -- goals goal-new goal-funnel goal-traces board board-edit` writes the 6 PNGs, removes its
  temporary folder and leaves no observer running.
- Every statement on the two pages is checked against the UI code or a screenshot.
- `npm run build` in `website/` passes; both pages checked in the browser, all images load.

## Later
- The rest of the plan in `docs/tasks/docs-the-ui.md`, next: AI agents, Models, Your own specialists.

Max lines: 340
Status: approved
