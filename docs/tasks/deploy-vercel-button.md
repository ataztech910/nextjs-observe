# A "Deploy to Vercel" button for the observer

Asked: "ok у нас есть кнопка публикации на верселе и других теперь мы готовы к проду ?" → item 5 of the list before
production: the button itself

## Why
There is no deploy button: the observer goes to Vercel only by hand (`vercel` in `deploy/vercel`). A button clones the
folder into the person's own repository, asks for the variables and deploys. Since 0.3.86 the observer needs only
three of them (`OBSERVE_DATABASE_URL`, `OBSERVE_API_KEY`, `CRON_SECRET`). Two things still block a working first
deploy from a clone:
- the Supabase root CA (`supabase-ca.crt`) is not in the repository, so a clone has no file for
  `sslrootcert=/var/task/supabase-ca.crt`, and the function cannot start with a verified connection;
- `deploy/vercel/package.json` asks for `next-observer ^0.3.85`, which also allows 0.3.85, without the defaults.

## Design
- `deploy/vercel/supabase-ca.crt`: Supabase's public root certificate ("Supabase Root 2021 CA", valid to 2031-04-26,
  SHA-256 80:70:25:AD:…:CA:FA), the same file the droplet and the test project use. It is a public CA certificate,
  not a secret; a database elsewhere ignores it.
- `deploy/vercel/package.json`: `next-observer ^0.3.86`.
- `deploy/vercel/README.md`, on top: the button. Its link is
  `https://vercel.com/new/clone?repository-url=https://github.com/ataztech910/nextjs-observe/tree/master/deploy/vercel`
  `&project-name=next-observer&repository-name=next-observer&env=OBSERVE_DATABASE_URL,OBSERVE_API_KEY,CRON_SECRET`
  `&envDescription=…&envLink=<this README's Deploy section>` (URL-encoded). Step 1 then says the CA file is already in
  the folder, the variables table loses nothing, and the manual steps stay for those who deploy without the button.
- `packages/next-observer/README.md`, "On Vercel": the same button.

## Files
- `deploy/vercel/supabase-ca.crt` — new: Supabase's root CA
- `deploy/vercel/package.json` — `next-observer ^0.3.86`
- `deploy/vercel/README.md` — the button; step 1: the CA file is in the folder
- `packages/next-observer/README.md` — the button in "On Vercel"

## Out of scope
- Netlify and other platforms: they need their own serverless entry first.
- A database created by the button (Vercel's Supabase/Neon integrations): their variables have other names; later.
- The website's deploy page.

## Done when
- The link opens Vercel's clone page for `deploy/vercel` with the three variables asked (checked from the branch's
  link before merge, by opening it; after merge the owner clicks it once, end to end, with the test Supabase).
- The test project `next-observer-accept`, deployed from the branch's folder unchanged (its own `supabase-ca.crt`):
  cold start answers, ingest with the key 200, cron 200.
- Scope check passes.

## Later
- Deploy buttons for other platforms; a database made by the button.

Max lines: 80
Status: approved
