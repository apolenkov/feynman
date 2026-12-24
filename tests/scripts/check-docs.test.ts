// tests/scripts/check-docs.test.ts — unit tests for the doc-drift guard.
// Pure-function checks for scripts/checks/docs.ts (capability: doc-drift-guard).
// Zero deps. node:test + node:assert/strict.
//
// NOTE: forbidden phrases are referenced via the imported FORBIDDEN_PHRASES
// array, never written as literals here — a literal would make this very test
// file a "live surface" hit when the real guard scans the tracked tree.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import {
  checkDocs,
  detectDrift,
  DRIFT_EXCLUDED_PATHS,
  FORBIDDEN_PHRASES,
  isDriftExcluded,
  runDocsCheck,
} from '../../scripts/checks/docs.ts';
import { assertDefined } from '../helpers/assertions.ts';
import { gitFixtureEnvironment, withGitFixtureEnvironment } from '../helpers/git-environment.ts';
import { makeTempDir } from '../helpers/test-utils.ts';

const phrase = FORBIDDEN_PHRASES[0];
if (phrase === undefined) throw new Error('FORBIDDEN_PHRASES must not be empty');
const withPhrase = `intro text ${phrase} trailing text`;

function assertDocsCheckPasses(root: string): void {
  const stdout: string[] = [];
  const stderr: string[] = [];
  assert.equal(
    runDocsCheck(root, {
      stdout: (text) => stdout.push(text),
      stderr: (text) => stderr.push(text),
    }),
    0,
  );
  assert.deepEqual(stdout, ['docs lint OK (6 files)\n']);
  assert.deepEqual(stderr, []);
}

const fixtureFiles = [
  [
    'README.md',
    '# Readme\n\n## Install\n\n' +
      'codex plugin marketplace add apolenkov/feynman --ref main\n' +
      'codex plugin add feynman@feynman\n' +
      'Start a new Codex session.\n',
  ],
  ['CONTRIBUTING.md', '# Contributing\n'],
  ['CHANGELOG.md', '# Changelog\n'],
  ['docs/guide.md', '# Guide\n'],
  ['examples/sample.md', '# Sample\n'],
  ['evals/research/study.md', '# Study\n'],
  ['SUPPORT.md', '# Support\nPrivate support fixture text\n'],
  ['bin/feynman.ts', '#!/usr/bin/env node\n'],
  [
    'bin/feynman-lint.ts',
    "import fs from 'node:fs'; const args = process.argv.slice(2); const strict = args.includes('--strict'); const files = args.filter((arg) => !arg.startsWith('-')); const reports = files.map((file) => { const text = fs.readFileSync(file, 'utf8'); return { file, passed: !text.includes('LINT_FAIL') && !(strict && text.includes('LINT_WARN')), issues: [] }; }); if (args.includes('--json')) process.stdout.write(JSON.stringify(files.length === 1 ? reports[0] : reports, null, 2) + '\\n'); process.exitCode = reports.every((report) => report.passed) ? 0 : 1;\n",
  ],
] as const;

