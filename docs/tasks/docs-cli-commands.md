# Docs: the CLI commands page of a new Reference group

Asked: "так - так как сайт это документация то там нужно подробно все фичи и как их использовать со скриншотами".
Reference has two pages: CLI commands (this one) and Environment variables (next).

## Why
The observer's commands are spread over the how-to pages and the package README; `next-observer --help` lists them
but not where each one is explained. A reader who sees a command in a page has no one place to look up its flags and
defaults.

## Files
- `website/docs/cli-commands.md` — new page. How to run it (`npx next-observer@^0.3 …`, `--help` / `-h`, an unknown command or flag prints the error and the help with exit code 1). One section per command, each with its synopsis, flags with defaults (from `parseCliArgs` and the command's own parser), what it does in two or three lines and a link to its how-to page: `start` (the default; the data folder, the owner), `init` (`--root`, `--proxy`), `dev` (`--root`, `--port`, `-- <next dev args>`), `collector` (`--host`, `--port`, `--api-key`, `--ui-password`, `--auth-db`, `--trace-db`, `--trace-retention-days`, `--semantic-db`, `--capture-dir`, `--performance-report-dir`, `--demo`), `owner reset-password` (`--auth-db`, the password from stdin), `migrate-traces --from`, `playwright-runner setup`, `registration-server`, `task-worker [--once]` (its required variables). A flag that also has a variable names it; the full list of variables goes to the next page.
- `website/sidebars.ts` — a Reference group after Deploy, with `cli-commands`.

## Out of scope
- Any change to the CLI or its help text.
- The Environment variables page (the next step); until it exists this page names variables without linking there.
- The APM agent (next-observe) has no CLI of its own; not on this page.
- New screenshots (a terminal reference; the how-to pages have the screens).

## Done when
- Every command and flag matches `src/cli.ts` (`HELP`, `parseCliArgs`, `run`) and `src/tasks/worker.ts`; the published
  `next-observer@0.3` prints the same help as master's build.
- `npm run build` in `website/` passes. In the browser: the Reference group after Deploy, one anchor per command, every
  link resolves.

## Later
- Environment variables (the last page of Reference); The UI → Recorded traffic.

Max lines: 220
Status: approved
