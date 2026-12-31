# Docs: the Playwright tests page, with screenshots of a real Playwright check run

Asked: "так - так как сайт это документация то там нужно подробно все фичи и как их использовать со скриншотами"
(order agreed: Scheduled checks, Playwright tests, Alerts). Step 2 of 3: Playwright tests. Step 1 was
`docs/tasks/docs-checks-alerts.md`.

## Why
A developer has Playwright tests of the whole flow (sign in, add to cart, pay) and wants the observer to run them on a
timer, see which test broke, and open what the server did during that run. The site has no page on Playwright
checks: the `playwright` field of `observe.checks.ts`, choosing a deployed test or uploading a file in the UI, the
headers that link a run to its server trace, one browser at a time, and the limits. The facts are only in the package
README and `docs/OBSERVER_PLAYWRIGHT_RUNNER.md`.

## Files
- `website/scripts/screenshots.mjs` — when a Playwright shot is chosen: links the run's temp folder (the observer's
  `--root`) to the website's `node_modules`, which has Playwright, and writes `playwright.config.cjs` (base URL from
  `PLAYWRIGHT_BASE_URL`, kept trace on failure), `e2e/fixtures.ts` (the README's fixture that sends
  `OBSERVE_CHECK_HEADERS` to the app) and `e2e/checkout.spec.ts` (3 tests against the local shop: the home page and
  the catalog pass, the stock test fails on the 503 of `/api/inventory`). Shots: `playwright-import` (Import tests
  with the deployed test chosen), `playwright-check` (the Synthetic tests card after a run: failed test, its error,
  browser limits, artifacts, the link to the run's server spans), `playwright-trace` (the run's trace, marked
  "check run"). The test is added through the UI's API (`add_playwright`); the runner starts its first run 3 s later. Nothing changes for
  the other shots.
- `website/docs/playwright-tests.md` — new: three ways to schedule a test (in `observe.checks.ts`, a deployed test
  chosen in the UI, an uploaded file), the fields (`playwright`, `grep`, `project`, `everySeconds` 3600 / at least
  60, `timeoutMs` 180000 / 10 s to 15 min), how a run is judged (`playwright test --reporter=json` from the app's
  `node_modules`, every test that ran passed, "no tests ran" fails), one browser at a time, linking the run to the
  server (fixture + `baseURL`), the card and the trace, the deployed-test picker (`e2e/`, files matched by name and
  content), uploads (the isolated runner: systemd socket or Docker, owner sign-in, 1 GB / 1 CPU in Docker, name
  suffix, paused while the runner is off), `OBSERVE_PLAYWRIGHT_MEMORY` / `OBSERVE_PLAYWRIGHT_CPU`. The runner's
  install steps stay in the runner guide on GitHub, linked.
- `website/sidebars.ts` — `playwright-tests` in Observer, after Scheduled checks (the design's order).
- `website/static/img/docs/playwright-import.png` — new
- `website/static/img/docs/playwright-check.png` — new
- `website/static/img/docs/playwright-trace.png` — new

## Out of scope
- Alerts (step 3); any change to the observer; retaking the other shots; the runner guide itself.
- A screenshot of an upload: it needs the isolated runner (Linux systemd or a Docker image build).

## Done when
- `npm run screenshots -- playwright-import playwright-check playwright-trace` writes the 3 PNGs and leaves no
  observer, no shop, no browser of the check and no temp folder.
- `npm run screenshots -- checks` still writes only `checks.png` and touches no Playwright files.
- Every statement on the page is checked against the code.
- `npm run build` in `website/` passes; the page checked in the browser, all images load.

## Later
- Alerts page (step 3); Production, APM agent, Deploy, Reference.
- `docs/OBSERVER_PLAYWRIGHT_RUNNER.md` still says `OBSERVE_UI_PASSWORD` where owner sign-in now also enables uploads.

Max lines: 280
Status: approved
