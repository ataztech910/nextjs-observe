# Start Observer with a Playwright runner

Observer can schedule HTTP tests, Playwright tests deployed with an application, and standalone Playwright
files uploaded through the UI. The systemd runner below adds standalone uploads on Linux. Observer and the
monitored application can run on separate hosts. A Linux installation can use systemd and Chromium for the
runner. The Docker option is covered at the end.

| What you have | What to use in Synthetic tests | Where it runs |
| --- | --- | --- |
| An HTTP URL or endpoint | Import a JSON definition, or define the check in `observe.checks.ts` | Observer |
| An existing Playwright suite on the Observer host | Choose **Deployed Playwright test**, or reference the test from `observe.checks.ts` | The project root and its Playwright configuration |
| A standalone `.spec.ts` or `.test.ts` file | Upload it through **Import tests** | The isolated Playwright runner |

A deployed-test picker looks under `e2e/` in `--root` or `OBSERVE_ROOT`. If you run only deployed tests, install
the project's dependencies and Playwright browsers where Observer runs. A remote site's URL supplies the
destination for a browser run. The uploaded file and any project source still live with the runner or the
deployed test suite, respectively.

## Install Observer and the Linux runner

The example uses Ubuntu 24.04 with systemd, Node.js 22.18 or later, and npm. The systemd socket is owned by
the `observer` user. Adapt that owner if you run Observer under a different account. Use Next Observer
0.3.60 or later for the native runner.

Install Observer and prepare two directories. If you have an existing Observer installation, keep its
current service account, data paths and package location. Set `observer_dir` to the directory containing its
`node_modules/next-observer`.

```bash
getent passwd observer >/dev/null ||
  sudo useradd --system --no-create-home --shell /usr/sbin/nologin observer

observer_dir=/opt/next-observer/app
runner_dir=/opt/observer-playwright-runner
sudo install -d -m 0755 "$observer_dir" "$runner_dir/node/bin"
sudo npm install --prefix "$observer_dir" next-observer@0.3.60

sudo cp -R "$observer_dir/node_modules/next-observer/playwright-runner/." "$runner_dir/"
sudo install -m 0755 "$(command -v node)" "$runner_dir/node/bin/node"
sudo npm install --prefix "$runner_dir" --ignore-scripts --save-exact @playwright/test@1.66.0
sudo env PLAYWRIGHT_BROWSERS_PATH="$runner_dir/browsers" \
  "$runner_dir/node/bin/node" "$runner_dir/node_modules/@playwright/test/cli.js" \
  install --with-deps chromium
```

Install the socket and service template.

```bash
sudo install -m 0644 "$runner_dir/systemd/observer-playwright.socket" \
  "$runner_dir/systemd/observer-playwright@.service" /etc/systemd/system/
sudo install -d -m 0755 /etc/systemd/system/observer-playwright@.service.d
sudoedit /etc/systemd/system/observer-playwright@.service.d/project.conf
```

Set the allowed IP addresses for the site under test. Replace the documentation address below with your site's
reachable address. Add any further addresses your tests require, such as a DNS resolver or a separate API.
For the sample Observer service below, also hide its persistent state directory from test jobs.

```ini
[Service]
IPAddressAllow=203.0.113.20/32
InaccessiblePaths=-/var/lib/next-observer
```

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now observer-playwright.socket
systemctl is-active observer-playwright.socket
```

## Start the collector

Use these settings in the existing Observer service environment. On a new installation, save them
in `/etc/next-observer/env` with file mode `0600` and root ownership. Replace the example URLs and ingest key before starting. The ingest key is the key used by the application that sends telemetry.

```bash
sudo install -d -m 0755 /etc/next-observer
sudo touch /etc/next-observer/env
sudo chmod 0600 /etc/next-observer/env
sudoedit /etc/next-observer/env
```

```dotenv
OBSERVE_HOST=127.0.0.1
OBSERVE_PORT=4318
OBSERVE_APP_URL=https://shop.example.com
OBSERVE_API_KEY=replace-with-ingest-key
OBSERVE_PUBLIC_URL=https://observer.example.com
OBSERVE_DATA_DIR=/var/lib/next-observer
OBSERVE_PLAYWRIGHT_RUNNER_SOCKET=/run/observer-playwright.sock
```

For a new installation, save this unit as `/etc/systemd/system/next-observer.service`. Use the absolute
path from `command -v node` on your host in `ExecStart`. Existing installations can keep their unit and
restart it after adding the socket setting to their environment.

```ini
[Unit]
Description=Next Observer collector
After=network.target observer-playwright.socket
Wants=observer-playwright.socket

