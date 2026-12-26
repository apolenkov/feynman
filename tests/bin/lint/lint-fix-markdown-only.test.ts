// tests/bin/lint/lint-fix-markdown-only.test.ts — --fix rewrites Markdown paths only.
// Arrow alignment pads consecutive one-arrow rows, and TypeScript sources carry
// such rows inside comments and string payloads; an unrestricted --fix rewrote
// them, changing string literals. --fix now keeps every non-Markdown file as the
// bytes on disk and says so on stderr.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';

import { autofix } from '../../../lib/lint/autofix.ts';

const REPO_ROOT = resolve(import.meta.dirname, '..', '..', '..');
const LINT_BIN = join(REPO_ROOT, 'bin', 'feynman-lint.ts');
const CLI_OPTIONS = { processFenced: true, convertL11: true, convertL15: true } as const;

// Two consecutive one-arrow rows: exactly what the arrow step aligns. As code,
// the arrow lives inside a string literal, so padding it rewrites the payload.
const CODE_PAYLOAD = ["const left = ['[a] → [b]'];", "const right = ['[c] → [d]'];", ''].join('\n');

const BROKEN_FRAME = '┌────┐\n│ ab   │\n│ longer text │\n└────┘\n';
const BROKEN_FRAME_FIXED = 'ab\nlonger text\n';

function runFix(files: readonly string[]): { status: number | null; stderr: string } {
  const result = spawnSync(process.execPath, [LINT_BIN, '--fix', ...files], { encoding: 'utf8' });
  return { status: result.status, stderr: result.stderr };
}

function tempDir(t: { after: (fn: () => void) => void }): string {
  const dir = mkdtempSync(join(tmpdir(), 'feynman-fix-scope-'));
  t.after(() => {
    rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

test('--fix on a TypeScript file keeps the bytes and reports the skip', (t) => {
  const dir = tempDir(t);
  const source = join(dir, 'payload.ts');
  writeFileSync(source, CODE_PAYLOAD);
  // The text itself is damageable: the library step really pads these rows.
  assert.notEqual(autofix(CODE_PAYLOAD, CLI_OPTIONS), CODE_PAYLOAD);
  const result = runFix([source]);
  assert.equal(result.status, 0);
  assert.match(result.stderr, /skipped a non-Markdown file/);
  assert.equal(readFileSync(source, 'utf8'), CODE_PAYLOAD, '--fix must not rewrite code');
});

test('--fix repairs Markdown paths of every spelling in the same run as a skip', (t) => {
  const dir = tempDir(t);
  const document = join(dir, 'notes.md');
  const also = join(dir, 'guide.markdown');
  // A name distinct from notes.md even under case-folding: a case-insensitive
  // temporary directory must not silently collapse the two paths into one.
  const upper = join(dir, 'UPPER.MD');
  const code = join(dir, 'payload.ts');
  for (const file of [document, also, upper]) writeFileSync(file, BROKEN_FRAME);
  writeFileSync(code, CODE_PAYLOAD);
  const result = runFix([document, code, also, upper]);
  assert.equal(result.status, 0, result.stderr);
  for (const file of [document, also, upper]) {
    assert.equal(readFileSync(file, 'utf8'), BROKEN_FRAME_FIXED, `${file} must be repaired`);
  }
  assert.equal(readFileSync(code, 'utf8'), CODE_PAYLOAD);
});

test('--fix refuses a frame that would turn the following prose into code', (t) => {
  const file = join(tempDir(t), 'guide.md');
  const before = '┌─────────┐\n│ ~~~js   │\n│ example │\n└─────────┘\n\n# Next section\n';
  const candidate = autofix(before, CLI_OPTIONS);
  assert.equal(candidate, '~~~js\nexample\n\n# Next section\n');
  assert.equal(autofix(candidate, CLI_OPTIONS), candidate);
  writeFileSync(file, before);
  const result = runFix([file]);
  assert.equal(readFileSync(file, 'utf8'), before);
  assert.equal(result.status, 2);
  assert.match(result.stderr, /guide\.md.*fence/u);
});

test('--fix rejects a second rewrite and still repairs the next file', (t) => {
  const dir = tempDir(t);
  const file = join(dir, 'unstable.md');
  const other = join(dir, 'other.md');
  const before =
    '┌─────────┐\n│ ~~~     │\n│ example │\n└─────────┘\n\n```js\n' + BROKEN_FRAME + '```\n';
  const candidate = autofix(before, CLI_OPTIONS);
  assert.notEqual(autofix(candidate, CLI_OPTIONS), candidate);
  writeFileSync(file, before);
  writeFileSync(other, BROKEN_FRAME);
  const result = runFix([file, other]);
  assert.equal(readFileSync(file, 'utf8'), before);
  assert.equal(result.status, 2);
  assert.match(result.stderr, /unstable\.md.*second pass/u);
  assert.equal(readFileSync(other, 'utf8'), BROKEN_FRAME_FIXED);
});
