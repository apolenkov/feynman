import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import { describe, it } from 'node:test';

import {
  measureRepository,
  measureSource,
  validateSizePolicy,
  validateSuppressions,
  type SizeCandidate,
} from './helpers/size-policy.ts';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

function fixtureRoot(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'feynman-size-policy-test-'));
  fs.mkdirSync(path.join(root, 'tests'));
  fs.writeFileSync(path.join(root, 'tests', 'owner.test.ts'), 'export {};\n');
  return root;
}

function repositoryFixture(name: string): unknown {
  return JSON.parse(fs.readFileSync(path.join(ROOT, name), 'utf8'));
}

/** A function whose counted length is exactly `lines` (blank and comment lines are skipped). */
function fn(name: string, lines: number): string {
  const body = [`function ${name}(values: number[]): number {`, '  let total = 0;'];
  for (let index = lines - 4; index > 0; index -= 1) body.push('  total += values[0] ?? 0;');
  body.push('  // note', '  // note', '', '', '', '  return total;', '}');
  return `${body.join('\n')}\n`;
}

/** A module whose counted length is 300 significant lines when `items` is 298. */
function moduleSource(items: number): string {
  const lines = ['export const values = ['];
  for (let index = 0; index < items; index += 1) lines.push('  1,');
  lines.push('];');
  lines.push('', '', '', '', '');
  lines.push('// note', '// note', '// note', '// note', '// note');
  return `${lines.join('\n')}\n`;
}

function callbackSource(statements: number): string {
  const body = Array.from({ length: statements }, () => '    total += item;').join('\n');
  return `function outer(items: number[]): number[] {
  let total = 0;
  return items.map((item) => {
${body}
    return item;
  });
}
`;
}

function firstCandidate(candidates: readonly SizeCandidate[]): SizeCandidate {
  const first = candidates[0];
  if (first === undefined) throw new Error('expected a size candidate');
  return first;
}

function firstIssue(issues: readonly string[]): string {
  const first = issues[0];
  if (first === undefined) throw new Error('expected a size policy issue');
  return first;
}

