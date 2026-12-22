// Task specs: the contract between a person and an AI assistant about what one change may touch.
// Shared by the Claude Code hook (.claude/hooks/scope-guard.mjs) and the PR check (check-pr.mjs),
// so both apply the same rules. No dependencies: runs with plain `node`.

import { execFileSync } from 'node:child_process';
import path from 'node:path';

export const SPEC_DIR = 'docs/tasks';
/** A spec may not ask for more than this; a bigger change is split into several tasks. */
export const HARD_MAX_LINES = 400;
/** Changing these needs the maintainer, whatever a spec says. */
export const GUARD_PATHS = ['AGENTS.md', 'CLAUDE.md', '.claude/', '.cursor/', '.github/', 'scripts/scope/'];
/** Not counted against the line budget: generated, binary or the spec itself. */
const UNCOUNTED = [/(^|\/)package-lock\.json$/, /^docs\/tasks\//, /^docs\/screenshots\//];

/** The spec of the task on `branch`: docs/tasks/<branch>.md, with characters unsafe in a file name turned into '-'. */
export function specPathForBranch(branch) {
  return `${SPEC_DIR}/${branch.replace(/[^A-Za-z0-9._-]+/g, '-')}.md`;
}

/**
 * Reads the parts of a spec the tools enforce:
 *   ## Files            bullets, one repo-relative path each (`- path` or "- `path` — why")
 *   Max lines: N        added + deleted lines the whole change may have
 *   Status: approved    set only after the person said yes to the spec
 */
export function parseSpec(text) {
  const files = [];
  const errors = [];
  let inFiles = false;
  let maxLines = null;
  let approved = false;

  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (/^#{1,6}\s/.test(line)) {
      inFiles = /^#{1,6}\s+files\s*$/i.test(line);
      continue;
    }
    const max = /^max lines:\s*(\d+)\s*$/i.exec(line);
    if (max) maxLines = Number(max[1]);
    if (/^status:\s*approved\s*$/i.test(line)) approved = true;
    if (inFiles && line.startsWith('- ')) {
      const item = line.slice(2).trim();
      const ticked = /^`([^`]+)`/.exec(item);
      const file = normalize(ticked ? ticked[1] : item.split(/\s/)[0]);
      if (file) files.push(file);
    }
  }

  if (files.length === 0) errors.push('the spec lists no files under "## Files"');
  if (files.some((f) => f.endsWith('/') || f.includes('*')))
    errors.push('list files one by one: folders and wildcards are not allowed under "## Files"');
  if (maxLines === null) errors.push('the spec has no "Max lines: N" line');
  else if (maxLines > HARD_MAX_LINES)
    errors.push(`"Max lines: ${maxLines}" is over the limit of ${HARD_MAX_LINES}: split the task into smaller ones`);

  return { files, maxLines, approved, errors };
}

export function normalize(file) {
  return file.replace(/\\/g, '/').replace(/^\.\//, '').trim();
}

export function isGuardPath(file) {
  return GUARD_PATHS.some((p) => (p.endsWith('/') ? file.startsWith(p) : file === p));
}

/** May the task change `file`? Its own spec, a listed file, or the lockfile next to a listed package.json. */
export function isAllowed(file, spec, specPath) {
  if (file === specPath) return true;
  if (spec.files.includes(file)) return true;
  if (path.posix.basename(file) === 'package-lock.json') {
    return spec.files.includes(path.posix.join(path.posix.dirname(file), 'package.json'));
  }
  return false;
}

export function isCounted(file) {
  return !UNCOUNTED.some((re) => re.test(file));
}

/** Parses `git diff --numstat --no-renames` output into { file, lines } (binary files count 0). */
export function parseNumstat(out) {
  return out
    .split('\n')
    .filter(Boolean)
    .map((row) => {
      const [added, deleted, ...rest] = row.split('\t');
      const lines = added === '-' ? 0 : Number(added) + Number(deleted);
      return { file: rest.join('\t'), lines };
    });
}

export function countedLines(entries) {
  return entries.filter((e) => isCounted(e.file)).reduce((sum, e) => sum + e.lines, 0);
}

export function git(cwd, args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
}

export function tryGit(cwd, args) {
  try {
    return git(cwd, args);
  } catch {
    return null;
  }
}
