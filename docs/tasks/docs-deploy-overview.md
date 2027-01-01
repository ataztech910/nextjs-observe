# Docs: the Overview page of the Deploy group

Asked: "так - так как сайт это документация то там нужно подробно все фичи и как их использовать со скриншотами".
Deploy group, as the owner chose: "Only what works" (Overview, Observer on Vercel, Observer with Docker, Your app on
Vercel). The other three pages exist now, so the Overview comes last and links to them.

## Why
An owner about to go to production has to decide where the observer lives, and the answer differs in what runs there:
the data, the timers, MQTT and scheduled checks. Today that is spread over three pages and On a server; nothing puts
them side by side. On a server still sends readers to the GitHub folders instead of the new pages.

## Files
- `website/docs/deploy-overview.md` — new page, first in the Deploy group. The picture: the app (anywhere) sends to one observer on an HTTPS address. Where the observer runs, side by side: On a server (`next-observer start`, SQLite files or PostgreSQL, everything runs), Docker (the same `start` in a container, `/data` volume or PostgreSQL), Vercel (one function, PostgreSQL only, the timers' round after requests and once a day by Cron, no MQTT, no scheduled checks, no reload of `observe.*` files). How to choose (a lasting process and MQTT or checks → server or Docker; no server to run → Vercel). Then the app: Your app on Vercel, or any host via Install and configure → In production. Links to every page and to the site's /deploy page with the buttons.
- `website/sidebars.ts` — add `deploy-overview` first in the Deploy group.
- `website/docs/on-a-server.md` — intro and "Other ways to run it": link to Observer with Docker and Observer on Vercel instead of the GitHub folders (the two bullets and the intro sentence only).

## Out of scope
- The /deploy page and its Railway, Render and Netlify cards (a suggestion, as in the last three PRs).
- `getting-started.md`'s "Next steps" link to the README's "On a server" (a suggestion).
- Any claim about Docker that was not run: MQTT and scheduled checks in a container are described only as "the same
  `next-observer start`", with checks needing the app's file in the container not covered yet.
- New screenshots.

## Done when
- Every statement matches the pages it links to (Observer on Vercel, Observer with Docker, Your app on Vercel, On a
  server, Databases, Install and configure).
- `npm run build` in `website/` passes. In the browser: the Deploy group is Overview, Observer on Vercel, Observer with
  Docker, Your app on Vercel; every link and anchor resolves; On a server's links open the new pages.

## Later
- Reference: CLI commands, Environment variables; The UI → Recorded traffic.
- Scheduled checks and MQTT in a container, tested, then on Observer with Docker.

Max lines: 160
Status: approved
