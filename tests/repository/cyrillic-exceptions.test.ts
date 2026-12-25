// Language gate: the open repository speaks English; Cyrillic stays only in listed data paths.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { test } from 'node:test';

import { gitFixtureEnvironment } from '../helpers/git-environment.ts';

const ROOT = resolve(import.meta.dirname, '..', '..');
// Any letter of the Cyrillic script.
const CYRILLIC = /\p{Script=Cyrillic}/u;
// A translation sits next to its original: README.md and README.ru.md.
const TRANSLATION_SUFFIX = '.ru.md';
const SNIPPET_LENGTH = 60;

interface CyrillicException {
  readonly path: string;
  readonly reason: string;
}

const EXCEPTIONS: readonly CyrillicException[] = Object.freeze([
  {
    path: 'docs/lint-rules-structure.md',
    reason: 'L10 examples show mixed-script inputs and the diagnostics they produce.',
  },
  {
    path: 'docs/lint-rules.md',
    reason: 'Examples quote the Russian status markers this linter recognizes.',
  },
  {
    path: 'evals/ascii-transformation/dependencies-messages-inheritance.json',
    reason: 'Russian source sentences are input data of the transformation evaluation.',
  },
  { path: 'evals/evals.json', reason: 'Russian prompts test handling of Russian source text.' },
  {
    path: 'evals/runner/judge/packets.ts',
    reason: 'Patterns match Russian skill-invocation phrases in evaluation transcripts.',
  },
  {
    path: 'lib/lint/markers.ts',
    reason: 'Russian status markers the linter recognizes are program data.',
  },
  {
    path: 'lib/lint/rules.ts',
    reason: 'Cyrillic letter classes drive the L10 mixed-script rule and are program data.',
  },
  {
    path: 'openspec/specs/diagram-lint/spec.md',
    reason: 'L10 and marker scenarios quote Cyrillic tokens to define the behavior.',
  },
  {
    path: 'tests/evals/capture-evaluation-hook.test.ts',
    reason: 'A Russian word checks that the hook passes multilingual input through unchanged.',
  },
  {
    path: 'tests/evals/comparison/ascii-judge.test.ts',
    reason: 'Russian phrases feed the tests of the judge invocation detector.',
  },
  {
    path: 'tests/fixtures/autofix/should-not-touch.md',
    reason: 'Autofix fixture proves a Russian prose line stays untouched.',
  },
  {
    path: 'tests/fixtures/golden/other-rules.json',
    reason: 'Golden diagnostics quote the Cyrillic tokens L10 reports.',
  },
  {
    path: 'tests/fixtures/lint-cases-frames.json',
    reason: 'Lint case fixtures feed Cyrillic input to L10 and marker cases.',
  },
  {
    path: 'tests/lib/lint/autofix/autofix-conversion.test.ts',
    reason: 'Payloads check that autofix keeps Russian marker text intact.',
  },
  {
    path: 'tests/lib/lint/diagram-properties.test.ts',
    reason: 'Latin, Cyrillic and CJK payloads feed the width property tests.',
  },
  {
    path: 'tests/lib/lint/fence-model.test.ts',
    reason: 'A mixed-script word marks the line the fence model test expects.',
  },
  {
    path: 'tests/lib/lint/frames/lint-width.test.ts',
    reason: 'Cyrillic letters check the single-column width inside frames.',
  },
  {
    path: 'tests/lib/lint/lint.test.ts',
    reason: 'A Cyrillic look-alike letter proves the L10 mixed-script detection.',
  },
  {
    path: 'tests/repository/standard-rules.test.ts',
    reason: 'Russian inputs prove the English-comments gate rejects them.',
  },
]);

function trackedFiles(): readonly string[] {
  const listing = execFileSync('git', ['ls-files', '-z'], {
    cwd: ROOT,
    encoding: 'utf8',
    env: gitFixtureEnvironment(),
  });
  return listing.split('\0').filter((file) => file !== '' && existsSync(join(ROOT, file)));
}

function cyrillicLines(file: string, content: string): readonly string[] {
  return content
    .split('\n')
    .map((line, index) => ({ number: index + 1, line }))
    .filter((entry) => CYRILLIC.test(entry.line))
    .map((entry) => `${file}:${entry.number}: ${entry.line.trim().slice(0, SNIPPET_LENGTH)}`);
}

function textFileHits(file: string): readonly string[] {
  const bytes = readFileSync(join(ROOT, file));
  return bytes.includes(0) ? [] : cyrillicLines(file, bytes.toString('utf8'));
}

function scanTrackedFiles(): ReadonlyMap<string, readonly string[]> {
  return new Map(
    trackedFiles()
      .map((file) => [file, textFileHits(file)] as const)
      .filter(([, lines]) => lines.length > 0),
  );
}

function gateViolations(
  hits: ReadonlyMap<string, readonly string[]>,
  exceptions: readonly CyrillicException[],
): readonly string[] {
  const allowed = (file: string): boolean =>
    file.endsWith(TRANSLATION_SUFFIX) || exceptions.some((entry) => entry.path === file);
  const stray = [...hits.keys()]
    .filter((file) => !allowed(file))
    .flatMap((file) => hits.get(file) ?? []);
  const stale = exceptions
    .filter((entry) => !hits.has(entry.path))
    .map(
      (entry) => `${entry.path}: exception is stale, no Cyrillic is left there (${entry.reason})`,
    );
  return [...stale, ...stray];
}

test('language gate: tracked files keep Cyrillic inside the exception list', () => {
  assert.deepEqual(gateViolations(scanTrackedFiles(), EXCEPTIONS), []);
});

test('language gate: every exception gives one single-line reason for its path', () => {
  assert.deepEqual(
    EXCEPTIONS.filter((entry) => !/^[^\n]+$/.test(entry.reason)),
    [],
  );
  assert.equal(new Set(EXCEPTIONS.map((entry) => entry.path)).size, EXCEPTIONS.length);
});

test('language gate: a Russian line fails the gate with path and line number', () => {
  // Built from escapes so that this test file itself stays Cyrillic-free.
  const russian = 'English first line\n\u041f\u0440\u0438\u0432\u0435\u0442 \u043c\u0438\u0440\n';
  const hits = new Map([['docs/example.md', cyrillicLines('docs/example.md', russian)]]);
  const violations = gateViolations(hits, []);
  assert.equal(violations.length, 1);
  assert.match(violations[0] ?? '', /^docs\/example\.md:2: /u);
});

test('language gate: an exception whose file lost its Cyrillic is reported', () => {
  const exceptions = [{ path: 'docs/example.md', reason: 'quoted example data' }];
  const violations = gateViolations(new Map<string, readonly string[]>([]), exceptions);
  assert.equal(violations.length, 1);
  assert.match(violations[0] ?? '', /^docs\/example\.md: exception is stale/u);
});
