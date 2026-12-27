# The documentation site looks like the Lovable design: colours, fonts, header, footer and doc pages

Asked: "нужно сделать полную документацию на докозавтре … дизайн в ловабле сделаю", then the Lovable site
(https://screenshot-spark-replica-4890.lovable.app/) with its `styles.css` and page files. Choices: carry over the look,
not the Lovable code (it is TanStack Router + Tailwind); three parts, this is part 1; icons via `lucide-react` (part 2).

## Why

The site at https://next-observer.vercel.app still has the default Docusaurus look: green links, the default font, a
dark footer, no logo, and a 404 for the favicon. The design from Lovable is ready: a white page with an indigo accent,
Geist and Geist Mono, thin borders, dark code blocks, a light footer, and a dark theme. A reader of the doc pages should
see that design. This part only styles what Docusaurus already renders (header, sidebar, breadcrumbs, the page, code
blocks, tables, admonitions, "On this page", the previous/next links, footer). The home page and the Deploy page are
parts 2 and 3.

## Files

- `website/src/css/custom.css`: new. The Lovable colour tokens (light and `[data-theme='dark']`) mapped onto the
  Infima variables (`--ifm-color-primary*`, background, font, code, borders, radius); Geist / Geist Mono; styles for
  the navbar, the docs sidebar (group titles, active page on an accent background), breadcrumbs, headings, inline
  code, code blocks (dark in both themes, as in the design), tables, admonitions (note / tip / warning colours), the
  table of contents (thin left line, active item in the accent colour), pagination cards and the footer.
- `website/docusaurus.config.ts`: `customCss`; the Geist fonts as a stylesheet (Google Fonts); `favicon` and the
  navbar `logo`; a "Getting started" link on the left; the footer becomes light with "Docs" and "Community" columns
  (GitHub, npm: next-observe, npm: next-observer); code themes for light and dark; colour mode follows the system.
- `website/static/img/logo.svg`: new. The pulse ("activity") icon from Lucide (ISC licence) in the accent colour,
  used as the logo and the favicon.

## Out of scope

- The home page at `/`, moving the docs to `/docs`, the `lucide-react` dependency (part 2)
- The Deploy page and its buttons (part 3), and the "Deploy" and "Reference" header links until their pages exist
- Search and the ⌘K box (the "Publishing the site; local search" task)
- Swizzling Docusaurus components; the step numbers of the Lovable Getting started page (needs a component, later)
- The text of the doc pages

## Done when

- In `website/`, `npm ci && npm run build` succeeds with no broken links.
- `npm run serve`, `/getting-started` in the browser (Playwright) at 1440 px, light and dark, side by side with the
  Lovable page: same accent colour, fonts, sidebar and "On this page" styling, dark code block, light footer.
  Screenshots in the PR.
- At 390 px the header collapses into the menu button and the page has no horizontal scroll.
- `/img/logo.svg` and the favicon load (no 404 in the console).

## Later

1. Part 2: the home page at `/` (hero, two packages, cards 01–06, quick start with package-manager tabs, deploy teaser)
   with `lucide-react`; docs move under `/docs`
2. Part 3: the `/deploy` page with the observer and example-app cards (badge links stay placeholders until the deploy
   buttons task)
3. The rest of the sections and tasks from `docs/tasks/docs-website-scaffold.md` (Later)

Max lines: 320
Status: approved
