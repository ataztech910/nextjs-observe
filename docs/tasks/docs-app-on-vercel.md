# Docs: the Your app on Vercel page of the Deploy group

Asked: "так - так как сайт это документация то там нужно подробно все фичи и как их использовать со скриншотами".
Deploy group, as the owner chose: "Only what works" (Overview, Observer on Vercel, Observer with Docker, Your app on
Vercel). The owner chose to check the app on Vercel for real before the page is written.

## Why
An owner whose Next.js app runs on Vercel wants its telemetry in the observer. The steps are spread over Install and
configure ("In production"), the proxy route and `docs/PROD_DEMO.md`, where sending from Vercel functions was marked
not checked. There is no page for it.

Checked on 2027-01-01 before this spec: a fresh Next.js 16.5.3 app, `npx next-observer@^0.3 init --proxy`
(next-observe 0.4.7), deployed to a test Vercel project with `OBSERVE_ENDPOINT` (the test observer on Vercel) and
`OBSERVE_API_KEY` (Sensitive). Server spans (`GET /`, `GET /api/hello`, the render spans) and browser spans
(`documentLoad`, `resourceFetch`, the click's `GET`) reached the observer; the browser click and the server route share
one trace; `/__observe/v1/traces` answered 200. Without `OBSERVE_SERVICE_VERSION` a CLI deploy (no git) got the
deployment id as the server's version and none for the browser; with `OBSERVE_SERVICE_VERSION=v2` both got `v2`. The
test project was removed afterwards.

## Files
- `website/docs/app-on-vercel.md` — new page. Before: an app with next-observe, an observer on an HTTPS address (links to Observer on Vercel, Observer with Docker, On a server) and its ingest key. 1. The proxy route: `npx next-observer init --proxy`, commit it; why (the key is added on the server, the address is read at run time); without it `OBSERVE_ENDPOINT` is fixed at build and the observer refuses the browser's spans. 2. The variables in Project → Settings → Environment Variables: `OBSERVE_ENDPOINT`, `OBSERVE_API_KEY` (mark it Sensitive), optional `OBSERVE_SERVICE_VERSION` (default: `VERCEL_GIT_COMMIT_SHA`; what the test saw without it) and `OBSERVE_SERVICE_NAME`. 3. Deploy and check: open the app, then Settings → Connect your app (the existing `settings-connect.png`): `<name>` and `<name>-browser` receiving. What arrives: the server spans per request, the browser's page load and fetches, a click and its route in one trace; spans are sent after the response, while Vercel keeps the function alive. Deployments: set `OBSERVE_SERVICE_VERSION` per release so the AI agents can compare them. Vercel's own trace drains: link to Proxy and other backends.
- `website/sidebars.ts` — add `app-on-vercel` to the Deploy group after `observer-with-docker`.

## Out of scope
- Any change to next-observe, next-observer or the /deploy page (its "example app" Deploy card opens a TODO dialog:
  a suggestion in the PR).
- New screenshots: the test observer's UI needs its owner's sign-in; the Connect screen already exists.
- Updating `docs/PROD_DEMO.md`'s "not checked" mark (a workshop doc; a suggestion in the PR).

## Done when
- Every statement is covered by the check above or by `packages/next-observe/src` (`config.ts`, `server.ts`,
  `exporter-config.ts`, `proxy.ts`) and the pages it links to.
- `npm run build` in `website/` passes. The page is checked in the browser: sidebar order, anchors, links, the image
  loads.

## Later
- Overview (last page of the Deploy group); Reference; The UI → Recorded traffic.
- An example app for the /deploy page's "Deploy with Vercel" card.

Max lines: 200
Status: approved
