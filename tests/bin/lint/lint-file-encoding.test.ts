import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';

const CLI = path.resolve(import.meta.dirname, '../../../bin/feynman-lint.ts');
const FRAME = '┌───────┐\n│ hello │\n│ world │\n└───────┘\n';
const FIXED = 'hello\nworld\n';
// The legacy bytes spell a Russian greeting in Windows-1251.
const LEGACY = Buffer.from([0xcf, 0xf0, 0xe8, 0xe2, 0xe5, 0xf2]);
// The entire file is representable in Windows-1251, including the ASCII arrow repair.
const LEGACY_DOCUMENT = Buffer.concat([
  LEGACY,
  Buffer.from('\n\n```\n[a] --> [b]\n[xx] --> [c]\n```\n'),
]);

function fixture(t: TestContext) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'feynman-encoding-'));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return (name: string, bytes: Buffer): string => {
    const file = path.join(dir, name);
    fs.writeFileSync(file, bytes);
    return file;
  };
}

function run(...args: readonly string[]) {
  const result = spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8' });
  assert.ifError(result.error);
  assert.equal(result.signal, null);
  return result;
}

function assertEncodingError(result: ReturnType<typeof run>, file: string): void {
  assert.equal(result.status, 2, result.stderr);
  assert.ok(result.stderr.includes(file), result.stderr);
  assert.match(result.stderr, /not (valid )?UTF-8/u);
  assert.match(result.stderr, /file was not changed/u);
}

test('refuses to rewrite legacy bytes before repairable arrows', (t) => {
  const write = fixture(t);
  const file = write('legacy-diagram.md', LEGACY_DOCUMENT);
  const result = run('--fix', file);
  assert.deepEqual(
    fs.readFileSync(file),
    LEGACY_DOCUMENT,
    `status ${String(result.status)}: ${result.stderr}`,
  );
  assertEncodingError(result, file);
});

test('ordinary lint refuses a Windows-1251 document without changing it', (t) => {
  const file = fixture(t)('legacy.md', LEGACY);
  assertEncodingError(run(file), file);
  assert.deepEqual(fs.readFileSync(file), LEGACY);
});

test('fix retains the UTF-8 BOM while repairing a later frame', (t) => {
  const prefix = '\ufeffIntroduction\n\n';
  const file = fixture(t)('bom.md', Buffer.from(prefix + FRAME));
  const result = run('--fix', file);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(fs.readFileSync(file), Buffer.from(prefix + FIXED));
});

test('accepts a real replacement character encoded as valid UTF-8', (t) => {
  const prefix = 'Literal replacement character: \ufffd\n\n';
  const file = fixture(t)('replacement.md', Buffer.from(prefix + FRAME));
  const fixed = run('--fix', file);
  assert.equal(fixed.status, 0, fixed.stderr);
  assert.deepEqual(fs.readFileSync(file), Buffer.from(prefix + FIXED));
  const linted = run(file);
  assert.equal(linted.status, 0, linted.stderr);
});

test('one invalid Markdown file does not prevent repairing the next valid file', (t) => {
  const write = fixture(t);
  const bad = write('bad.md', LEGACY_DOCUMENT);
  const good = write('good.md', Buffer.from(FRAME));
  assertEncodingError(run('--fix', bad, good), bad);
  assert.deepEqual(fs.readFileSync(bad), LEGACY_DOCUMENT);
  assert.equal(fs.readFileSync(good, 'utf8'), FIXED);
});

test('fix on a non-Markdown binary file still reports a skip and preserves bytes', (t) => {
  const file = fixture(t)('legacy.bin', LEGACY);
  const result = run('--fix', file);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stderr, /skipped a non-Markdown file/u);
  assert.deepEqual(fs.readFileSync(file), LEGACY);
});

test('JSON lint reports valid files while rejecting the invalid file', (t) => {
  const write = fixture(t);
  const bad = write('bad.md', LEGACY);
  const good = write('good.md', Buffer.from('Plain text\n'));
  const result = run('--json', bad, good);
  assertEncodingError(result, bad);
  assert.deepEqual(JSON.parse(result.stdout), [{ file: good, passed: true, issues: [] }]);
  assert.deepEqual(fs.readFileSync(bad), LEGACY);
});
