# Docs site: the page "The UI" with screenshots, and a script that takes them

Asked: "так как сайт это документация то там нужно подробно все фичи и как их использовать со скриншотами" → the owner
chose: the structure of the design, screenshots made by a script in the repo, first the page "The UI".

## Why
The site is the documentation, but it has 3 pages (What next-observe is, Getting started, Run archives) while the
design has 33 in 7 groups. Nobody who reads the site learns how to use the observer's pages, and nothing on the site
shows them. The screenshots in `docs/screenshots/` are made by hand and get out of date when the UI changes.

## Design
- `website/scripts/screenshots.mjs`:
  - starts the observer built in this repo (`packages/next-observer/dist/bin.js collector --demo`, `OBSERVE_AI=mock`)
    on a free loopback port. The demo data is the workshop "shop" scenario: a regression in v2, inventory errors, an
    N+1 and an error new in v2. A demo run needs no sign-in;
  - opens the pages in headless Chromium (Playwright) at 1440×900;
  - writes `website/static/img/docs/<name>.png`;
  - stops the observer it started, also when a step fails.
  - Run it with `npm run screenshots` in `website/`, after `npm run build` in `packages/next-observer`. Shots taken
    later reuse the script: one entry per page.
- `website/docs/the-ui.md` (group "Observer (next-observer)"). For each page: what it answers, how to use it (the
  steps and controls), and a screenshot:
  - **Overview**: periods, requests by status class, duration avg/p95, the error rate, the slowest and the busiest
    routes; the regression banner and **Investigate**;
  - **Errors**: one defect per operation and message, where it originated, the requests it breaks, new in a version,
    browser defects;
  - **Traces**: the list, filters, the Traffic filter (real traffic or checks);
  - **A trace**: the waterfall, the critical path, own time, the comparison with calls of its kind, **Investigate**;
  - **An operation**: one route or function across its calls.
- `website/sidebars.ts`: the design's groups, with only the pages that exist: Introduction (What next-observe is,
  Getting started), Observer (The UI), Production (Run archives).
- Screenshots get a border and radius in `custom.css`, so the dark UI stands out on the page.

## Files
- `website/scripts/screenshots.mjs` — new: the script
- `website/package.json` — devDependency `playwright`, script `screenshots`
- `website/docs/the-ui.md` — new: the page
- `website/sidebars.ts` — the design's groups
- `website/src/css/custom.css` — screenshot border
- `website/static/img/docs/overview.png` — new
- `website/static/img/docs/errors.png` — new
- `website/static/img/docs/traces.png` — new
- `website/static/img/docs/trace.png` — new
- `website/static/img/docs/operation.png` — new

## Out of scope
- The other 30 pages of the design (below, under Later).
- `docs/screenshots/` and the README links to it stay as they are.
- The observer UI itself; the home and Deploy pages of the site.

## Done when
- `npm run screenshots` in `website/` writes the 5 PNGs and leaves no observer running (port free afterwards).
- `npm run build` in `website/` passes (Docusaurus fails on broken links).
- `/docs/the-ui` checked in the browser: the sidebar groups, the text, all 5 screenshots load; screenshot in the PR.

## Later (one PR each, 2–4 pages, in this order unless the owner says otherwise)
- Observer: Goals and funnels, Boards; AI agents, Models, Your own specialists; Scheduled checks, Playwright tests, Alerts.
- Production: On a server, Owner and sign-in, Databases, Connect your app (after #297).
- APM agent: Install and configure, 'use observe'; Semantic sessions, Visitors; The proxy and other backends, Performance work.
- Integrations: n8n, MQTT; MCP, Assistant skills.
- Deploy: Overview and the observer on Railway, Render, Docker (the /deploy page links to them); example apps.
- Reference: CLI commands, Environment variables.

Max lines: 320
Status: approved
