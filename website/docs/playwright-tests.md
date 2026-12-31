---
title: Playwright tests
---

# Playwright tests

An HTTP check asks one URL. A Playwright test walks a whole flow in a real browser: open the shop, find a product, put
it in the cart, pay. The observer runs your Playwright tests on a timer, shows which test broke and with what error, and
opens what the server did during that run. A test that keeps failing is a failing check like any other: the
[AI agents](./ai-agents.md) look into it as described in
[Scheduled checks](./scheduled-checks.md#when-the-ai-agents-step-in).

There are three ways to schedule a test:

| You have | Schedule it | Where it runs |
|---|---|---|
| Tests in the app's repo, on the observer's host | the `playwright` field in `observe.checks.ts` | the app root, with the app's Playwright and `playwright.config` |
| The same, without editing a file | **Import tests → Deployed Playwright test** | the same |
| One standalone `.spec.ts` file | upload it in **Import tests** | the isolated runner (systemd or Docker) |

## Your tests as checks

Add a check with `playwright` instead of `url` to [`observe.checks.ts`](./scheduled-checks.md#write-the-checks):

```ts
export default [
  { name: 'checkout works', playwright: 'e2e/checkout.spec.ts', everySeconds: 3600 },
  { name: 'search, chromium only', playwright: 'e2e/search.spec.ts', grep: 'filters', project: 'chromium' },
]
```

| Field | Default | |
|---|---|---|
| `playwright` | — | a test file (`*.spec.ts`, `*.test.ts`, `.js`, `.mjs`, …) inside the app root, without `..` |
| `grep`, `project` | — | passed to `playwright test --grep` / `--project` |
| `everySeconds` | `3600` | from 60 to 86400 |
| `timeoutMs` | `180000` | the whole run, from 10 s to 15 min; the run is stopped after it |

The observer runs `playwright test <file> --reporter=json` in the app root with the app's own
`node_modules/.bin/playwright` and its `playwright.config`. Without Playwright installed there, the run fails with
"Playwright is not installed in the app". The run passes when every test that ran passed. A file where no test ran
(a wrong `grep` or `project`) is a failure too.

**One browser at a time.** A Playwright check that comes due while another one runs waits for it. Its card says
"waiting for the browser". A slow run delays the next one; the observer never starts a second browser.

## Link the run to the server

Each run gets two variables:

- `PLAYWRIGHT_BASE_URL`: the app's address, from `OBSERVE_APP_URL`;
- `OBSERVE_CHECK_HEADERS`: JSON with a `traceparent` and `x-observe-check`.

Send those headers with the requests to the app, and every server span of the run lands in one trace. The
`x-observe-check` header also keeps these requests out of the numbers the detector watches. A fixture does it for
every test:

```ts
// e2e/fixtures.ts — the tests import { test, expect } from './fixtures'
import { test as base } from '@playwright/test'
export * from '@playwright/test'
const headers: Record<string, string> = JSON.parse(process.env.OBSERVE_CHECK_HEADERS ?? '{}')
export const test = base.extend({
  context: async ({ context, baseURL }, use) => {
    const origin = baseURL && new URL(baseURL).origin
    if (origin) await context.route((url) => url.origin === origin, (route) => route.fallback({ headers: { ...route.request().headers(), ...headers } }))
    await use(context)
  },
})
```

and in `playwright.config`:

```ts
use: { baseURL: process.env.PLAYWRIGHT_BASE_URL ?? 'http://localhost:3000' }
```

The headers go only to the app's own origin. A `traceparent` on a request to another site makes the browser send a
CORS preflight, which the other side may refuse.

## Read the result

A Playwright check has a card on **Synthetic tests**, like an HTTP check:

![Synthetic tests: a Playwright check whose last run failed one of three tests, with the error, the files Playwright kept and the link to the run's server spans](/img/docs/playwright-check.png)

- **The last answer**: "1 of 3 tests failed", the first failed test and its error; after a passing run, how many tests
  passed and how long the run took.
- **The failed tests**: up to 8, each with its status, its time and the first lines of its error.
- **Browser limits** that applied to the run (see [Limits on a small host](#limits-on-a-small-host)), and the
  **artifacts**: the files Playwright kept for the failed tests (screenshots, traces), as paths in the app root.
- **Server spans of the last failed run**: the trace of the run, when its requests carried the headers.
- **Run now** starts a run at once, or puts it in line for the browser. **Investigate** asks the AI agents about the
  check.

The trace page shows which check made the trace:

![The trace of a Playwright check run: the shop's server spans of the three tests, marked "check run · order-flow"](/img/docs/playwright-trace.png)

## Add a deployed test in the UI

The observer finds the test files under `e2e/` in the app root (`--root` or `OBSERVE_ROOT`): files named
`*.spec.ts`, `*.test.ts` or `.tsx`, up to 5 folders deep, up to 250 files. Open **Synthetic tests → Import tests**
and choose one in **Deployed Playwright test**:

![Import tests with a deployed Playwright test chosen](/img/docs/playwright-import.png)

The check is named after the file (`order-flow` for `e2e/order-flow.spec.ts`) and runs every hour. Its first run
starts a few seconds after **Import**. You can also pick local files in **Test definitions or Playwright files** (up to
25): each one is matched to the deployed test with the same name and the same content. A file that changed since the
deploy is refused, so the observer only runs code that is already on its host.

The card's **Edit schedule**, **Pause** and **Delete** work as for an [HTTP test](./scheduled-checks.md#add-a-test-in-the-ui).
A deployed test that disappears from `e2e/` is paused.

## Upload a standalone test

With an isolated runner, **Import tests** also takes a standalone `.spec.ts` or `.test.ts` file (up to 1 MB) that
isn't in the app's repo:

```ts
import { expect, test } from '@playwright/test'

test('home page loads', async ({ page }) => {
  const response = await page.goto('/')
  expect(response?.ok()).toBe(true)
})
```

- `page.goto('/')` goes to `OBSERVE_APP_URL`. The file can import `@playwright/test` and nothing from your project:
  it runs with the runner's own Playwright and config, not the app's. That config sends the check headers with every
  request, so the run's trace needs no fixture.
- The file is kept with the tests' settings. When the name is taken, the observer adds a suffix: `home-2.spec.ts`.
- It runs every hour unless you give it a five-field cron (UTC).

Uploads need sign-in (an owner, or `OBSERVE_UI_PASSWORD`) and one of two runners:

| Runner | Turn it on | Each run |
|---|---|---|
| systemd (Linux) | `OBSERVE_PLAYWRIGHT_RUNNER_SOCKET=/run/observer-playwright.sock` | a separate system user and folder; network only to the addresses you allow; Chromium |
| Docker | `npx next-observer playwright-runner setup` once, then `OBSERVE_PLAYWRIGHT_UPLOADS=on` | a fresh container: read-only, 1 GB memory, 1 CPU |

Without a runner, **Import tests** matches a file to a deployed test instead, and uploaded tests are paused. The
install steps for both runners are in the
[Playwright runner guide](https://github.com/ataztech910/nextjs-observe/blob/master/docs/OBSERVER_PLAYWRIGHT_RUNNER.md).

## Limits on a small host

A browser can take the memory a small server needs for the app. On Linux with `systemd-run`, two variables put a run
of the app's tests in a scope with limits:

| Variable | Example |
|---|---|
| `OBSERVE_PLAYWRIGHT_MEMORY` | `1G`, `512M` |
| `OBSERVE_PLAYWRIGHT_CPU` | `100%` |

The card says which limits applied. It says `none` where they couldn't be applied (macOS, no `systemd-run`, a value it
doesn't understand), and never shows limits that weren't set.
