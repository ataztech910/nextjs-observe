# A documentation site (Docusaurus) with its first pages: what it is and how to start

Asked: "нужно сделать полную документацию на докозавтре". Choices: Docusaurus in the monorepo; documentation first,
deploy buttons after. Design comes later from Lovable, so the default theme is used for now.

## Why

A developer who finds next-observe has only two npm READMEs: about 1,300 lines, the observer's alone 1,026 lines, with
no navigation and no search. Setup walkthroughs live separately in `docs/OBSERVER_WORKFLOWS.md`. There should be one
documentation site with a sidebar, where a newcomer reads what the two packages are and gets a first trace in a few
minutes. This first task sets up the site and writes its first two pages. The other sections follow, one PR each (see
Later).

## Files

- `website/package.json`: new. A Docusaurus 3.10 site, private, scripts `start`, `build`, `serve`. Adds
  `@docusaurus/core`, `@docusaurus/preset-classic`, `react` and `react-dom`, only in `website/`, with its own
  `package-lock.json`. The packages are not touched.
- `website/docusaurus.config.ts`: new. Docs-only mode (docs at `/`, no blog), title "next-observe", a GitHub link,
  the default classic theme, a `url`/`baseUrl` placeholder until the publishing task.
- `website/sidebars.ts`: new. The sidebar: Introduction, Getting started.
- `website/.gitignore`: new. Ignores `build/`, `.docusaurus/`, `node_modules/`.
- `website/docs/intro.md`: new, "What next-observe is". The two packages, one letter apart (APM agent in the app,
  the observer next to it), what you get, how data flows, who it is for.
- `website/docs/getting-started.md`: new. Requirements (Node 22.18+, Next.js 16, App Router); `npx next-observer
  init`; `npm run observe`; creating the owner; the first trace; the setup by hand; next steps, linking to the README
  sections until their pages exist.
- `README.md` (root): one row for `website/` in the table.

## Out of scope

- The other sections (APM agent, observer, integrations, production, reference) are separate PRs.
- Screenshots (they come with the observer pages)
- Publishing the site (Vercel or GitHub Pages)
- Design and a landing page (Lovable, later)
- Shortening the package READMEs

## Done when

- In `website/`, `npm ci && npm run build` succeeds with no broken links. Docusaurus fails the build on a broken
  internal link (`onBrokenLinks: 'throw'`).
- `npm run serve`, opened in the browser (Playwright): the sidebar shows both pages, the intro opens at `/`, and the
  search-free navigation works. Screenshot in the PR.
- The getting-started steps are checked against `next-observer init --help`, the current READMEs and the
  instrument-next-app e2e: same commands, same file names, same port.

## Later

1. APM agent: install and config, `'use observe'`, Semantic sessions and visitors, the proxy and other backends,
   performance work, entry points
2. Observer: the UI tour with screenshots, Goals and funnels, AI agents (models, specialists, `observe.agents.ts`),
   scheduled checks and Playwright tests, alerts, boards
3. Integrations: n8n, MQTT, MCP and the assistant skills
4. Production: on a server, owner setup and registration, databases (Settings, PostgreSQL, ClickHouse), run archives
5. Reference: CLI commands and environment variables
6. Publishing the site; local search
7. Deploy pages, together with the deploy buttons

Max lines: 260
Status: approved
