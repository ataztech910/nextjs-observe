#!/usr/bin/env node
// PR check: the diff BASE_SHA...HEAD_SHA stays inside the approved task spec docs/tasks/<BRANCH>.md.
// Env: BASE_SHA, HEAD_SHA, BRANCH, AUTHOR, OWNER. For the repository owner it only reports.
// Local run: BASE_SHA=origin/master HEAD_SHA=HEAD BRANCH=$(git branch --show-current) node scripts/scope/check-pr.mjs

import { pathToFileURL } from 'node:url';
import {
  HARD_MAX_LINES,
  SPEC_DIR,
  countedLines,
  isAllowed,
  isGuardPath,
  parseNumstat,
  parseSpec,
  specPathForBranch,
  git,
  tryGit,
} from './spec.mjs';

/** Returns the problems of the change; an empty list means it is inside its spec. */
export function checkChange({ cwd, base, head, branch, byOwner }) {
  const problems = [];
  const entries = parseNumstat(git(cwd, ['diff', '--numstat', '--no-renames', `${base}...${head}`]));
  const specPath = specPathForBranch(branch);
  const text = tryGit(cwd, ['show', `${head}:${specPath}`]);

  if (text === null) {
    problems.push(`no task spec: add ${specPath} (see .claude/skills/scoped-change/SKILL.md)`);
    return { problems, entries, specPath, used: countedLines(entries), limit: null };
  }
  const spec = parseSpec(text);
  problems.push(...spec.errors.map((e) => `${specPath}: ${e}`));
  if (!spec.approved) problems.push(`${specPath} has no "Status: approved" line`);

  for (const { file } of entries) {
    if (file.startsWith(`${SPEC_DIR}/`) && file !== specPath)
      problems.push(`${file}: a PR carries only its own task spec (${specPath})`);
    else if (isGuardPath(file) && !byOwner) problems.push(`${file}: AI rules and checks are changed by the maintainer only`);
    else if (!isAllowed(file, spec, specPath)) problems.push(`${file}: not listed under "## Files" in ${specPath}`);
  }

  const used = countedLines(entries);
  const limit = Math.min(spec.maxLines ?? 0, HARD_MAX_LINES);
  if (used > limit) problems.push(`${used} changed lines; the spec allows ${limit}`);
  return { problems, entries, specPath, used, limit };
}

function main() {
  const { BASE_SHA, HEAD_SHA = 'HEAD', BRANCH, AUTHOR = '', OWNER = '' } = process.env;
  if (!BASE_SHA || !BRANCH) {
    console.error('Set BASE_SHA and BRANCH (and HEAD_SHA, AUTHOR, OWNER in CI).');
    process.exit(1);
  }
  const byOwner = AUTHOR !== '' && AUTHOR.toLowerCase() === OWNER.toLowerCase();
  const result = checkChange({ cwd: process.cwd(), base: BASE_SHA, head: HEAD_SHA, branch: BRANCH, byOwner });

  console.log(`Task spec: ${result.specPath}`);
  console.log(`Changed lines (counted): ${result.used}${result.limit === null ? '' : ` of ${result.limit}`}`);
  for (const e of result.entries) console.log(`  ${String(e.lines).padStart(5)}  ${e.file}`);

  if (result.problems.length === 0) {
    console.log('OK: the change stays inside its task spec.');
    return;
  }
  const level = byOwner ? 'warning' : 'error';
  for (const p of result.problems) console.log(`::${level}::${p}`);
  if (byOwner) {
    console.log('Opened by the repository owner: reported only, not failed.');
    return;
  }
  console.log('The change goes beyond its task spec. Narrow it down, or agree a new spec with the maintainer.');
  process.exit(1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
