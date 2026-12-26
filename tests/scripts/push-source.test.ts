import assert from 'node:assert/strict';
import { execFileSync, spawnSync, type SpawnSyncReturns } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test, type TestContext } from 'node:test';

import { verifyPushSource } from '../../scripts/checks/push-source.ts';
import { gitFixtureEnvironment, withGitFixtureEnvironment } from '../helpers/git-environment.ts';
import { makeTempDir, REPO_ROOT } from '../helpers/test-utils.ts';

const CHECK = 'scripts/checks/push-source.ts';
const LEFTHOOK = path.join(REPO_ROOT, 'node_modules', '.bin', 'lefthook');
const ENVIRONMENT = gitFixtureEnvironment();
const SCRIPTS = [
  'format',
  'lint',
  'typecheck',
  'lint:md',
  'spell',
  'layers',
  'ls-lint',
  'standards:verify',
  'unused',
  'copies',
  'test',
];

function git(root: string, ...args: readonly string[]): string {
  return execFileSync('git', args, { cwd: root, env: ENVIRONMENT, encoding: 'utf8' }).trim();
}

function write(root: string, file: string, text: string): void {
  fs.writeFileSync(path.join(root, file), text);
}

function commit(root: string): string {
  git(root, 'add', '.');
  git(
    root,
    '-c',
    'user.name=Test',
    '-c',
    'user.email=test@example.invalid',
    'commit',
    '-qm',
    'test',
  );
  return git(root, 'rev-parse', 'HEAD');
}

function fixture(t: TestContext, lastCheck = 'node -e "0"'): { root: string; sha: string } {
  const root = makeTempDir('feynman-push-source-');
  t.after(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });
  git(root, 'init', '-q');
  fs.copyFileSync(path.join(REPO_ROOT, 'lefthook.yml'), path.join(root, 'lefthook.yml'));
  if (fs.existsSync(path.join(REPO_ROOT, CHECK))) {
    fs.mkdirSync(path.dirname(path.join(root, CHECK)), { recursive: true });
    fs.copyFileSync(path.join(REPO_ROOT, CHECK), path.join(root, CHECK));
  }
  write(root, 'sample.md', 'original\n');
  write(
    root,
    'package.json',
    JSON.stringify({
      scripts: {
        ...Object.fromEntries(SCRIPTS.map((name) => [name, 'node -e "0"'])),
        'test:native': lastCheck,
      },
    }),
  );
  return { root, sha: commit(root) };
}

function refInput(sha: string): string {
  return `refs/heads/topic ${sha} refs/heads/topic ${'0'.repeat(sha.length)}\n`;
}

function runHook(root: string, sha: string): SpawnSyncReturns<string> {
  return spawnSync(
    LEFTHOOK,
    ['run', 'pre-push', 'origin', 'remote', '--no-auto-install', '--no-tty'],
    {
      cwd: root,
      env: ENVIRONMENT,
      encoding: 'utf8',
      input: refInput(sha),
    },
  );
}

function rejected(root: string, sha: string): void {
  const result = runHook(root, sha);
  assert.notEqual(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout + result.stderr, /push source/i);
}

test('pre-push proves the outgoing commit against the checked-out bytes', (t) => {
  const { root, sha } = fixture(t);
  assert.equal(runHook(root, sha).status, 0);
  write(root, 'sample.md', 'dirty\n');
  rejected(root, sha);
});

test('the last push guard rejects a tracked edit made during the checks', (t) => {
  const { root, sha } = fixture(
    t,
    "node -e \"require('node:fs').writeFileSync('sample.md', 'changed')\"",
  );
  const result = runHook(root, sha);
  assert.equal(fs.readFileSync(path.join(root, 'sample.md'), 'utf8'), 'changed');
  assert.notEqual(result.status, 0);
  assert.match(result.stdout + result.stderr, /Push source rejected: Working tree is dirty/u);
});

test('pre-push refuses an outgoing commit other than the one checked', (t) => {
  const { root, sha } = fixture(t);
  write(root, 'sample.md', 'second\n');
  commit(root);
  rejected(root, sha);
});

test('pre-push refuses hidden index flags, including a modified file hidden from status', (t) => {
  for (const flag of ['--assume-unchanged', '--skip-worktree']) {
    const { root, sha } = fixture(t);
    git(root, 'update-index', flag, 'sample.md');
    rejected(root, sha);
    write(root, 'sample.md', 'hidden\n');
    assert.equal(git(root, 'status', '--porcelain'), '');
    rejected(root, sha);
  }
});

test('pre-push compares raw file bytes independently of Git status', (t) => {
  const { root } = fixture(t);
  write(root, '.gitattributes', '*.md text eol=crlf\n');
  const sha = commit(root);
  fs.unlinkSync(path.join(root, 'sample.md'));
  git(root, 'checkout-index', '-f', 'sample.md');
  git(root, 'add', 'sample.md');
  assert.equal(fs.readFileSync(path.join(root, 'sample.md'), 'utf8'), 'original\r\n');
  assert.equal(git(root, 'status', '--porcelain'), '');
  rejected(root, sha);
});

test('source guard accepts a clean SHA and rejects malformed evidence and staged differences', (t) => {
  const { root, sha } = fixture(t);
  withGitFixtureEnvironment(() => {
    assert.equal(verifyPushSource(root, refInput(sha)), sha);
    assert.throws(() => verifyPushSource(root, ''), /Missing pre-push/u);
    write(root, 'sample.md', 'staged\n');
    git(root, 'add', 'sample.md');
    assert.throws(() => verifyPushSource(root, refInput(sha)), /Index differs/u);
  });
});
