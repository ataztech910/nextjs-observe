# The documentation site gets the Lovable Deploy page, with the observer's Vercel button

Asked: "а кнопка на сайте то где ???", "а же тебе прямо дизайн дал старницы", "и должно быть РОВНО как в дизайне".
The design: the Lovable site (https://screenshot-spark-replica-4890.lovable.app/deploy) and its `deploy.tsx`,
`index.tsx`, `shared.tsx`, `dialog.tsx`, `styles.css`. Part 3 of 3 of `docs/tasks/docs-website-home.md`.

## Why
https://next-observer.vercel.app has no way to deploy: no Deploy page, no button, while the observer now deploys to
Vercel with one click (#294). The design has the page and its entry points; the site was built from parts 1–2 only.

## Design (as in Lovable, with the owner's answers)
- `/deploy`: breadcrumbs "Production / Deploy", title "Deploy", the lead, two groups of cards, "After deploying".
  - "Deploy the observer": Railway, Render, Docker. "Deploy an example app": Vercel, Netlify, and the table
    `OBSERVE_ENDPOINT` / `OBSERVE_API_KEY`. Cards, badges, icons, order, sizes and breakpoints as in the design.
  - "After deploying": the design's three numbered steps.
- Home page: the hero gets "Deploy" between "Get started" and "GitHub"; after the quick start, the "Deploy" section with
  the compact groups and "All deploy options →". Card 06 as in the design ("Runs where you want", link "Deploy").
- Header: "Deploy" next to "Getting started". Footer: the "Deploy" column between "Docs" and "Community".
- Changes to the design's text, as the owner answered:
  - the observer runs on Vercel now: the lead says so instead of "cannot run on Vercel or Netlify"; "Deploy the
    observer" gets a fourth card, Vercel, first, whose badge is the real button from #294; card 06 and the footer name
    Vercel;
  - Railway, Render and the example apps (Vercel, Netlify) keep the design's dialog: "TODO: <name> deploy link", "The
    maintainer needs to fill in the deployment destination.", and the placeholder URL;
  - Docker shows the real image, `docker run -p 4318:4318 -v observer-data:/data ghcr.io/ataztech910/next-observer`,
    without the "TODO: Docker image" line.
- The dialog is a native `<dialog>` with the look of the design's (shadcn) dialog: no Radix dependency.
- The code block with its copy button moves out of `pages/index.tsx` into a component, as in the design's
  `shared.tsx`, because the Docker card uses it too.

## Files
- `website/src/components/CodeBlock.tsx` — new: the copy button and the code block (terminal or package-manager tabs), moved from `pages/index.tsx`
- `website/src/components/CodeBlock.module.css` — new: their styles, moved from `pages/index.module.css`
- `website/src/components/DeployGroups.tsx` — new: the two groups, full and compact, and the TODO dialog
- `website/src/components/DeployGroups.module.css` — new: the design's deploy card and dialog styles
- `website/src/pages/deploy.tsx` — new: the Deploy page
- `website/src/pages/deploy.module.css` — new: the page's styles (breadcrumbs, title, lead, steps, table)
- `website/src/pages/index.tsx` — hero "Deploy", the home "Deploy" section, card 06; uses `CodeBlock`
- `website/src/pages/index.module.css` — the moved styles leave; the home "Deploy" section's styles
- `website/docusaurus.config.ts` — header "Deploy", footer "Deploy" column

## Out of scope
- Real Railway, Render and Netlify templates and an example-app repository (the TODO dialogs stay until they exist).
- Search, ⌘K and "Reference" in the header.
- The docs pages' text.

## Done when
- In `website/`, `npm ci && npm run build` succeeds with no broken links.
- `npm run serve`, side by side with the Lovable `/deploy` and `/` (Playwright), at 1440 px light and dark and 390 px:
  same sections, cards, order and look; no horizontal scroll at 390 px. Differences only where this spec says.
- The observer's Vercel badge opens the #294 clone link; Railway, Render and the example apps open the TODO dialog, which closes with ×,
  Esc and a click outside; the Docker copy button copies the command.
- Scope check passes.

## Later
- Railway and Render templates, Netlify, the example app; then the dialogs go.

Max lines: 380
Status: approved
