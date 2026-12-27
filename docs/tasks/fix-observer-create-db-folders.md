# The observer creates the folders of its database files

Asked: "да" (option 1 after the instrument-next-app e2e: a fresh site's `npm run observe` fails with "unable to open
database file")

## Why

A site owner, or a teammate on a fresh clone, runs `npm run observe` with `--trace-db .observe/traces.db
--semantic-db .observe/semantic.db`, as the new instrument-next-app skill sets up. `.observe/` is in `.gitignore` and
does not exist yet, so the observer exits at once with `ERR_SQLITE_ERROR` "unable to open database file". Only
`start`'s own data directory is created today. The observer should create the missing folders of `--trace-db`,
`--semantic-db` and `--auth-db` before it opens them (mode 0700, like the data directory).

## Files

- `packages/next-observer/src/cli.ts`: in `start()`, next to the data-directory `mkdir`, create the parent folders of
  `traceDb`, `semanticDb` and `authDb`
- `packages/next-observer/test/cli.test.ts`: a collector with `--trace-db` and `--semantic-db` in a folder that does
  not exist yet starts, and both files are created
- `packages/next-observer/README.md`: one line on the `--trace-db` / `--semantic-db` flags (the folder is created)

## Out of scope

- `--capture-dir` and `--performance-report-dir`, which have their own handling
- The instrument-next-app skill (its own PR, after this one)
- Any change to paths, defaults or permissions of existing files

## Done when

- The new test passes. Mutation: remove the `mkdir` → it fails with "unable to open database file".
- next-observer `npm test` and `npm run typecheck` pass.
- e2e on the packed tarball: in the scratch shop from the skill e2e, delete `.observe/` and run its `observe` script
  against the tarball. The observer starts, and `.observe/` holds the trace, auth and semantic files.

## Later

- `'use observe'` on a route handler (`POST`) shows up as "render POST": the transform takes capitalized names for
  components

Max lines: 50
Status: approved