function exception(candidate: SizeCandidate): Record<string, unknown> {
  return {
    rule: candidate.rule,
    file: candidate.file,
    symbol: candidate.symbol,
    identity: candidate.identity,
    lines: candidate.lines,
    owner: 'lint core',
    reason: 'A reviewed exception records the size this symbol was approved at.',
    test: 'tests/owner.test.ts',
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function rulesOf(config: unknown): Record<string, unknown> {
  if (!isRecord(config) || !isRecord(config['rules'])) {
    throw new Error('expected an eslint config with a rules object');
  }
  return config['rules'];
}

describe('size policy exception registry', () => {
  it('matches every implementation size violation to one reviewed exception', async () => {
    const candidates = await measureRepository(ROOT);
    assert.deepEqual(
      validateSizePolicy(candidates, repositoryFixture('tests/fixtures/size-policy.json'), ROOT),
      [],
    );
  });

  it('keeps eslint-suppressions.json in step with the reviewed exceptions', () => {
    const issues = validateSuppressions(
      repositoryFixture('tests/fixtures/size-policy.json'),
      repositoryFixture('eslint-suppressions.json'),
    );
    assert.deepEqual(issues, []);
  });

  it('accepts an empty registry after the last exception is removed', () => {
    assert.deepEqual(validateSizePolicy([], { exceptions: [] }, ROOT), []);
    assert.deepEqual(validateSuppressions({ exceptions: [] }, {}), []);
  });

  it('applies the size rules to implementation files and not to tests', async () => {
    const eslint = new ESLint({ cwd: ROOT });
    const implementation = ['bin', 'hooks', 'lib', 'scripts'].flatMap((dir) =>
      fs.globSync(`${dir}/**/*.ts`, { cwd: ROOT }),
    );
    const tests = fs.globSync('tests/**/*.ts', { cwd: ROOT });
    for (const file of [...implementation, ...tests, 'lib/contracts.d.ts']) {
      const rules = rulesOf(await eslint.calculateConfigForFile(file));
      const exempt = file.split(path.sep)[0] === 'tests' || file.endsWith('.d.ts');
      assert.deepEqual(
        rules['max-lines'],
        exempt ? undefined : [2, { max: 300, skipBlankLines: true, skipComments: true }],
        file,
      );
      assert.deepEqual(
        rules['max-lines-per-function'],
        exempt
          ? undefined
          : [2, { max: 50, skipBlankLines: true, skipComments: true, IIFEs: true }],
        file,
      );
    }
    for (const path of ['tests/sample.ts', 'lib/contracts.d.ts']) {
      assert.deepEqual(await measureSource(path, moduleSource(299)), [], path);
    }
  });

  it('passes a function at exactly 50 lines and reports 51', async () => {
    assert.deepEqual(await measureSource('lib/sample.ts', fn('tally', 50)), []);
    const reported = firstCandidate(await measureSource('lib/sample.ts', fn('tally', 51)));
    assert.equal(reported.rule, 'max-lines-per-function');
    assert.equal(reported.file, 'lib/sample.ts');
    assert.equal(reported.symbol, 'tally');
    assert.equal(reported.lines, 51);
    assert.equal(reported.line, 1);
  });

  it('passes a file at exactly 300 lines and reports 301', async () => {
    assert.deepEqual(await measureSource('lib/sample.ts', moduleSource(298)), []);
    const reported = firstCandidate(await measureSource('lib/sample.ts', moduleSource(299)));
    assert.equal(reported.rule, 'max-lines');
    assert.equal(reported.file, 'lib/sample.ts');
    assert.equal(reported.symbol, '<file>');
    assert.equal(reported.lines, 301);
    assert.equal(reported.line, 301);
  });

  it('rejects growth of a reviewed exception', async () => {
    const root = fixtureRoot();
    try {
      const reviewed = exception(
        firstCandidate(await measureSource('lib/sample.ts', fn('tally', 51))),
      );
      const grown = await measureSource('lib/sample.ts', fn('tally', 52));
      const issues = validateSizePolicy(grown, { exceptions: [reviewed] }, root);
      assert.equal(issues.length, 1);
      assert.ok(firstIssue(issues).startsWith('changed size exception: max-lines-per-function'));
      assert.ok(firstIssue(issues).includes('lib/sample.ts tally; expected 51 lines, actual 52'));
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('reports a stale exception after the function shrinks', async () => {
    const root = fixtureRoot();
    try {
      const reviewed = exception(
        firstCandidate(await measureSource('lib/sample.ts', fn('tally', 51))),
      );
      const shrunk = await measureSource('lib/sample.ts', fn('tally', 50));
      assert.deepEqual(shrunk, []);
      const issues = validateSizePolicy(shrunk, { exceptions: [reviewed] }, root);
      assert.equal(issues.length, 1);
      assert.ok(firstIssue(issues).startsWith('stale size exception: max-lines-per-function'));
      assert.ok(
        firstIssue(issues).includes('lib/sample.ts tally; no current violation with identity'),
      );
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('rejects a same-count substitution at another symbol', async () => {
    const root = fixtureRoot();
    try {
      const reviewed = exception(
        firstCandidate(await measureSource('lib/sample.ts', fn('alpha', 51))),
      );
      const substituted = await measureSource(
        'lib/sample.ts',
        `${fn('alpha', 50)}${fn('beta', 51)}`,
      );
      assert.equal(substituted.length, 1);
      const issues = validateSizePolicy(substituted, { exceptions: [reviewed] }, root);
      assert.ok(
        issues.some((issue) =>
          issue.startsWith('unexpected size violation: max-lines-per-function lib/sample.ts beta'),
        ),
      );
      assert.ok(
        issues.some((issue) =>
          issue.startsWith('stale size exception: max-lines-per-function lib/sample.ts alpha'),
        ),
      );
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('names an anonymous callback by its call site', async () => {
    const candidates = await measureSource('lib/sample.ts', callbackSource(50));
    assert.deepEqual(candidates.map((candidate) => candidate.symbol).toSorted(), [
      'outer',
      'outer / items.map argument 0',
    ]);
    const [outer, callback] = candidates.toSorted((a, b) => a.symbol.localeCompare(b.symbol));
    if (outer === undefined || callback === undefined) throw new Error('expected two candidates');
    assert.notEqual(outer.identity, callback.identity);
    assert.notEqual(outer.lines, callback.lines);
  });

  it('keeps identity stable across body edits and changes it with the signature', async () => {
    const original = firstCandidate(await measureSource('lib/sample.ts', fn('tally', 51)));
    const editedBody = firstCandidate(
      await measureSource(
        'lib/sample.ts',
        fn('tally', 51).replace(/values\[0\]/g, 'values[0] + 1'),
      ),
    );
    assert.equal(editedBody.symbol, original.symbol);
    assert.equal(editedBody.identity, original.identity);
    const editedSignature = firstCandidate(
      await measureSource(
        'lib/sample.ts',
        fn('tally', 51).replace('values: number[]', 'values: readonly number[]'),
      ),
    );
    assert.equal(editedSignature.symbol, original.symbol);
    assert.notEqual(editedSignature.identity, original.identity);
  });

  it('ignores inline disable directives while measuring', async () => {
    const candidates = await measureSource(
      'lib/sample.ts',
      `// eslint-disable-next-line max-lines-per-function\n${fn('tally', 51)}`,
    );
    assert.equal(candidates.length, 1);
    assert.equal(firstCandidate(candidates).line, 2);
  });

  it('validates the exception schema and evidence paths', async () => {
    const root = fixtureRoot();
    try {
      const candidate = firstCandidate(await measureSource('lib/sample.ts', fn('tally', 51)));
      const reviewed = exception(candidate);
      assert.deepEqual(validateSizePolicy([], { exceptions: {} }, root), [
        'policy.exceptions must be an array',
      ]);
      const { owner, ...withoutOwner } = reviewed;
      assert.equal(owner, 'lint core');
      for (const entry of [withoutOwner, { ...reviewed, owner: '  ' }]) {
        assert.match(
          firstIssue(validateSizePolicy([candidate], { exceptions: [entry] }, root)),
          /owner/,
        );
      }
      for (const test of ['tests/fixtures/size-policy.json', 'tests/helpers/size-policy.ts']) {
        assert.match(
          firstIssue(
            validateSizePolicy([candidate], { exceptions: [{ ...reviewed, test }] }, ROOT),
          ),
          /must match tests/,
        );
      }
      const badLines = validateSizePolicy(
        [candidate],
        { exceptions: [{ ...reviewed, lines: 0 }] },
        root,
      );
      assert.ok(badLines.some((issue) => issue.includes('lines')));
      const outside = validateSizePolicy(
        [candidate],
        { exceptions: [{ ...reviewed, test: '../outside.test.ts' }] },
        root,
      );
      assert.ok(outside.some((issue) => issue.includes('permission test')));
      const missing = validateSizePolicy(
        [candidate],
        { exceptions: [{ ...reviewed, test: 'tests/missing.test.ts' }] },
        root,
      );
      assert.ok(missing.some((issue) => issue.includes('permission test')));
      const duplicated = validateSizePolicy(
        [candidate],
        { exceptions: [reviewed, reviewed] },
        root,
      );
      assert.ok(duplicated.some((issue) => issue.startsWith('duplicate size exception:')));
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('reports a suppression count mismatch', async () => {
    for (const count of [0, -1, 1.5]) {
      assert.ok(
        validateSuppressions({ exceptions: [] }, { 'gone.ts': { arbitrary: { count } } }).length >
          0,
      );
    }
    const candidate = firstCandidate(await measureSource('lib/sample.ts', fn('tally', 51)));
    const issues = validateSuppressions(
      { exceptions: [exception(candidate)] },
      { 'lib/sample.ts': { 'max-lines-per-function': { count: 2 } } },
    );
    assert.equal(issues.length, 1);
    assert.ok(firstIssue(issues).startsWith('suppression count mismatch: lib/sample.ts'));
    assert.ok(
      firstIssue(issues).includes('max-lines-per-function; policy 1, eslint-suppressions.json 2'),
    );
    assert.deepEqual(validateSuppressions({ exceptions: [exception(candidate)] }, {}), [
      'suppression count mismatch: lib/sample.ts max-lines-per-function; policy 1, eslint-suppressions.json 0',
    ]);
    assert.deepEqual(
      validateSuppressions({ exceptions: [] }, { 'lib/sample.ts': { 'max-lines': 'nope' } }),
      ['eslint-suppressions.json must map files to rule counts'],
    );
  });
});
