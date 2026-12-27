# The npm page of next-observer shows its README again; the docs header links to next-observer on npm

Asked: "https://www.npmjs.com/package/next-observer а нахрена ты ридми снес ? и в шапке дока ссылка на
https://www.npmjs.com/package/next-observer этот нужно наверное а не АПМ"

## Why

The npm page of `next-observer` says "This package does not have a README". The README is in the tarball, but the
registry keeps only the first 65,536 characters of it in the package metadata, which the website reads: the
README has 73,337 characters, and the registry copy ends mid-sentence at 65,531. 0.3.70 had 57,910 bytes and was
under the limit; 0.3.80 already had 70,891. Moving the two longest reference sections about run archives and the
performance viewer to the docs site brings the README to about 61,000 characters, and a test keeps it under 64,000.

On the docs site, the header's "npm" link opens the APM agent (`next-observe`); the site is about the observer, so it
should open `next-observer`. The footer keeps both packages.

## Files

- `packages/next-observer/README.md`: the sections "Experiment run archives" and "Performance run viewer and external
  comparisons" are replaced by one short section that says what they are and links to the docs page. No other text
  changes.
- `website/docs/runs.md`: new, "Run archives and performance reports": the two sections word for word; the one relative
  link (`../../docs/research/...`) becomes a GitHub link, and the `where` example in inline code is joined into one
  line (MDX cannot parse it split over two).
- `website/sidebars.ts`: the new page after "Getting started".
- `website/docusaurus.config.ts`: the header's "npm" link goes to `https://www.npmjs.com/package/next-observer`.
- `packages/next-observer/test/readme-size.test.ts`: new, the README stays under 64,000 characters (the npm limit is
  65,536), with a message saying to move a section to the docs site.

## Out of scope

- No other README sections are moved or rewritten (n8n, scheduled checks, "What you get" stay).
- No change to the `next-observe` README (15,894 characters, under the limit).
- No npm release here: the npm page changes after the next publish of `next-observer`, which the maintainer does.

## Done when

- `npm test` and `npm run typecheck` pass in `packages/next-observer`; `npm run build` passes in `website`.
- Mutation check: the README with the two sections back makes the size test fail.
- The packed tarball's README is under 64,000 characters; its link to the docs page answers 200 after the site deploys.
- Local preview of the site: the page "Run archives and performance reports" is in the sidebar with both sections, and
  the header "npm" link points to `next-observer`.
- After the maintainer publishes the next version: the npm page shows the README.

## Later

- Move the n8n section (8,257 characters) to the docs site too, for more room under the limit.

Max lines: 340
Status: approved
