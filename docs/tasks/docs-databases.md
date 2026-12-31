# Docs: the Databases page, with a screenshot of Settings → Database

Asked: "так - так как сайт это документация то там нужно подробно все фичи и как их использовать со скриншотами".
Third page of the design's Production group (On a server, Owner and sign-in, Databases, Run archives).

## Why
The owner wants to know where the observer keeps its data, and how to put all of it into one PostgreSQL database
(Supabase works), so a host without a lasting disk, or several observers, can share it. The site has no page on
`OBSERVE_STORAGE` / `OBSERVE_DATABASE_URL`, the per-layer overrides, Supabase connection strings, moving traces
(`migrate-traces`, Settings → Database), or what a new owner database means. The package README is partly outdated:
it says settings stay in SQLite, while the code now keeps records in PostgreSQL too.

## Files
- `website/scripts/screenshots.mjs` — a `settings-database` shot on the main observer: **Settings → Database** with
  PostgreSQL / Supabase chosen, a connection URL typed in (a password field, so masked) and **Copy existing traces
  and metrics, then switch** chosen; nothing is submitted. No stand and no database needed.
- `website/docs/databases.md` — new page. The default: three SQLite files in the data folder and what each holds. One
  database for everything: `OBSERVE_STORAGE=postgres` + `OBSERVE_DATABASE_URL` puts the owner, the records (settings,
  integrations, alerts, boards, checks, AI settings, Semantic) and the telemetry into the schemas `observer_auth`,
  `observer_records` and `observer_telemetry`; every observer on it shares them; the role must be able to create those
  schemas; what stays on disk (run archives). Supabase: a direct connection or the session pooler for a long-running
  observer, the transaction pooler with its CA on Vercel, `sslmode=verify-full`. One layer elsewhere:
  `OBSERVE_{AUTH,RECORDS,TELEMETRY}_STORAGE` / `_DATABASE_URL`, which win over the common one; the start stops
  with a message naming the variable, never the URL. Retention in PostgreSQL. Moving: a new owner database means a new
  owner; `migrate-traces --from` copies traces and keeps their IDs; **Settings → Database** switches only traces and
  metrics while the observer runs (connect, or copy then switch; ingest answers 503 during the copy), and is
  read-only when the environment sets the database. ClickHouse is left out, as decided.
- `website/sidebars.ts` — `databases` in Production, after Owner and sign-in (the design's order).
- `website/static/img/docs/settings-database.png` — new

## Out of scope
- Any change to the observer, and fixing the README (a suggestion in the PR).
- ClickHouse.
- A screenshot of the screen fixed by the environment (it needs a live PostgreSQL).
- Retaking the other shots.

## Done when
- `npm run screenshots -- settings-database` writes the PNG and leaves no observer and no temp folder.
- Every statement on the page is checked against the code (`storage/client.ts`, `cli.ts`, `settings/telemetry.ts`,
  `storage/postgres-*`, `collector/postgres-*`, `auth/postgres-owner-data.ts`, `settings-page.tsx`, `deploy/vercel`).
- `npm run build` in `website/` passes. The page is checked in the browser and the image loads.

## Later
- The README's PostgreSQL section: settings and module data now go to PostgreSQL too.
- APM agent, Deploy, Reference pages.

Max lines: 220
Status: approved
