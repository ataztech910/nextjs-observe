# An assistant skill that adds Observer to a Next.js site

Asked: "давай проверим что у нас есть скилы для встраивания обзервера - суть такая - я подключаю скилы и он поманает
обернуть нужные компоненты сайта". Choices: the full path; ship it in `next-observer/skills`; check it with a real
assistant on a fresh app.

## Why

A site owner installs the skills from `next-observer` into Claude Code or Codex and asks it to add Observer to their
Next.js site. The package ships only two skills, and both are for n8n over MCP. Without guidance the assistant has to
work out from two READMEs:
- the order of the steps;
- which server code to mark with `'use observe'`;
- how to record visits and actions for Goals: proxy route, recorder, `browserTraceContext`;
- that the `observe` script needs `--semantic-db`;
- what goes into a checkpoint and what must not.

The new skill gives it the whole path. Each change is shown to the owner before the edit. The skill ends with a check
that data arrives.

## Files

- `packages/next-observer/skills/instrument-next-app/SKILL.md`: new. Steps:
  1. Check the app: Next.js 16, Node 22.18+, App Router, package manager.
  2. `npx next-observer init --proxy`, then read its report and do the "by hand" notes.
  3. Find the server code worth a span: route handlers, server actions, payment/DB/external API modules. List it for
     the owner, then add `'use observe'` at file or function level.
  4. Semantic sessions: one client component with the recorder. It uses `browserTraceContext` with the page's own
     origin and publishes to `/__observe/api/semantic/sessions`. It records an `initial` / `navigation` checkpoint per
     route and gives a `track(type, payload)` for actions. A visitor id is sent only if the owner says the site may
     (consent is theirs).
  5. Ask which actions matter (add to cart, sign up, pay …). Call `track` where they happen, before the request they
     start, without awaiting it.
  6. The `observe` script gets `--trace-db .observe/traces.db --semantic-db .observe/semantic.db`; `.observe/` goes
     into `.gitignore`.
  7. Propose goals and a funnel with exact conditions (route / event). The owner creates them on the Goals page.
  8. Check: start, click through the pages, then look at traces with code files, Semantic sessions and goal numbers.

  Rules for the assistant:
  - no secrets or personal data in checkpoint state or payloads;
  - no cookie;
  - never overwrite code `init` could not merge;
  - stop and ask when the app is not Next.js 16 with the App Router.
- `packages/next-observer/README.md`, the "Assistant skills" section: the third skill, and "Copy the folders"
  instead of "Copy both folders".
- `packages/next-observer/package.json`: version 0.3.83, so the skill can be published.

## Out of scope

- Code changes in `next-observer` or `next-observe` (init, CLI, transform, recorder)
- The two n8n skills
- A skill for Pages Router apps or other frameworks
- Creating goals through an API from the assistant: the owner creates them in the UI

## Done when

- Run on a fresh scratch Next.js 16 shop with no Observer (product page, Buy button, a payment API that sometimes
  fails, a thanks page).
- Claude Code (`claude -p`, bounded, stopped in the same command) has the skill in the app's `.claude/skills/` and
  gets "Add Observer to this site and help me track purchases". It must:
  - run `init --proxy`;
  - mark the payment code with `'use observe'`;
  - add the recorder with `track` on Buy;
  - update the `observe` script;
  - propose a funnel.
- Then, with the packed next-observer, `npm run observe` plus traffic through Playwright shows:
  - traces with `code.filepath` of the payment module;
  - the payment errors in Errors;
  - Semantic sessions with the add-to-cart / purchase actions;
  - the proposed funnel, created on the Goals page as the skill tells the owner, counting visits and drop-offs.
- What the assistant got wrong goes into the skill and into the PR description.

## Later

- A link to the skills from "Connect an assistant" in Settings
- A skill for adding checks (`observe.checks.ts`) and project specialists (`observe.agents.ts`)

Max lines: 200
Status: approved
