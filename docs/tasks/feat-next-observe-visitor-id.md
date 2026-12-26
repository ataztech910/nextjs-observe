# The app can tell the observer who the visitor is, so Visitors and unique browsers are counted

Asked: "двай все правим" (fix every finding of the new-site scenario check; this is finding 4). Decision: the app passes
its own visitor id; the proxy hashes it; no cookie is set by next-observe.

## Why
A developer opens Goals or Overview after recording visits: **Visitors** is always `0 / 0*` and **Unique browsers** 0,
with "N sessions without a browser ID". The observer counts visitors by `x-observe-browser-id` (a 64-hex hash), but
nothing in `next-observe` sends it and no README says how. The app usually has its own visitor id (one it may keep
only after consent); the proxy route should turn it into the observer's browser id without the raw id ever leaving the
app's server.

## Files
- `packages/next-observe/src/proxy.ts` — for a semantic checkpoint, an `x-observe-visitor` request header (1–200
  characters) becomes `x-observe-browser-id: sha256(visitor)` in hex (Web Crypto, Node and Edge alike) on the request to
  the observer; the raw value is never forwarded; without the header nothing is added; a longer or empty value → 400
- `packages/next-observe/test/proxy.test.ts` — new tests: the header is hashed (known SHA-256 of a sample) and the raw
  value is not sent; without it no browser id; too long → 400 and nothing sent
- `packages/next-observe/README.md` — Semantic sessions: to count visitors, send your own visitor id as
  `x-observe-visitor` in `publish`; the proxy sends only its SHA-256; next-observe sets no cookie, consent is the
  app's (a two-line example)

## Out of scope
- The observer (it already stores and counts `x-observe-browser-id`), the recorder, cookies, automated-browser marking.
- Version: next-observe 0.4.6 is not published yet; this ships in it.

## Done when
- `npm test` and `npm run typecheck` pass in `packages/next-observe`.
- Mutation check: forward the raw value instead of its hash → the hash test fails; drop the length check → the 400
  test fails.
- Scenario app (packed next-observe + next-observer 0.3.82 from master): `publish` sends a visitor id kept in
  localStorage; two visits from one browser context and one from another → Overview shows 3 sessions and 2 unique
  browsers, and a goal's Visitors column is no longer 0.
- Scope check passes.

## Later
- 6b: tool `get_goal` and the built-in `conversion_agent`, wired into the chat.
- Automated browsers: the recorder could pass `navigator.webdriver` through the proxy as `x-observe-automated`.

Max lines: 70
Status: approved
