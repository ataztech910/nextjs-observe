Before changing any file in this repository, read and follow `AGENTS.md` (repository root) and the playbook in
`.claude/skills/scoped-change/SKILL.md`.

In short: no edits without an approved task spec `docs/tasks/<branch-name>.md`; a vague request ("improve the UX",
"refactor", "clean up") gets questions and 2–4 small options, not a rewrite; touch only the files the spec lists,
within its `Max lines`; never rewrite a file whole, rename, reformat, add dependencies or change public contracts on the
way. Every PR is checked against its spec in CI (`.github/workflows/scope.yml`).
