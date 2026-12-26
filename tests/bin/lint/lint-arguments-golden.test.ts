import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

const cli = path.join(import.meta.dirname, '../../../bin/feynman-lint.ts');
const fixtures = new URL('../../fixtures/golden/', import.meta.url);
const usage = readFileSync(new URL('help.txt', fixtures), 'utf8');

function run(argv: readonly string[], input = '') {
  const result = spawnSync(process.execPath, [cli, ...argv], { input, encoding: 'utf8' });
  assert.ifError(result.error);
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

for (const [argv, status, stdout, stderr] of [
  [['--help', '--unknown'], 0, usage, ''],
  [['--unknown', '--help'], 2, '', "feynman-lint: unknown flag '--unknown'\n" + usage],
  [[], 2, '', usage],
  [['one', 'two', '--help'], 0, usage, ''],
  [['--fix', '-'], 2, '', 'feynman-lint: --fix requires a file path (not stdin)\n'],
] as const) {
  test(`feynman-lint argument output: argv ${JSON.stringify(argv)}`, () => {
    assert.deepEqual(run(argv), { status, stdout, stderr });
  });
}

test('feynman-lint argument output: rejects stdin mixed with a file', () => {
  assert.deepEqual(run(['--json', 'unused.md', '-', '--explain', '--json'], 'prose\n'), {
    status: 2,
    stdout: '',
    stderr: 'feynman-lint: stdin cannot be combined with file paths\n',
  });
});

test('feynman-lint argument output: accepts repeated flags with stdin alone', () => {
  assert.deepEqual(run(['--json', '-', '--explain', '--json'], 'prose\n'), {
    status: 0,
    stdout: '{\n  "file": "<stdin>",\n  "passed": true,\n  "issues": [],\n  "explain": []\n}\n',
    stderr: '',
  });
});

test('feynman-lint argument output: exits 1 for a warning on stdin with --strict', () => {
  assert.deepEqual(run(['-', '--strict'], '```\n▲ high\n```\n'), {
    status: 1,
    stdout:
      "<stdin>:2:1: L06 warn Priority scale has '▲' but missing '▼' — scales require both ends\n",
    stderr: '<stdin>: 1 warning\n',
  });
});

test('feynman-lint argument output: writes the converted bytes silently when --fix follows a file', (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'feynman-r04-'));
  t.after(() => {
    rmSync(dir, { recursive: true, force: true });
  });
  const file = path.join(dir, 'mixed.md');
  copyFileSync(new URL('mixed-input.txt', fixtures), file);
  assert.deepEqual(run([file, '--fix']), { status: 0, stdout: '', stderr: '' });
  assert.deepEqual(readFileSync(file), readFileSync(new URL('converted.txt', fixtures)));
});

test('feynman-lint argument output: rejects fix with reporting options before touching the file', (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'feynman-fix-flag-'));
  t.after(() => {
    rmSync(dir, { recursive: true, force: true });
  });
  const file = path.join(dir, 'mixed.md');
  copyFileSync(new URL('mixed-input.txt', fixtures), file);
  const bytes = readFileSync(file);
  for (const flag of ['--json', '--strict', '--explain']) {
    assert.deepEqual(run(['--fix', flag, file]), {
      status: 2,
      stdout: '',
      stderr: 'feynman-lint: --fix cannot be combined with --json, --strict or --explain\n',
    });
    assert.deepEqual(readFileSync(file), bytes);
  }
});
