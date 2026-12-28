import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { test } from 'node:test';

const CLI = path.resolve(import.meta.dirname, '../../../bin/feynman-lint.ts');
const LIMIT = 16 * 1024 * 1024;

// Non-breaking spaces are two UTF-8 bytes but one UTF-16 code unit each.
const atLimit = Buffer.alloc(LIMIT, '\u00a0');

function lintStdin(input: Buffer) {
  const result = spawnSync(process.execPath, [CLI, '--json', '-'], {
    input,
    encoding: 'utf8',
    timeout: 30_000,
  });
  assert.ifError(result.error);
  assert.equal(result.signal, null);
  return result;
}

test('lint stdin accepts exactly 16 MiB of multibyte UTF-8 input', () => {
  const result = lintStdin(atLimit);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, '');
  assert.deepEqual(JSON.parse(result.stdout), { file: '<stdin>', passed: true, issues: [] });
});

test('lint stdin rejects one byte above 16 MiB even when the decoded text is shorter', () => {
  const result = lintStdin(Buffer.concat([atLimit, Buffer.from('\n')]));
  assert.equal(result.status, 2, result.stderr);
  assert.equal(result.stdout, '');
  assert.equal(result.stderr, 'feynman: stdin exceeds the 16 MiB limit\n');
});
