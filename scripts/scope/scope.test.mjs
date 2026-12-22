// node --test scripts/scope/scope.test.mjs
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, beforeEach, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { checkChange } from './check-pr.mjs';
import { parseSpec, specPathForBranch } from './spec.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const HOOK = path.join(here, '../../.claude/hooks/scope-guard.mjs');
const TEN = Array.from({ length: 10 }, (_, i) => `line ${i + 1}`).join('\n') + '\n';

let repo;
const dirs = [];
const sh = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const write = (file, text) => {
  fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
  fs.writeFileSync(path.join(repo, file), text);
};
const commitAll = (msg) => {
  sh('add', '-A');
  sh('commit', '-q', '-m', msg);
};

function spec({ files = ['src/a.txt'], max = 10, approved = true } = {}) {
  return [
    '# Task',
    '',
    '## Files',
    ...files.map((f) => `- \`${f}\` — why`),
    '',
    '## Out of scope',
    '- everything else',
    '',
    `Max lines: ${max}`,
    approved ? 'Status: approved' : 'Status: draft',
    '',
  ].join('\n');
}

function hook(tool, input, env = {}) {
  const r = spawnSync('node', [HOOK], {
    input: JSON.stringify({ tool_name: tool, tool_input: input, cwd: repo }),
    env: { ...process.env, CLAUDE_PROJECT_DIR: repo, SCOPE_GUARD: '', ...env },
    encoding: 'utf8',
  });
  return { code: r.status, err: r.stderr };
}
const edit = (file, old_string = 'line 1\n', new_string = 'line one\n') =>
  hook('Edit', { file_path: path.join(repo, file), old_string, new_string });

beforeEach(() => {
  repo = fs.mkdtempSync(path.join(os.tmpdir(), 'scope-'));
  dirs.push(repo);
  // No git hooks in the throwaway repo: a template or global hook (an AI review on commit, say) would run on every commit.
  const noHooks = fs.mkdtempSync(path.join(os.tmpdir(), 'scope-nohooks-'));
  dirs.push(noHooks);
  sh('init', '-q', '-b', 'master', `--template=${noHooks}`);
  sh('config', 'core.hooksPath', noHooks);
  sh('config', 'user.email', 'test@example.com');
  sh('config', 'user.name', 'test');
  write('src/a.txt', TEN);
  write('src/b.txt', TEN);
  write('AGENTS.md', '# rules\n');
  commitAll('base');
  sh('checkout', '-q', '-b', 'task/x');
});
after(() => dirs.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));

describe('parseSpec', () => {
  test('reads files, budget and approval', () => {
    const s = parseSpec(spec({ files: ['src/a.txt', './src/b.txt'], max: 50 }));
    assert.deepEqual(s.files, ['src/a.txt', 'src/b.txt']);
    assert.equal(s.maxLines, 50);
    assert.equal(s.approved, true);
    assert.deepEqual(s.errors, []);
  });
  test('only bullets under "## Files" count as files', () => {
    assert.deepEqual(parseSpec(spec()).files, ['src/a.txt']);
  });
  test('rejects folders, wildcards, a missing budget and a budget over the hard limit', () => {
    assert.equal(parseSpec(spec({ files: ['src/'] })).errors.length, 1);
    assert.equal(parseSpec(spec({ files: ['src/*.txt'] })).errors.length, 1);
    assert.equal(parseSpec('## Files\n- a\n').errors.length, 1);
    assert.match(parseSpec(spec({ max: 401 })).errors[0], /split the task/);
  });
  test('a draft is not approved', () => {
    assert.equal(parseSpec(spec({ approved: false })).approved, false);
  });
  test('the spec path comes from the branch name', () => {
    assert.equal(specPathForBranch('task/x'), 'docs/tasks/task-x.md');
  });
});

