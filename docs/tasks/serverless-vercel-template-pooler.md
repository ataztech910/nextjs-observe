# Vercel template: Supabase transaction pooler and a verified TLS connection

Asked: "теперь мы готовы к проду ?" → "да" (item 2 of the list before a deploy button: the template and its README)

## Why
In acceptance test 2 the Vercel observer, deployed by `deploy/vercel/README.md`, did not start:
`(EMAXCONNSESSION) max clients reached in session mode - max clients are limited to pool_size: 15`. The README says
to use Supabase's **session pooler**, which allows `pool_size` clients for the whole database (15 here), while every
observer instance opens up to 16 connections (pools of 4 + 8 + 4) and Vercel runs several instances next to the
droplet's observer. With the **transaction pooler** (same host, port 6543) it started, took the site's traces and ran
the cron round. The observer's PostgreSQL code uses no session features (no advisory locks, LISTEN or SET), so
transaction mode needs no code change.

The README also says nothing about TLS: Supabase's certificate is signed by its own root CA, which Node does not
trust, so `sslmode=verify-full` needs that CA in a file the function can read. In the test the file was shipped with
the function and named in the URL: `sslrootcert=/var/task/supabase-ca.crt`.

## Files
- `deploy/vercel/README.md` — step 1: transaction pooler (port 6543) and why; the CA file: download it from Supabase
  (Database settings → SSL configuration), save it as `supabase-ca.crt` in this folder, and add
  `?sslmode=verify-full&sslrootcert=/var/task/supabase-ca.crt` to the URL
- `deploy/vercel/vercel.json` — `includeFiles` also ships `supabase-ca.crt`:
  `"{node_modules/next-observer/dist/ui/**,supabase-ca.crt}"`

## Out of scope
- The pools' sizes in the observer code (4 + 8 + 4): unchanged.
- `next-observer` version in `deploy/vercel/package.json` (`^0.3.85`): right once 0.3.85 is published (item 1).
- The README's "at `next build` time" note for the app's `OBSERVE_ENDPOINT` (on predictboard it is read at run
  time): not checked for every case, left as is.
- Owner setup on an empty database (item 4) and the deploy button (item 5).

## Done when
- The template from this branch, with the packed tarball in place of `^0.3.85`, deployed to the test project
  `next-observer-accept` by the new README with the CA file: cold start answers, ingest with the key 200, cron 200.
- The same deploy without `supabase-ca.crt` in the folder still builds (the glob matches nothing; a non-Supabase
  database needs no file).
- Scope check passes.

## Later
- Smaller pools per serverless instance, if many instances ever run out of transaction pooler clients.

Max lines: 30
Status: approved
