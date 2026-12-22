#!/usr/bin/env node
// Claude Code PreToolUse hook: an AI assistant edits only what the approved task spec allows.
// Exit 2 blocks the tool call and shows stderr to the model. Rules: AGENTS.md, skill: .claude/skills/scoped-change.
// Maintainer: SCOPE_GUARD=off (e.g. in your own .claude/settings.local.json "env") turns it off; the PR check still runs.

import fs from 'node:fs';
import path from 'node:path';
import {
  HARD_MAX_LINES,
  SPEC_DIR,
  countedLines,
  isAllowed,
  isCounted,
  isGuardPath,
  normalize,
  parseNumstat,
  parseSpec,
  specPathForBranch,
  tryGit,
} from '../../scripts/scope/spec.mjs';

const SKILL = '.claude/skills/scoped-change/SKILL.md';
const TAIL =
  'Do not work around this (no shell edits, no other tools). Stop and talk to the person: ' +
  `follow ${SKILL}.`;

function block(reason) {
  process.stderr.write(`Scope guard blocked this edit: ${reason}\n${TAIL}\n`);
  process.exit(2);
}

function lineCount(text) {
  if (!text) return 0;
  return text.split('\n').length - (text.endsWith('\n') ? 1 : 0);
}

/** The path with symlinks resolved (/var → /private/var on macOS), also for a file that does not exist yet. */
function realPath(p) {
  let dir = p;
  const rest = [];
  while (!fs.existsSync(dir) && path.dirname(dir) !== dir) {
    rest.unshift(path.basename(dir));
    dir = path.dirname(dir);
  }
  return path.join(fs.realpathSync(dir), ...rest);
}

function readLines(file) {
  try {
    return lineCount(fs.readFileSync(file, 'utf8'));
  } catch {
    return 0;
  }
}

/** Added + deleted lines this tool call will add to the diff, at most. */
function editSize(tool, input) {
  switch (tool) {
    case 'Write':
      return lineCount(input.content);
    case 'Edit':
      return lineCount(input.old_string) + lineCount(input.new_string);
    case 'MultiEdit':
      return (input.edits ?? []).reduce((s, e) => s + lineCount(e.old_string) + lineCount(e.new_string), 0);
    case 'NotebookEdit':
      return 2 * lineCount(input.new_source);
    default:
      return 0;
  }
}

function main(input) {
  if (process.env.SCOPE_GUARD === 'off') return;
  const tool = input.tool_name;
  const args = input.tool_input ?? {};
  const target = args.file_path ?? args.notebook_path;
  if (!target) return;

  const start = process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd();
  const root = tryGit(start, ['rev-parse', '--show-toplevel'])?.trim();
  if (!root) return;
  const abs = realPath(path.resolve(input.cwd || start, target));
  const rel = normalize(path.relative(realPath(root), abs));
  if (rel.startsWith('..') || path.isAbsolute(rel)) return; // outside the repo

  const branch = tryGit(root, ['branch', '--show-current'])?.trim();
  if (!branch || branch === 'master' || branch === 'main')
    block(`you are on "${branch || 'a detached HEAD'}". Every task gets its own branch: \`git checkout -b <task-name>\`.`);

  const specPath = specPathForBranch(branch);
  if (rel === specPath) return; // writing the spec itself is how a task starts
  if (rel.startsWith(`${SPEC_DIR}/`)) block(`${rel} is another task's spec; this task's spec is ${specPath}.`);

  const specFile = path.join(root, specPath);
  if (!fs.existsSync(specFile))
    block(`there is no task spec yet (${specPath}). Ask the questions, write the spec, get the person's yes first.`);
  const spec = parseSpec(fs.readFileSync(specFile, 'utf8'));
  if (spec.errors.length) block(`the task spec ${specPath} is not valid: ${spec.errors.join('; ')}.`);
  if (!spec.approved)
    block(`the task spec ${specPath} is not approved. Show it to the person; write "Status: approved" only after they say yes.`);

  if (isGuardPath(rel)) block(`${rel} holds the AI rules and their checks; only the maintainer changes it.`);
  if (!isAllowed(rel, spec, specPath))
    block(
      `${rel} is not in the task spec. Allowed: ${spec.files.join(', ')}. ` +
        'If the task really needs this file, explain why and ask the person to add it to the spec.',
    );

  const base =
    tryGit(root, ['merge-base', 'HEAD', 'origin/master'])?.trim() ||
    tryGit(root, ['merge-base', 'HEAD', 'master'])?.trim() ||
    'HEAD';
  const existedBefore = tryGit(root, ['cat-file', '-e', `${base}:${rel}`]) !== null;
  if (tool === 'Write' && existedBefore)
    block(`writing ${rel} whole would rewrite an existing file. Change only the lines the task needs, with Edit.`);

  if (!isCounted(rel)) return;
  const tracked = parseNumstat(tryGit(root, ['diff', '--numstat', '--no-renames', base]) ?? '');
  const untracked = (tryGit(root, ['ls-files', '--others', '--exclude-standard']) ?? '')
    .split('\n')
    .filter(Boolean)
    .map((file) => ({ file, lines: readLines(path.join(root, file)) }));
  const used = countedLines([...tracked, ...untracked]);
  const next = used + editSize(tool, args);
  const limit = Math.min(spec.maxLines, HARD_MAX_LINES);
  if (next > limit)
    block(
      `this edit would bring the change to about ${next} changed lines; the task spec allows ${limit}. ` +
        'Make the change smaller, or tell the person what is left and ask whether to split it into another task.',
    );
}

let raw = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => (raw += chunk));
process.stdin.on('end', () => {
  let input;
  try {
    input = JSON.parse(raw);
  } catch {
    return; // not a hook call
  }
  main(input);
});