describe('Claude Code hook', () => {
  test('blocks edits on master', () => {
    sh('checkout', '-q', 'master');
    const r = edit('src/a.txt');
    assert.equal(r.code, 2);
    assert.match(r.err, /own branch/);
  });
  test('without a spec only the spec itself may be written', () => {
    assert.equal(edit('src/a.txt').code, 2);
    assert.match(edit('src/a.txt').err, /no task spec yet/);
    assert.equal(hook('Write', { file_path: path.join(repo, 'docs/tasks/task-x.md'), content: spec() }).code, 0);
  });
  test('a draft spec blocks edits', () => {
    write('docs/tasks/task-x.md', spec({ approved: false }));
    assert.match(edit('src/a.txt').err, /not approved/);
  });
  test('allows a small edit of a listed file', () => {
    write('docs/tasks/task-x.md', spec());
    assert.equal(edit('src/a.txt').code, 0);
  });
  test('blocks a file that is not listed', () => {
    write('docs/tasks/task-x.md', spec());
    const r = edit('src/b.txt');
    assert.equal(r.code, 2);
    assert.match(r.err, /not in the task spec/);
  });
  test('blocks rewriting an existing file with Write, allows creating a listed new one', () => {
    write('docs/tasks/task-x.md', spec({ files: ['src/a.txt', 'src/new.txt'] }));
    assert.match(hook('Write', { file_path: path.join(repo, 'src/a.txt'), content: 'x\n' }).err, /rewrite an existing/);
    assert.equal(hook('Write', { file_path: path.join(repo, 'src/new.txt'), content: 'x\n' }).code, 0);
  });
  test('counts the lines already changed against the budget', () => {
    write('docs/tasks/task-x.md', spec({ max: 10 }));
    // already changed: 3 lines replaced = 3 added + 3 deleted = 6
    write('src/a.txt', TEN.replace('line 1', 'one').replace('line 2', 'two').replace('line 3', 'three'));
    assert.equal(edit('src/a.txt', 'line 4\n', 'four\n').code, 0); // 6 + 2 = 8
    assert.equal(edit('src/a.txt', 'line 4\nline 5\n', 'four\nfive\n').code, 0); // 6 + 4 = 10, the limit
    const over = edit('src/a.txt', 'line 4\nline 5\nline 6\n', 'x\ny\nz\n'); // 6 + 6 = 12
    assert.equal(over.code, 2);
    assert.match(over.err, /allows 10/);
  });
  test('the rules themselves stay out of reach even when listed', () => {
    write('docs/tasks/task-x.md', spec({ files: ['AGENTS.md'] }));
    assert.match(edit('AGENTS.md', '# rules\n', '# no rules\n').err, /only the maintainer/);
  });
  test("another task's spec is out of reach", () => {
    write('docs/tasks/task-x.md', spec());
    assert.equal(hook('Write', { file_path: path.join(repo, 'docs/tasks/other.md'), content: 'x' }).code, 2);
  });
  test('SCOPE_GUARD=off lets the maintainer work without a spec', () => {
    assert.equal(hook('Edit', { file_path: path.join(repo, 'src/b.txt'), old_string: 'a', new_string: 'b' }, { SCOPE_GUARD: 'off' }).code, 0);
  });
  test('files outside the repo are not its business', () => {
    assert.equal(hook('Write', { file_path: path.join(os.tmpdir(), 'elsewhere.txt'), content: 'x' }).code, 0);
  });
});

describe('PR check', () => {
  const check = (byOwner = false) => checkChange({ cwd: repo, base: 'master', head: 'HEAD', branch: 'task/x', byOwner });

  test('passes a change inside its spec', () => {
    write('docs/tasks/task-x.md', spec());
    write('src/a.txt', TEN.replace('line 1', 'one'));
    commitAll('change');
    assert.deepEqual(check().problems, []);
  });
  test('fails without a spec', () => {
    write('src/a.txt', TEN.replace('line 1', 'one'));
    commitAll('change');
    assert.match(check().problems[0], /no task spec/);
  });
  test('fails a draft spec, an unlisted file and a change over budget', () => {
    write('docs/tasks/task-x.md', spec({ approved: false, max: 3 }));
    write('src/a.txt', TEN.replace('line 1', 'one').replace('line 2', 'two'));
    write('src/b.txt', TEN.replace('line 1', 'one'));
    commitAll('change');
    const p = check().problems.join('\n');
    assert.match(p, /no "Status: approved"/);
    assert.match(p, /src\/b\.txt: not listed/);
    assert.match(p, /6 changed lines; the spec allows 3/);
  });
  test('a file deleted or renamed counts as changed', () => {
    write('docs/tasks/task-x.md', spec({ max: 50 }));
    sh('mv', 'src/b.txt', 'src/c.txt');
    commitAll('rename');
    const p = check().problems.join('\n');
    assert.match(p, /src\/b\.txt: not listed/);
    assert.match(p, /src\/c\.txt: not listed/);
  });
  test('the rules are off limits for contributors, not for the owner', () => {
    write('docs/tasks/task-x.md', spec({ files: ['AGENTS.md'] }));
    write('AGENTS.md', '# no rules\n');
    commitAll('change');
    assert.match(check().problems.join('\n'), /maintainer only/);
    assert.deepEqual(check(true).problems, []);
  });
  test('a PR carries only its own spec', () => {
    write('docs/tasks/task-x.md', spec());
    write('docs/tasks/other.md', spec());
    commitAll('change');
    assert.match(check().problems.join('\n'), /only its own task spec/);
  });
  test('the lockfile next to a listed package.json comes along', () => {
    write('pkg/package.json', '{}\n');
    write('pkg/package-lock.json', '{}\n');
    commitAll('pkg');
    sh('branch', '-f', 'master', 'HEAD');
    write('docs/tasks/task-x.md', spec({ files: ['pkg/package.json'] }));
    write('pkg/package.json', '{ "a": 1 }\n');
    write('pkg/package-lock.json', Array(500).fill('{}').join('\n'));
    commitAll('dep');
    assert.deepEqual(check().problems, []);
  });
});
