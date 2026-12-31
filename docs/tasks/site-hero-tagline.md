# Site: a home page tagline that sells the outcome

Asked: "вот эту фразу на главной странице нужно превратить в маркетинговую типа обнаружить до того как что то
произошло без долгих настроек или что то типа того - предложи"

## Why
The hero says what next-observe is ("OpenTelemetry for Next.js, with AI agents that investigate on their own"), not
what a visitor gets. The new line leads with the outcome (you learn about a failure before your users report it),
keeps the setup cost (one command) and the difference (AI agents find the cause), and keeps "OpenTelemetry" and
"Next.js" for search. It promises nothing the observer doesn't do: it reports a problem once it happens, not before.

## Files
- `website/src/pages/index.tsx` — the hero tagline: "Know what broke before your users tell you." /
  "OpenTelemetry for Next.js in one command, with AI agents that find the cause."
- `website/docusaurus.config.ts` — `tagline` (the page's meta description) to the same text in one line.

## Out of scope
- The hero's look (font, colors, layout), the title, the buttons, the other sections.

## Done when
- `npm run build` in `website/` passes; the home page checked in the browser at desktop and mobile width: the two
  lines read as before, nothing wraps badly; the page's meta description has the new text.

## Later
- Remaining docs pages: Playwright tests, Alerts; Production, APM agent, Deploy, Reference.

Max lines: 10
Status: approved
