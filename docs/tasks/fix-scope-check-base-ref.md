# The PR check runs on PRs opened before it was merged

Asked: "смержим все ПРы" — PR #196 failed its scope check with "Cannot find module scripts/scope/check-pr.mjs".

## Why

For a PR opened before the check landed, GitHub still sends the old `base.sha` (master before #203). The workflow took
the checker from that commit, found none, fell back to the PR branch, found none there either, and crashed instead of
checking. The checker now comes from the base branch as it is now, and a missing checker fails with a clear message.

## Files
- `.github/workflows/scope.yml` — checker and diff base from `base.ref`, clear error without a checker

## Out of scope
- The check's rules (`scripts/scope/`).

## Done when
- The scope check on this PR and, after merge, a re-run on #196 report instead of crashing.

Max lines: 20
Status: approved
