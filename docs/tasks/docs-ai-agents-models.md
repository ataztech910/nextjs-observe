# Docs site: the pages "AI agents", "Models" and "Your own specialists"; all screenshots with an owner signed in

Asked: "так как сайт это документация то там нужно подробно все фичи и как их использовать со скриншотами" → the next
pages of the plan in `docs/tasks/docs-the-ui.md`. The owner chose: the screenshot script always runs the demo with an
owner, and all shots are taken again so they look the same.

## Why
The AI agents are the observer's main feature. Today they are described only in the package README: how an
investigation starts, what it shows, how to pick a model and what it costs, how to add your own specialists. The site
has nothing on them. Settings can only be shown with an owner signed in; a real install always has one
(`npx next-observer` creates the owner on its first start), so the shots should show that too.

## Design
- `website/scripts/screenshots.mjs`:
  - starts the demo with `--auth-db` and an owner created at startup (`OBSERVE_OWNER_EMAIL=owner@example.com`, a
    generated password in `OBSERVE_OWNER_PASSWORD_FILE` in the temporary folder);
  - signs in through `/api/auth/login`, gives the browser the session cookie and uses the cookie for its own API
    calls;
  - new shots: `investigations` (the history and an investigation the detector started, with the specialists' tool
    calls), `investigation-cards` (its evidence cards, with Pin to board), `settings-ai` (Settings → AI models).
  - The investigations come from the demo's detector with the mock model: no tokens, no network.
- `website/docs/ai-agents.md` covers:
  - what they are (an orchestrator and specialists over tools);
  - who starts an investigation: the detector on its own, within the budget of 5 an hour by default; **Investigate**
    on Overview, Errors and a trace; a question in **New investigation**;
  - what the page shows: history, the tool calls, the report, the evidence cards built by code from tool results;
  - Pin to board, Stop, the mock model.
- `website/docs/models.md` covers:
  - Settings → AI models: the providers, loading models from the provider, the rates per million tokens, where the
    key is kept;
  - `OBSERVE_AI` mock/real and the environment variables;
  - calls per investigation, retries and waits on 429/5xx;
  - Usage & Costs, and usage records from apps. Usage is text only: on the demo it is empty, it fills only with a
    real model.
- `website/docs/your-own-specialists.md` covers:
  - `observe.agents.ts`: replacing or adding a specialist, the tools;
  - `conversion_agent` with recorded visits;
  - validation and the startup line;
  - reload without a restart.
  - There is no UI for this, so the page has code, not a screenshot.
- `website/sidebars.ts`: the three pages under Observer, after Boards.
- The 11 existing PNGs are taken again (sidebar with Settings and the owner).

## Files
- `website/scripts/screenshots.mjs` — the owner, sign-in, the 3 new shots
- `website/docs/ai-agents.md` — new
- `website/docs/models.md` — new
- `website/docs/your-own-specialists.md` — new
- `website/sidebars.ts` — the three pages
- `website/static/img/docs/investigations.png` — new
- `website/static/img/docs/investigation-cards.png` — new
- `website/static/img/docs/settings-ai.png` — new
- `website/static/img/docs/overview.png` — taken again
- `website/static/img/docs/errors.png` — taken again
- `website/static/img/docs/traces.png` — taken again
- `website/static/img/docs/trace.png` — taken again
- `website/static/img/docs/operation.png` — taken again
- `website/static/img/docs/goals.png` — taken again
- `website/static/img/docs/goal-new.png` — taken again
- `website/static/img/docs/goal-funnel.png` — taken again
- `website/static/img/docs/goal-traces.png` — taken again
- `website/static/img/docs/board.png` — taken again
- `website/static/img/docs/board-edit.png` — taken again

## Out of scope
- A Usage screenshot with real costs: it would need a real model run.
- The observer UI; the texts of the existing pages (unless a new shot makes a sentence false).

## Done when
- `npm run screenshots` writes all 14 PNGs, removes its temporary folder and leaves no observer running.
- Every statement on the three pages is checked against the code (UI, CLI, agents) or a screenshot.
- `npm run build` in `website/` passes; the three pages checked in the browser, all images load; the existing pages
  still match their new shots.

## Later
- The rest of the plan in `docs/tasks/docs-the-ui.md`, next: Scheduled checks, Playwright tests, Alerts.
- The UI → Overview: describe **Recorded traffic** (sessions, unique browsers, activity over time), which appears above
  the request charts once the app records visits. With the demo recording visits, the overview shot is scrolled down
  to the charts the page describes.

Max lines: 360
Status: approved
