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
const ENVIRONMENT = {
  ...gitFixtureEnvironment(),
  PATH: [path.dirname(LEFTHOOK), process.env.PATH].join(path.delimiter),
};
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

function fixture(
  t: TestContext,
  lastCheck = 'node -e "0"',
  trace = false,
): { root: string; sha: string } {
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
        ...Object.fromEntries(
          SCRIPTS.map((name) => [name, trace ? `echo ${name} >> .git/checks` : 'node -e "0"']),
        ),
        'test:native': lastCheck,
      },
    }),
  );
  return { root, sha: commit(root) };
}

function refInput(sha: string): string {
  return `refs/heads/topic ${sha} refs/heads/topic ${'0'.repeat(sha.length)}\n`;
}

function runHook(root: string, sha: string, input = refInput(sha)): SpawnSyncReturns<string> {
  return spawnSync(
    LEFTHOOK,
    ['run', 'pre-push', 'origin', 'remote', '--no-auto-install', '--no-tty'],
    {
      cwd: root,
      env: ENVIRONMENT,
      encoding: 'utf8',
      input,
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
    assert.equal(verifyPushSource(root, ''), undefined);
    assert.throws(() => verifyPushSource(root, ' '), /Malformed pre-push/u);
    assert.throws(() => verifyPushSource(root, refInput('bad')), /Invalid pre-push/u);
    write(root, 'sample.md', 'staged\n');
    git(root, 'add', 'sample.md');
    assert.throws(() => verifyPushSource(root, refInput(sha)), /Index differs/u);
  });
});

test('pre-push refuses a nonignored untracked file', (t) => {
  const { root, sha } = fixture(t);
  assert.equal(runHook(root, sha).status, 0);
  write(root, 'untracked.md', 'untracked\n');
  rejected(root, sha);
});

test('multi-ref pre-push checks every outgoing commit and refuses an unknown object', (t) => {
  const { root, sha } = fixture(t);
  write(root, 'sample.md', 'second\n');
  const head = commit(root);
  const secondRef = refInput(head).replaceAll('topic', 'other');
  assert.equal(runHook(root, head, refInput(head) + secondRef).status, 0);
  for (const wrong of [sha, 'f'.repeat(head.length)]) {
    const input = refInput(head) + refInput(wrong).replaceAll('topic', 'other');
    assert.notEqual(runHook(root, head, input).status, 0);
  }
});

test('pre-push refuses a replacement object that changes the outgoing tree', (t) => {
  const { root, sha } = fixture(t);
  write(root, 'sample.md', 'replacement\n');
  const replacement = commit(root);
  git(root, 'replace', sha, replacement);
  git(root, 'checkout', '--detach', sha);
  assert.equal(git(root, 'status', '--porcelain'), '');
  assert.equal(fs.readFileSync(path.join(root, 'sample.md'), 'utf8'), 'replacement\n');
  rejected(root, sha);
});

function published(t: TestContext, trace = false): { root: string; remote: string; sha: string } {
  const { root, sha } = fixture(t, trace ? 'echo test:native >> .git/checks' : undefined, trace);
  const remote = makeTempDir('feynman-bare-');
  t.after(() => {
    fs.rmSync(remote, { recursive: true, force: true });
  });
  git(remote, 'init', '--bare', '-q');
  // Seed only the disposable remote's existing history; every push under test
  // still executes the genuine installed hook with the actual ref stream.
  git(remote, 'fetch', root, 'HEAD:refs/heads/topic');
  assert.equal(git(remote, 'rev-parse', 'refs/heads/topic'), sha);
  assert.equal(git(remote, 'cat-file', '-t', sha), 'commit');
  git(root, 'merge-base', '--is-ancestor', sha, 'HEAD');
  execFileSync(LEFTHOOK, ['install', 'pre-push'], { cwd: root, env: ENVIRONMENT });
  assert.equal(fs.existsSync(path.join(root, '.git/checks')), false);
  return { root, remote, sha };
}

function stageChange(root: string): void {
  // Every quality job would fail on this unfinished edit.
  const scripts = Object.fromEntries(
    [...SCRIPTS, 'test:native'].map((name) => [name, 'node -e "process.exit(1)"']),
  );
  write(root, 'package.json', JSON.stringify({ scripts }));
  write(root, 'sample.md', 'staged change\n');
  git(root, 'add', 'sample.md');
}

test('a real up-to-date push succeeds with a dirty index', (t) => {
  const { root, remote } = published(t);
  stageChange(root);
  git(root, 'push', remote, 'HEAD:refs/heads/topic');
});

test('a real deletion skips the index only when no commit is sent', (t) => {
  const { root, remote, sha } = published(t);
  stageChange(root);
  const deletion = ':refs/heads/topic';
  const mixed = spawnSync('git', ['push', remote, deletion, 'HEAD:refs/heads/new'], {
    cwd: root,
    env: ENVIRONMENT,
    encoding: 'utf8',
  });
  assert.notEqual(mixed.status, 0);
  assert.match(mixed.stdout + mixed.stderr, /Push source rejected: Index differs/u);
  assert.equal(git(remote, 'rev-parse', 'refs/heads/topic'), sha);
  git(root, 'push', remote, deletion);
  assert.equal(git(remote, 'for-each-ref'), '');
});

test('a real mixed push updates both refs when the checkout matches', (t) => {
  const { root, remote, sha } = published(t, true);
  write(root, '.git/checks', '');
  git(root, 'push', remote, ':refs/heads/topic', 'HEAD:refs/heads/new');
  const checks = fs.readFileSync(path.join(root, '.git/checks'), 'utf8').trim().split(/\s+/u);
  assert.deepEqual(checks, [...SCRIPTS, 'test:native']);
  assert.equal(
    git(remote, 'for-each-ref', '--format=%(refname) %(objectname)'),
    `refs/heads/new ${sha}`,
  );
});

test('a real push accepts an expression containing spaces when it resolves to HEAD', (t) => {
  const { root, remote, sha } = published(t);
  git(root, 'push', remote, 'HEAD@{0 days ago}:refs/heads/expression');
  assert.equal(git(remote, 'rev-parse', 'refs/heads/expression'), sha);
});