function docsFixture(): string {
  const root = makeTempDir('feynman-docs-');
  for (const [file, content] of fixtureFiles) {
    const target = path.join(root, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
  }
  const env = gitFixtureEnvironment();
  assert.equal(spawnSync('git', ['init', '--quiet'], { cwd: root, env }).status, 0);
  assert.equal(spawnSync('git', ['add', '.'], { cwd: root, env }).status, 0);
  return root;
}

test('isDriftExcluded: excludes decision-record directories by prefix', () => {
  assert.equal(isDriftExcluded('docs/adr/0001-foo.md'), true);
  assert.equal(isDriftExcluded('openspec/changes/some-change/proposal.md'), true);
});

test('isDriftExcluded: excludes exact-file entries', () => {
  assert.equal(isDriftExcluded('CHANGELOG.md'), true);
  assert.equal(isDriftExcluded('scripts/checks/docs.ts'), true);
  // the guard's own spec documents the phrases it forbids
  assert.equal(isDriftExcluded('openspec/specs/doc-drift-guard/spec.md'), true);
});

test('isDriftExcluded: does not exclude live surfaces', () => {
  assert.equal(isDriftExcluded('README.md'), false);
  assert.equal(isDriftExcluded('install.sh'), false);
  assert.equal(isDriftExcluded('AGENTS.md'), false);
});

test('isDriftExcluded: does not partial-match a prefix that is not a path boundary', () => {
  // 'CHANGELOG.md' is an exact entry, not a prefix.
  assert.equal(isDriftExcluded('CHANGELOG.md.bak'), false);
});

test('detectDrift: flags a forbidden phrase on a live surface, naming file and phrase', () => {
  const findings = detectDrift([{ rel: 'install.sh', content: withPhrase }]);
  assert.equal(findings.length, 1);
  const [first] = findings;
  assertDefined(first);
  assert.match(first, /install\.sh/);
  assert.ok(first.includes(phrase));
});

test('detectDrift: passes the same phrase inside a decision record', () => {
  const findings = detectDrift([
    { rel: 'docs/adr/0001-typescript-source-with-packaging-build.md', content: withPhrase },
    { rel: 'CHANGELOG.md', content: withPhrase },
  ]);
  assert.deepEqual(findings, []);
});

test("detectDrift: passes the guard's own capability spec", () => {
  // The spec documents the very phrases it forbids.
  const findings = detectDrift([
    { rel: 'openspec/specs/doc-drift-guard/spec.md', content: withPhrase },
  ]);
  assert.deepEqual(findings, []);
});

test('detectDrift: passes a clean tree', () => {
  const findings = detectDrift([
    { rel: 'README.md', content: 'all current, no stale wording here' },
    { rel: 'install.sh', content: 'Node >=22.18 required' },
  ]);
  assert.deepEqual(findings, []);
});

test('detectDrift: skips binary files (NUL byte) even with a phrase present', () => {
  const findings = detectDrift([{ rel: 'asset.bin', content: '\u0000' + phrase }]);
  assert.deepEqual(findings, []);
});

test('detectDrift: reports every forbidden phrase, once per (file, phrase)', () => {
  const content = FORBIDDEN_PHRASES.join(' and ');
  const findings = detectDrift([{ rel: 'AGENTS.md', content }]);
  assert.equal(findings.length, FORBIDDEN_PHRASES.length);
});

test('guard constants: keeps the superseded-contract phrase set non-empty', () => {
  assert.ok(FORBIDDEN_PHRASES.length >= 5);
});

test('guard constants: excludes the guard script itself so it does not flag its own constants', () => {
  assert.ok(DRIFT_EXCLUDED_PATHS.includes('scripts/checks/docs.ts'));
});

function withDocsFixture(check: (root: string) => void): void {
  withGitFixtureEnvironment(() => {
    const root = docsFixture();
    try {
      check(root);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
}

test('docs CLI boundary: passes a complete temporary documentation tree without touching the workspace', () => {
  withDocsFixture((root) => {
    assert.deepEqual(checkDocs(root), {
      files: [
        'README.md',
        'CONTRIBUTING.md',
        'CHANGELOG.md',
        'docs/guide.md',
        'examples/sample.md',
        'evals/research/study.md',
      ],
      lintFailures: [],
      hasInvalidPublicInstallExample: false,
      missingNativeInstallInstructions: [],
      driftFindings: [],
      driftReadFailures: [],
    });
    assertDocsCheckPasses(root);
  });
});

test('docs CLI boundary: lints examples with --strict and other docs without it', () => {
  withDocsFixture((root) => {
    fs.writeFileSync(path.join(root, 'docs', 'guide.md'), 'LINT_WARN\n');
    fs.writeFileSync(path.join(root, 'examples', 'sample.md'), 'LINT_WARN\n');
    assert.deepEqual(
      checkDocs(root).lintFailures.map(({ file }) => file),
      ['examples/sample.md'],
    );
  });
});

test('docs CLI boundary: lints the evaluation research', () => {
  withDocsFixture((root) => {
    fs.writeFileSync(path.join(root, 'evals', 'research', 'study.md'), 'LINT_FAIL\n');
    assert.deepEqual(
      checkDocs(root).lintFailures.map(({ file }) => file),
      ['evals/research/study.md'],
    );
  });
});

test('docs CLI boundary: reports lint, public-command, and tracked-drift failures together', (t) => {
  withGitFixtureEnvironment(() => {
    const root = docsFixture();
    t.after(() => {
      fs.rmSync(root, { recursive: true, force: true });
    });
    fs.writeFileSync(path.join(root, 'README.md'), `npx feynman install\n${withPhrase}\n`);
    fs.writeFileSync(path.join(root, 'docs', 'guide.md'), 'LINT_FAIL\n');
    const result = checkDocs(root);
    assert.deepEqual(
      result.lintFailures.map(({ file }) => file),
      ['docs/guide.md'],
    );
    assert.equal(result.hasInvalidPublicInstallExample, true);
    assert.equal(result.driftFindings.length, 1);
    const errors: string[] = [];
    assert.equal(
      runDocsCheck(root, { stdout: () => undefined, stderr: (text) => errors.push(text) }),
      1,
    );
    const message = errors.join('');
    assert.match(message, /docs lint failed: docs\/guide\.md/);
    assert.match(message, /public install examples/);
    assert.match(message, /superseded toolchain contract/);
    assert.match(message, /README\.md/);
  });
});

for (const [description, rel, replacement] of [
  ['tracked support file became a directory', 'SUPPORT.md', 'directory'],
  ['tracked support file is a dangling link', 'SUPPORT.md', 'symlink'],
  ['required public CLI became a directory', 'bin/feynman.ts', 'directory'],
  ['required public CLI was removed', 'bin/feynman.ts', 'absent'],
] as const) {
  test(`docs CLI boundary: reports the relative path when a ${description}`, () => {
    withGitFixtureEnvironment(() => {
      const root = docsFixture();
      try {
        const file = path.join(root, rel);
        fs.rmSync(file);
        if (replacement === 'directory') fs.mkdirSync(file);
        if (replacement === 'symlink') fs.symlinkSync('missing.md', file);
        const stdout: string[] = [];
        const stderr: string[] = [];
        assert.equal(
          runDocsCheck(root, {
            stdout: (text) => stdout.push(text),
            stderr: (text) => stderr.push(text),
          }),
          1,
        );
        assert.deepEqual(stdout, []);
        const message = stderr.join('');
        assert.deepEqual(message.trim().split('\n'), [`doc-drift guard: cannot read ${rel}`]);
        assert.ok(!message.includes(root));
        assert.doesNotMatch(message, /Private support fixture text/);
      } finally {
        fs.rmSync(root, { recursive: true, force: true });
      }
    });
  });
}

test('docs CLI boundary: still passes when a tracked drift-only file was removed from the working tree', () => {
  withDocsFixture((root) => {
    fs.rmSync(path.join(root, 'SUPPORT.md'));
    assertDocsCheckPasses(root);
    assert.equal(fs.existsSync(path.join(root, 'SUPPORT.md')), false);
  });
});

test('docs CLI boundary: preserves the original git diagnostic when tracked files cannot be listed', () => {
  withDocsFixture((root) => {
    fs.rmSync(path.join(root, '.git'), { recursive: true, force: true });
    assert.throws(
      () => checkDocs(root),
      /unable to list tracked files via git: .*fatal: not a git repository/is,
    );
  });
});
