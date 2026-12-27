# The documentation site gets the Lovable home page at `/`; the docs move under `/docs`

Asked: "для промпта ловаблу нужна еще главная страница", then the Lovable site
(https://screenshot-spark-replica-4890.lovable.app/) and its files. Part 2 of 3; part 1 (the theme) is #228. Icons:
"да иконки нужны" → `lucide-react`.

## Why

A developer who opens https://next-observer.vercel.app lands straight in the docs ("What next-observe is") and sees no
overview: no install command to copy, no quick map of what the observer shows. The Lovable home page has that: a hero
with the install command, the two packages and the data flow, six feature cards, and a quick start with
package-manager tabs. With the home page at `/`, the docs move to `/docs/...`.

## Files

- `website/package.json`: adds `lucide-react` (the icons, as in the design and in the observer UI), with its
  `package-lock.json`.
- `website/docusaurus.config.ts`: docs at `routeBasePath: 'docs'`; footer links to `/docs` and
  `/docs/getting-started`; the observer's version from `packages/next-observer/package.json` as a `customField` for the
  version pill, so it does not go stale.
- `website/src/pages/index.tsx`: new. The home page as in the design: version pill (links to npm), title, tagline,
  install box with a copy button, buttons "Get started" and "GitHub"; the two package cards and the data-flow strip;
  the six cards 01–06; the quick start with npm / pnpm / yarn / bun tabs, line numbers and a copy button.
- `website/src/pages/index.module.css`: new. The design's home-page styles (hero, faint trace bars, packages, data
  flow, cards, quick start, code tabs) on the tokens from `custom.css`, with the 1100 px and 760 px breakpoints.
- `website/vercel.json`: new. Redirects the old `/getting-started` to `/docs/getting-started`, so links shared since #227
  still work.

## Out of scope

- The Deploy page, the hero "Deploy" button and the home page's deploy section (part 3, with the deploy buttons)
- Doc pages that do not exist yet: the cards link to the README sections, as Getting started does, until their pages
  are written. Card 06 says what works today (laptop or own server) and links to the README's "On a server"; Railway,
  Render and Docker come with part 3.
- Search and the ⌘K box; the "Deploy" and "Reference" header links
- The Lovable footer's "Deploy" column (part 3)
- Changing the doc pages' text

## Done when

- In `website/`, `npm ci && npm run build` succeeds with no broken links.
- `npm run serve` in the browser (Playwright), side by side with the Lovable page, at 1440 px light and dark, and 390 px:
  same sections in the same order, no horizontal scroll at 390 px. Screenshots described in the PR.
- The tabs switch the commands; the copy buttons put the command on the clipboard (checked in the browser).
- `/` is the home page, `/docs` is "What next-observe is", `/docs/getting-started` opens from "Get started" and from the
  header. The pill shows the version from `packages/next-observer/package.json`.
- After the merge, on Vercel: `/getting-started` redirects to `/docs/getting-started`.

## Later

1. Part 3: `/deploy` with the observer and example-app cards, the hero "Deploy" button, the home page's deploy section,
   the footer's "Deploy" column; card 06 then names Railway, Render and Docker
2. The doc sections from `docs/tasks/docs-website-scaffold.md` (Later); the cards then link to their pages

Max lines: 390
Status: approved