[Service]
User=observer
WorkingDirectory=/opt/next-observer/app
EnvironmentFile=/etc/next-observer/env
StateDirectory=next-observer
ExecStart=/usr/bin/node /opt/next-observer/app/node_modules/next-observer/dist/bin.js start --trace-db /var/lib/next-observer/traces.sqlite --semantic-db /var/lib/next-observer/semantic.sqlite
Restart=on-failure

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now next-observer.service
curl -fsS http://127.0.0.1:4318/health
```

For an existing service, use `sudo systemctl restart next-observer.service` to apply the environment change.
The sample binds to loopback. Use a same-host reverse proxy with HTTPS, the public Host header,
and `X-Forwarded-Proto: https`. [Create the owner and activate Observer](OBSERVER_WORKFLOWS.md#start-observer-and-create-the-owner)
before managing tests. Configure
the monitored application's `OBSERVE_ENDPOINT` with the reachable collector URL and its `OBSERVE_API_KEY`
with the same ingest key. Run `npx next-observer init` in the Next.js project if instrumentation is still
needed. For browser proxy rewrites, deploy the application with the endpoint set at build time.

The runner uses a separate system user and temporary directory per job. The unit hides the default
Observer configuration and application directories. If your SQLite files or configuration live somewhere
else, add those paths to the job unit's `InaccessiblePaths`. The service grants network access only to
explicitly allowed addresses. The native runner supports Chromium.

## Upload and run a test

Open **Synthetic tests → Import tests** and select a standalone `.spec.ts` file. This example can be saved
as `home.spec.ts`.

```ts
import { expect, test } from '@playwright/test'

test('home page loads', async ({ page }) => {
  const response = await page.goto('/')
  expect(response?.ok()).toBe(true)
  await expect(page.locator('body')).toBeVisible()
})
```

`page.goto('/')` uses `OBSERVE_APP_URL`. The standalone setup includes `@playwright/test`. Tests that import
project helpers or depend on a custom `playwright.config.ts` can use the deployed-test workflow.

Enter a five-field UTC cron, such as `*/15 * * * *` for every 15 minutes. An empty cron uses the default
hourly interval for uploads. If the name is taken, Observer picks the next free suffix, such as
`home-2.spec.ts`. After import, use **Run now** to check the setup before waiting for cron. Each test card
shows its result and offers controls to edit its schedule, pause it, resume it or remove it.

![Synthetic tests with a Playwright file selected and a 15-minute cron entered](screenshots/observer-test-import.png)

If the file picker only matches an existing deployed file, check that Observer has both
`OBSERVE_PLAYWRIGHT_RUNNER_SOCKET` and `OBSERVE_UI_PASSWORD` set. If a browser run cannot reach the application,
check `OBSERVE_APP_URL` and the IPs in the runner service drop-in. A file that uses project-local imports
needs the deployed-test workflow.

```bash
systemctl status observer-playwright.socket
sudo journalctl -u 'observer-playwright@*' -n 40 --no-pager
```

## Docker option

On an installation that uses Docker, prepare the image with
`npx next-observer playwright-runner setup` under the account that runs Observer. Start Observer with
`OBSERVE_PLAYWRIGHT_UPLOADS=on`, `OBSERVE_UI_PASSWORD`, and an `OBSERVE_APP_URL` that the container can reach.
Each upload runs in a fresh container with its own filesystem and Playwright browsers.
