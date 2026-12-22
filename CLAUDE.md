@AGENTS.md

# Claude Code

- Before any change, use the **scoped-change** skill (`.claude/skills/scoped-change/SKILL.md`), whatever the request
  sounds like. The scope guard hook (`.claude/settings.json`) holds you to the approved task spec; when it blocks an
  edit, explain the block to the person instead of working around it.
- Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

# Maintainer only

Notes for the repository owner's own sessions. A contributor's assistant ignores this section.

- The owner may turn the scope guard off for their own sessions: `"env": { "SCOPE_GUARD": "off" }` in
  `.claude/settings.local.json` (not in git), or `SCOPE_GUARD=off` in the shell. The PR check only reports on the
  owner's PRs.
- Workshop: `docs/WORKSHOP_LOG.md` (every workshop step in Russian; product steps do not go there) and
  `docs/WORKSHOP_PLAN.md`. Test bench: `../vercel-otel-test`; workshop app: `../workshop-ai-observability` (Porto Shop).
- Git hooks on the owner's machine: pre-commit runs an AI review and may block (fix the findings, never `--no-verify`
  on your own); pre-push blocks pushes to `master`. If a hook moves a commit to another branch, stop and adapt.

## Kitana (the owner's package, ../../../kitana/_sdk/kitana)

- Publish only with `pnpm publish` from `packages/<name>` — `workspace:` ranges break `npm publish` (0.1.8/0.1.9 were).
- Verify a release on the packed tarball against the previous version with the real CLI before publishing.
- The tool protocol prompt must say the functions are a text protocol, not the model's native tools (`claude -p` is an
  agent with its own tools).
