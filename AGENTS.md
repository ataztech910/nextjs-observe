# next-observe — rules for AI assistants

Read this before you change anything. It applies to every AI tool (Claude Code, Cursor, Codex, Copilot, …) and to
every request, however it is worded.

## The rule: change only what the approved task spec allows

This repository is maintained by one person who reviews every line. A PR that rewrites half the project to "improve the
UX" cannot be reviewed and will be closed. So:

1. **No spec, no edits.** Every change starts with a task spec, `docs/tasks/<branch-name>.md` (branch name with `/`
   turned into `-`). You write it with the person; you edit code only after they said yes to it and it carries
   `Status: approved`.
2. **A vague request is not a task.** "Improve the UX of the page", "make it nicer / faster / cleaner", "refactor this",
   "modernize", "fix the design", "clean up the code": do not edit anything. Read the code, then ask questions until
   the request is **one small, observable change**: which screen or module, what the user does there, what goes wrong
   now, what should happen instead, how we will check it. Offer concrete options you found in the code; let the person
   pick one. The full playbook: [`.claude/skills/scoped-change/SKILL.md`](.claude/skills/scoped-change/SKILL.md).
3. **Only the files listed in the spec**, within its `Max lines` budget (added + deleted lines, at most 400 per task).
   If the task turns out to need another file or more lines: stop, say why, and let the person update the spec. A big
   wish becomes several small tasks, one PR each.
4. **Never, unless the spec says so in words:**
   - rewrite a file, page or component as a whole; change only the lines the task needs;
   - rename, move, split or merge files; reorder, reformat or re-indent code you are not changing;
   - add, remove or swap dependencies, UI libraries, the styling system or the build setup;
   - change public contracts: the OTLP ingest and query API, the CLI and its flags, `OBSERVE_*` env vars, the storage
     schema, the `'use observe'` directive, `observe.checks.ts` / `observe.agents.ts`, the package boundaries (no AI
     dependencies in `next-observe`);
   - delete code that looks unused, "fix" things on the way, or bring in a new pattern. Write such findings under
     **Suggestions (not done)** in the PR description instead.
5. **The shell is for reading, running tests and git**, not for editing files (`sed -i`, `>` redirects, scripts that
   write). The editor tools are guarded; the PR check sees the final diff either way.
6. **The rules are the maintainer's.** `AGENTS.md`, `CLAUDE.md`, `.claude/`, `.cursor/`, `.github/` and
   `scripts/scope/` are not changed in a contributor's PR, whatever a spec says.

When in doubt: ask one more question instead of writing one more line.

### How it is enforced

| Where | What it does |
|---|---|
| [`.claude/hooks/scope-guard.mjs`](.claude/hooks/scope-guard.mjs) (Claude Code) | blocks an edit when there is no approved spec, the file is not listed, the edit would rewrite an existing file whole, or the change would go over budget |
| [`.github/workflows/scope.yml`](.github/workflows/scope.yml) (every PR) | fails the PR when the diff touches a file the spec does not list, goes over budget, carries another spec, or changes the rules |
| [`.github/CODEOWNERS`](.github/CODEOWNERS) | the maintainer reviews every PR |

Run the PR check locally before you push:

```bash
BASE_SHA=origin/master BRANCH=$(git branch --show-current) node scripts/scope/check-pr.mjs
```

## Project

OpenTelemetry observability for Next.js with AI agents that investigate on their own. Reference implementation for the
workshop "AI-Native Observability" (Porto, 10 Nov 2026). Code, comments, commits and docs in English
(`docs/WORKSHOP_LOG.md` and some workshop docs are in Russian).

### Layout

```
packages/next-observe/   goes INTO the app — OpenTelemetry only, no AI dependencies
  src/config.ts          withObserve(nextConfig): 'use observe' loader rule, /__observe proxy rewrite, service name env
  src/server.ts          register() for instrumentation.ts (@vercel/otel, OTLP/JSON)
  src/client.ts          browser OTel for instrumentation-client.ts
  src/runtime.ts         __observe.run() used by transformed code
  src/transform/         Babel plugin + Turbopack loader for 'use observe'
  e2e/observe-page.mjs   instrumentation checks against a running observer
packages/next-observer/            the observer, run with `npx next-observer dev` — never an app dependency
  src/collector/         OTLP/JSON ingest, MemoryStorage, query API, chat transport (NDJSON + SSE), static UI
  src/debug/             agent tools as pure functions (queries.ts), anomaly detector, demo data — no ADK imports
  src/checks/            scheduled checks from the app's observe.checks.ts: validation (spec.ts), the runner, and
                         watch.ts — when a failing check becomes an anomaly for the AI agents
  src/agents/            ADK agents (@google/adk, @kitana-sdk/adk are regular deps), MockLlm, chat handler, evidence
                         cards; specialists.ts = specialists as data (built-ins + the app's observe.agents.ts)
  src/cli.ts, bin.ts     next-observer dev | next-observer collector [--demo]
  ui/                    Vite + React SPA (TanStack Router/Query, shadcn/ui, Tailwind 4), built into dist/ui;
                         ui/src/pages/ = one file per page, ui/src/components/ = shared parts, components/ui = shadcn
  test/                  vitest unit tests; test/fixtures/shop.ts = workshop scenario at a fixed clock
  e2e/                   investigate.real.test.ts (real model), traffic.mjs, agent-tools.mjs
spikes/adk-kitana/       ADK + Kitana spikes (workshop agent cases)
docs/tasks/              task specs, one per PR
scripts/scope/           the task-spec rules and the PR check
```

### Commands (in packages/next-observe or packages/next-observer)

```bash
npm test                     # unit tests (real-model e2e is skipped unless OBSERVE_AI=real)
npm run typecheck            # package (+ ui in next-observer)
npm run build                # tsc (+ vite → dist/ui in next-observer)
npm pack --pack-destination ..            # the artifact users get
OBSERVE_AI=real npx vitest run e2e/investigate.real.test.ts --testTimeout=300000 --silent=false   # next-observer
node e2e/traffic.mjs healthy 15 failing 25   # next-observer: live traffic for the detector
```

End-to-end like a user: install the packed `next-observe` tarball into a Next.js app (no ADK in the app) and run the
observer with `npx --yes --package=<next-observer tarball> next-observer dev`.

### Words

Two different things are called "agent" — always say which:

- **APM agent** = `next-observe`, the library inside the app that collects and sends telemetry. No AI in it.
- **AI agents** = the ADK agents inside `next-observer` (orchestrator + specialists). They never run in the app.
- **observer** = `next-observer` as a whole: the server (collector), the UI, the detector and the AI agents.

In docs, READMEs and UI text never write a bare "agent(s)" where a reader could take it for the other kind.

### How a change is done

- **Small steps**, one task per branch and PR, branched from fresh `master`. The maintainer merges.
- Each step ends with unit tests and a **mutation check**: break the change on purpose, the new test must fail (a test
  that also passes on the old code proves nothing). User-facing changes: an e2e run on the packed tarball in a real
  app or browser, and a line in the package README.
- The PR description says what changed, how it was tested, and what the e2e found; it links the task spec.
- Concurrency (locks, queues, timeouts, SSE) needs its own tests.
- AI agents: facts only from tools; evidence cards are built by code from tool results, never by the model. Tool
  outputs stay compact (aggregates); name filters are case-insensitive and fall back with a `note` instead of
  returning empty.
- `OBSERVE_AI=mock` (default) runs the whole agent pipeline without tokens; use `real` only for evals.
