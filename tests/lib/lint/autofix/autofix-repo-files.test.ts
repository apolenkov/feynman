// tests/lib/lint/autofix/autofix-repo-files.test.ts — the shared sample test for
// the write path of --fix. Copies of the repository's own documents go through
// the real CLI --fix; afterwards every word and heading is still there, every
// file still parses and passes the diagram gate with zero errors, and a second
// run changes nothing. The companion test pins that no automatic gate ever lets
// a ready-made fixer rewrite files: hooks and workflows only check.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { test } from 'node:test';

import { autofix } from '../../../../lib/lint/autofix.ts';
import { lint } from '../../../../lib/lint/index.ts';
import { wordTokens } from '../../../helpers/autofix-invariants.ts';

const REPO_ROOT = resolve(import.meta.dirname, '..', '..', '..', '..');
const LINT_BIN = join(REPO_ROOT, 'bin', 'feynman-lint.ts');
const CLI_OPTIONS = { processFenced: true, convertL11: true, convertL15: true } as const;

// The documents the diagram gate of the commit hooks checks: three named files
// in the root plus every document in docs/, examples/ and evals/research/.
const ROOT_DOCUMENTS = ['README.md', 'CONTRIBUTING.md', 'CHANGELOG.md'] as const;
const DOCUMENT_DIRS = ['docs', 'examples', 'evals/research'] as const;

function sampleDocuments(): string[] {
  const flat = ROOT_DOCUMENTS.map((name) => name);
  const nested = DOCUMENT_DIRS.flatMap((folder) =>
    readdirSync(join(REPO_ROOT, folder))
      .filter((name) => name.endsWith('.md'))
      .map((name) => `${folder}/${name}`),
  );
  return [...flat, ...nested];
}

function headings(text: string): string[] {
  return text.split('\n').filter((line) => line.startsWith('#'));
}

function errorCount(text: string): number {
  return lint(text).issues.filter((entry) => entry.severity === 'error').length;
}

function runFix(files: readonly string[]): { status: number | null; stderr: string } {
  const result = spawnSync(process.execPath, [LINT_BIN, '--fix', ...files], { encoding: 'utf8' });
  return { status: result.status, stderr: result.stderr };
}

test('the shared sample test: --fix over real repository documents keeps words, headings and lint status', (t) => {
  const samples = sampleDocuments();
  assert.ok(samples.length >= 30, `expected the whole document set, got ${String(samples.length)}`);
  const originals = samples.map((rel) => {
    const text = readFileSync(join(REPO_ROOT, rel), 'utf8');
    // Premise: the samples pass the diagram gate with zero errors before any fix.
    assert.equal(errorCount(text), 0, `sample ${rel} fails the diagram gate before --fix`);
    return { rel, text };
  });
  const dir = mkdtempSync(join(tmpdir(), 'feynman-repo-fix-'));
  t.after(() => {
    rmSync(dir, { recursive: true, force: true });
  });
  const copies = originals.map(({ rel, text }) => {
    const copy = join(dir, rel);
    mkdirSync(dirname(copy), { recursive: true });
    copyFileSync(join(REPO_ROOT, rel), copy);
    return { rel, copy, before: text };
  });

  const first = runFix(copies.map(({ copy }) => copy));
  assert.equal(first.status, 0, first.stderr);
  assert.equal(first.stderr, '', 'fixing Markdown must not print warnings');

  for (const { rel, copy, before } of copies) {
    const after = readFileSync(copy, 'utf8');
    assert.deepEqual(wordTokens(after), wordTokens(before), `--fix lost words in ${rel}`);
    assert.deepEqual(headings(after), headings(before), `--fix moved headings in ${rel}`);
    assert.equal(errorCount(after), 0, `--fix raised lint errors in ${rel}`);
    assert.equal(autofix(after, CLI_OPTIONS), after, `a second --fix pass must no-op on ${rel}`);
  }

  const bytes = copies.map(({ copy }) => readFileSync(copy, 'utf8'));
  const again = runFix(copies.map(({ copy }) => copy));
  assert.equal(again.status, 0, again.stderr);
  copies.forEach(({ copy }, index) => {
    assert.equal(readFileSync(copy, 'utf8'), bytes[index], `a CLI re-run rewrote ${copy}`);
  });
});

// The rewrite check must see through indirection: a gate line can hide a
// rewrite behind a name, as `npm run format:write` hides `prettier --write`.
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function npmScripts(): Record<string, string> {
  const raw: unknown = JSON.parse(readFileSync(join(REPO_ROOT, 'package.json'), 'utf8'));
  const scripts = isRecord(raw) ? Reflect.get(raw, 'scripts') : undefined;
  assert.ok(isRecord(scripts), 'package.json must carry a scripts map');
  return Object.fromEntries(
    Object.entries(scripts).filter(
      (entry): entry is [string, string] => typeof entry[1] === 'string',
    ),
  );
}

// A gate line runs its own text plus every npm script it names, resolved
// through package.json and transitively, so `npm run format:write` is caught
// like a literal `--write`. Both `npm run <name>` and `node --run <name>` resolve.
function namedScripts(text: string, scripts: Record<string, string>): [string, string][] {
  return [...text.matchAll(/(?:npm run|node --run) ([\w:.-]+)/g)]
    .map((match) => match[1] ?? '')
    .filter((name) => scripts[name] !== undefined)
    .map((name) => [name, scripts[name] ?? '']);
}

function collectNamedScripts(
  text: string,
  scripts: Record<string, string>,
  bodies: Map<string, string>,
): void {
  for (const [name, body] of namedScripts(text, scripts)) {
    if (!bodies.has(name)) {
      bodies.set(name, body);
      collectNamedScripts(body, scripts, bodies);
    }
  }
}

function expandedCommandText(text: string, scripts: Record<string, string>): string {
  const bodies = new Map<string, string>();
  collectNamedScripts(text, scripts, bodies);
  return [text, ...bodies.values()].join('\n');
}

test('no automatic gate lets a ready-made fixer rewrite files: hooks and workflows only check', () => {
  const scripts = npmScripts();
  const gateFiles = [
    join(REPO_ROOT, 'lefthook.yml'),
    ...readdirSync(join(REPO_ROOT, '.github', 'workflows')).map((name) =>
      join(REPO_ROOT, '.github', 'workflows', name),
    ),
  ];
  assert.ok(gateFiles.length >= 3, 'the automatic gates must be covered');
  for (const file of gateFiles) {
    const relPath = relative(REPO_ROOT, file);
    const expanded = expandedCommandText(readFileSync(file, 'utf8'), scripts);
    for (const rewriteFlag of ['--fix', '--write']) {
      assert.ok(
        !expanded.includes(rewriteFlag),
        `${relPath} would let a fixer rewrite files (${rewriteFlag})`,
      );
    }
  }
});
