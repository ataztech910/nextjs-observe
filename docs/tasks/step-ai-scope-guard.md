# AI assistants change only what an approved task spec allows

Asked: "мне нужно создать скилы и правила и спецификации для проекта так чтобы аи с его стороны делал только нужные
вещи даже если запрос будет типа - улучшить UX на странице - аи должен блокировать переписывание страницы и начать
задавать вопросы ведущие к точечным изменениям"

## Why

A new contributor works with an AI assistant. Experience shows the assistant answers any request, even "improve the UX
of the page", by rewriting half the project, which cannot be reviewed. Every change now starts with a task spec the
person approves (exact files and a line budget); vague requests get questions and small options instead of a rewrite.
This step brings the rules and their enforcement; the project specs (contracts per area) are the next step.

## Files
- `AGENTS.md` — new: the rules for every AI tool + the project notes moved from CLAUDE.md
- `CLAUDE.md` — imports AGENTS.md; the owner's own notes in a "Maintainer only" section
- `.claude/skills/scoped-change/SKILL.md` — new: the playbook from a vague request to an approved spec
- `.claude/hooks/scope-guard.mjs` — new: Claude Code hook that blocks edits outside the spec
- `.claude/settings.json` — new: registers the hook
- `.cursor/rules/scope.mdc` — new: points Cursor at the rules
- `.github/copilot-instructions.md` — new: points Copilot at the rules
- `.github/workflows/scope.yml` — new: PR check
- `.github/CODEOWNERS` — new: the maintainer reviews every PR
- `.github/pull_request_template.md` — new: spec link, testing, suggestions not done
- `scripts/scope/spec.mjs` — new: spec parsing and the shared rules
- `scripts/scope/check-pr.mjs` — new: the PR check
- `scripts/scope/scope.test.mjs` — new: tests for the hook and the PR check
- `README.md` — the table points at AGENTS.md
- `.gitignore` — ignore `.claude/settings.local.json`

## Out of scope
- Project specs per area (contracts and invariants of the APM agent, collector, storage, AI agents, UI): next step.
- Branch protection on GitHub (required check, code owner review): a repository setting, done by the owner.
- Any change to the packages.

## Done when
- `node --test scripts/scope/scope.test.mjs` passes; each guarded rule fails its test when broken on purpose.
- The PR check runs on this PR and reports (owner's PR: report only).

## Later
- Project specs in `docs/specs/`, linked from AGENTS.md.

This setup step is larger than any task may be (about 1000 lines, over the 400 limit it introduces). It is the owner's
PR, so the check reports the overrun instead of failing.

Max lines: 400
Status: approved
