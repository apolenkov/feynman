import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

const cli = path.join(import.meta.dirname, '../../../bin/feynman-lint.ts');
const valid = path.join(import.meta.dirname, '../../fixtures/valid-flow.md');
const broken = path.join(import.meta.dirname, '../../fixtures/invalid-l01-unclosed-box.md');

function run(argv: readonly string[]) {
  const result = spawnSync(process.execPath, [cli, ...argv], { encoding: 'utf8' });
  assert.ifError(result.error);
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

function parseJson(text: string): unknown {
  return JSON.parse(text) as unknown;
}

test('feynman-lint with several files: exits 0 when every file passes', () => {
  assert.deepEqual(run([valid, valid]), { status: 0, stdout: '', stderr: '' });
});

test('feynman-lint with several files: checks every file and exits 1 when one fails', () => {
  const { status, stdout, stderr } = run([broken, valid, broken]);
  assert.equal(status, 1);
  assert.equal(stdout.split('\n').filter((line) => line.startsWith(`${broken}:`)).length > 1, true);
  assert.equal(stderr.split('\n').filter((line) => line.startsWith(`${broken}: `)).length, 2);
});

test('feynman-lint with several files: reports an unreadable file, still checks the others and exits 2', (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'feynman-several-'));
  t.after(() => {
    rmSync(dir, { recursive: true, force: true });
  });
  const missing = path.join(dir, 'missing.md');
  const { status, stdout, stderr } = run([missing, broken]);
  assert.equal(status, 2);
  assert.match(
    stderr,
    new RegExp(`feynman-lint: file not found: ${missing.replace(/\\/g, '\\\\')}`),
  );
  assert.match(stdout, new RegExp(`^${broken.replace(/\\/g, '\\\\')}:`, 'm'));
});

test('feynman-lint with several files: keeps one JSON object for one file and prints an array for several', () => {
  const one = parseJson(run(['--json', valid]).stdout);
  assert.deepEqual(one, { file: valid, passed: true, issues: [] });

  const several = run(['--json', valid, broken]);
  assert.equal(several.status, 1);
  const reports = parseJson(several.stdout);
  assert.ok(Array.isArray(reports));
  assert.deepEqual(
    reports.map((report: { file: string; passed: boolean }) => [report.file, report.passed]),
    [
      [valid, true],
      [broken, false],
    ],
  );
});

test('feynman-lint with several files: leaves an unreadable file out of the JSON array and exits 2', (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'feynman-several-'));
  t.after(() => {
    rmSync(dir, { recursive: true, force: true });
  });
  const missing = path.join(dir, 'missing.md');
  const { status, stdout, stderr } = run(['--json', missing, valid]);
  assert.equal(status, 2);
  assert.match(stderr, /file not found/);
  assert.deepEqual(parseJson(stdout), [{ file: valid, passed: true, issues: [] }]);
});

test('feynman-lint with several files: repairs every file with --fix, even when another one is missing', (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'feynman-several-'));
  t.after(() => {
    rmSync(dir, { recursive: true, force: true });
  });
  const source = readFileSync(
    new URL('../../fixtures/golden/mixed-input.txt', import.meta.url),
    'utf8',
  );
  const converted = readFileSync(
    new URL('../../fixtures/golden/converted.txt', import.meta.url),
    'utf8',
  );
  assert.notEqual(source, converted);
  const files = [0, 1].map((index) => {
    const file = path.join(dir, `mixed-${String(index)}.md`);
    writeFileSync(file, source);
    return file;
  });
  const missing = path.join(dir, 'missing.md');

  assert.equal(run(['--fix', ...files]).status, 0);
  for (const file of files) assert.equal(readFileSync(file, 'utf8'), converted);

  for (const file of files) writeFileSync(file, source);
  const withMissing = run(['--fix', missing, ...files]);
  assert.equal(withMissing.status, 2);
  assert.match(withMissing.stderr, /feynman-lint: cannot read /);
  for (const file of files) assert.equal(readFileSync(file, 'utf8'), converted);
});
