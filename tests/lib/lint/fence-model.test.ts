// tests/lib/lint/fence-model.test.ts — the linter and autofix find the same fenced
// blocks: one fence model (lib/lint/syntax/fences.ts) for both.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import * as fc from 'fast-check';

import { autofix } from '../../../lib/lint/autofix.ts';
import { lint } from '../../../lib/lint/index.ts';
import { parse } from '../../../lib/lint/parser.ts';

const block = fc.record({
  ticks: fc.integer({ min: 3, max: 5 }),
  tag: fc.constantFrom('', '', 'ts', 'text', ' ts', 'c++', 'ts title="a.ts"'),
  inner: fc.constantFrom('', '```', '```ts'),
  longerClose: fc.boolean(),
});

function renderFencedBlock(
  spec: Readonly<{ ticks: number; tag: string; inner: string; longerClose: boolean }>,
  k: number,
): string {
  const run = '`'.repeat(spec.ticks);
  // A shorter inner fence line is content of the outer block.
  const body = spec.ticks > 3 && spec.inner !== '' ? [spec.inner] : [];
  return [
    `Step ${String(k)}:`,
    '',
    run + spec.tag,
    ...body,
    `[x] --> [a${String(k)}]`,
    `[yy]  --> [b${String(k)}]`,
    spec.longerClose ? run + '`' : run,
    '',
  ].join('\n');
}

test('finds the same fenced blocks in lint and in --fix', async () => {
  await fc.assert(
    fc.property(fc.array(block, { minLength: 1, maxLength: 4 }), (blocks) => {
      const text = blocks.map(renderFencedBlock).join('\n');
      const nodes = parse(text).map((node) => node.content);
      const fixed = autofix(text, { processFenced: true }).split('\n');
      const lines = text.split('\n');
      blocks.forEach(({ tag }, k) => {
        const row = lines.indexOf(`[x] --> [a${String(k)}]`);
        assert.equal(
          nodes.some((content) => content.includes(`[a${String(k)}]`)),
          tag === '',
          `lint, block ${String(k)}`,
        );
        assert.equal(fixed[row] !== lines[row], tag === '', `--fix, block ${String(k)}`);
      });
    }),
    { seed: 20261206, numRuns: 200 },
  );
});

test('skips a tagged block whatever its tag looks like', () => {
  for (const open of ['``` ts', '```c++', '```ts title="a.ts"', '````ts']) {
    const close = open.startsWith('````') ? '````' : '```';
    assert.deepEqual(parse(`${open}\n┌──┐\n│ x │\n└──┘\n${close}`), [], open);
  }
});

test('reads a longer fence to its own closing line', () => {
  const text = '````\n```\n┌──┐\n│ x │\n└──┘\n```\n````';
  assert.deepEqual(
    parse(text).map(({ startLine, endLine }) => [startLine, endLine]),
    [[2, 7]],
  );
});

test('numbers lines the same way for every line ending', () => {
  const rows = ['Prose right above.', '```', '┌──┐', '│ x│', '└──┘', '```', 'a', 'привetствие'];
  const report = (text: string) =>
    lint(text, { rules: ['L14', 'L10'] }).issues.map((issue) => [issue.rule, issue.line]);
  const expected = report(rows.join('\n'));
  assert.notDeepEqual(expected, []);
  for (const ending of ['\r\n', '\r'])
    assert.deepEqual(report(rows.join(ending)), expected, JSON.stringify(ending));
});

test('fixes a CRLF or CR file as LF and keeps its line ending', () => {
  const text = 'Step:\n\n```\n[x] --> [a]\n[yy]  --> [b]\n```\n';
  const fixed = autofix(text, { processFenced: true });
  assert.notEqual(fixed, text);
  for (const ending of ['\r\n', '\r'])
    assert.equal(
      autofix(text.replaceAll('\n', ending), { processFenced: true }),
      fixed.replaceAll('\n', ending),
      JSON.stringify(ending),
    );
});

test('reads a ```mermaid line inside another block as content (L07)', () => {
  const ascii = '\n```\n[A] --> [B]\n```\n';
  const rules = (text: string) => lint(text, { rules: ['L07'] }).issues.map((issue) => issue.rule);
  assert.deepEqual(rules('```mermaid\ngraph TD\n```\n' + ascii), ['L07']);
  assert.deepEqual(rules('````markdown\n```mermaid\ngraph TD\n```\n````\n' + ascii), []);
  // Many blocks before the mermaid one: the search walks them in a loop.
  const many = '```\n```\n'.repeat(60_000) + '```mermaid\ngraph TD\n```\n' + ascii;
  assert.deepEqual(rules(many), ['L07']);
});

test('reads a prose line that starts with inline code as prose (L14)', () => {
  const report = (after: string) =>
    lint(['```', '┌──┐', '│ x│', '└──┘', '```', after].join('\n'), { rules: ['L14'] }).issues.map(
      (issue) => [issue.rule, issue.line],
    );
  assert.deepEqual(report('```npm ci``` runs it.'), [['L14', 5]]);
  assert.deepEqual(report('```npm ci``` runs it.'), report('It runs.'));
});

test('keeps a standalone block going through a line that starts with inline code', () => {
  const text = 'Intro.\n\nsrc/\n├── a.ts\n└── b.ts\n```npm ci``` installs it.';
  assert.deepEqual(
    parse(text).map(({ startLine, endLine }) => [startLine, endLine]),
    [[3, 6]],
  );
});
