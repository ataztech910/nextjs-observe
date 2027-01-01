# next-observer README: the PostgreSQL lines that no longer hold

Asked: "README: устаревшие строки (Recommended)" — the owner's pick after the docs site was finished.

## Why
A user who reads the next-observer README on npm gets three wrong statements about PostgreSQL, and one command that
fails:

- "With Docker": with PostgreSQL "the rest (settings, boards, checks, Semantic sessions) is still kept only in
  `/data`". The Docker test of PR #318 showed all of it in `observer_records` and `/data` empty.
- "Use your own PostgreSQL": "Settings stay in the local SQLite file for now", the layer table's "Settings and module
  data (not used yet)", "creates its telemetry tables … in the `observer_telemetry` schema" (it creates three schemas),
  and "Keep your existing SQLite paths to preserve boards, checks, semantic sessions, goals and tasks".
- Its example runs `collector --trace-db ./traces.sqlite --semantic-db ./semantic.sqlite` with `OBSERVE_STORAGE=postgres`;
  `start()` refuses that: "--semantic-db names an SQLite file, but the records database is PostgreSQL … Remove
  --semantic-db."
- "Configuration": `OBSERVE_TRACE_DB` is described as "SQLite path for boards and check configuration", and
  `OBSERVE_STORAGE=postgres` as keeping only "the owner, sessions, traces and metrics" (added with the owner's yes).

## Files
- `packages/next-observer/README.md` — only those lines: the Docker paragraph's last two sentences; in "Use your own PostgreSQL" the first paragraph, the layer table's records row, the schema sentence, the example command (`npx next-observer start`, as run in the Docker test) and the sentence after it; the `OBSERVE_TRACE_DB` and `OBSERVE_STORAGE` rows. Each points to the website's Databases page for the details. The README stays under 64,000 characters (62,088 now).

## Out of scope
- The rest of the README, the website pages (already right), the code.
- "Change the telemetry database from Settings": its note that the other data "still use their local installation
  files" holds for the case that screen can change (no `OBSERVE_STORAGE` set).
- Publishing: the owner publishes to npm.

## Done when
- Every replaced statement matches `src/cli.ts` (`start`, `parseCliArgs`), `website/docs/databases.md` and the
  Docker test of PR #318 (schemas `observer_auth`, `observer_records`, `observer_telemetry`; `/data` empty).
- `wc -c` of the README is under 64,000.
- `npm pack --dry-run` in `packages/next-observer` lists the README.

## Later
- Update `/deploy` page cards; Step B (ingest keys in Settings); AI silent without a model.

Max lines: 40
Status: approved
