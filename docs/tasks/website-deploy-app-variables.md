# Deploy page: where the app's OBSERVE_ENDPOINT and OBSERVE_API_KEY come from

Asked: "OBSERVE_ENDPOINT Your observer's URL / OBSERVE_API_KEY The observer's ingest key — нужно в док внятную
инструкцию добавить где это брать"

## Why
The Deploy page (https://next-observer.vercel.app/deploy) tells the app to set `OBSERVE_ENDPOINT` to "Your observer's
URL" and `OBSERVE_API_KEY` to "The observer's ingest key", and "After deploying" says "Copy the ingest key". Nobody can
tell where to find either: the observer shows no ingest key anywhere, because it does not make one. The key is the
value the person gave the observer as `OBSERVE_API_KEY` when deploying it (on Vercel: a variable the button asked
for), and the URL is the observer's address (on Vercel: the project's domain). Step 1 also says "from the one-time
link", while on Vercel the owner is created at `/setup` without a link.

## Design
- The table's two values (same look, longer text):
  - `OBSERVE_ENDPOINT`: the observer's address. On Vercel the project's domain, `https://<project>.vercel.app`
    (Project → Settings → Domains); on your own server its public HTTPS address, the one in `OBSERVE_PUBLIC_URL`.
  - `OBSERVE_API_KEY`: the same value you gave the observer as `OBSERVE_API_KEY` when you deployed it (on Vercel:
    Project → Settings → Environment Variables). The observer does not generate it.
- "After deploying", the same three numbered steps, saying what to do:
  1. Open the observer's address and create the owner: on Vercel at `/setup`, in Docker with `OBSERVE_OWNER_PASSWORD`
     or the setup link the observer prints.
  2. Take the ingest key: the `OBSERVE_API_KEY` value you set for the observer; if you have none yet, make a long
     random one (`openssl rand -base64 32`) and set it on the observer first.
  3. In your app set `OBSERVE_ENDPOINT` and `OBSERVE_API_KEY` as in the table, then redeploy the app.
- `deploy/vercel/README.md`, step 5: the key is the value set as `OBSERVE_API_KEY` in the table above.

## Files
- `website/src/components/DeployGroups.tsx` — the table's two values
- `website/src/pages/deploy.tsx` — the three steps
- `deploy/vercel/README.md` — step 5

## Out of scope
- The look of the table and the steps.
- The `next-observe` README's configuration table.
- Showing the ingest key in the observer's UI.

## Done when
- `npm run build` in `website/` succeeds; the page at 1440 px and 390 px shows the new text with the same look and no
  horizontal scroll at 390 px (Playwright).
- Scope check passes.

## Later
Agreed with the owner, in this order:
1. Step A: a Settings page "Connect your app": the observer's address, whether an ingest key is set, per service the
   last trace received (server and browser), the last rejected ingest (wrong or missing key) with its time, and a copy
   block `OBSERVE_ENDPOINT=…`. No contract change.
2. Step B: create and revoke ingest keys on that page, shown once, only a hash kept (as MCP keys). `OBSERVE_API_KEY`
   becomes optional on a public address: without any key the observer refuses all telemetry. The Vercel button then
   asks for two variables, and the Deploy page's steps change.

Max lines: 40
Status: approved
