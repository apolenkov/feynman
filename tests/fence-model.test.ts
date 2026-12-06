// tests/fence-model.test.ts — the linter and autofix find the same fenced
// blocks: one fence model (lib/lint/fences.ts) for both.

import { it } from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';
import { parse } from '../lib/lint/parser.ts';
import { lint } from '../lib/lint/index.ts';
import { autofix } from '../lib/lint/autofix.ts';

const block = fc.record({
  ticks: fc.integer({ min: 3, max: 5 }),
  tag: fc.constantFrom('', '', 'ts', 'text', ' ts', 'c++', 'ts title="a.ts"'),
  inner: fc.constantFrom('', '```', '```ts'),
  longerClose: fc.boolean(),
});

it('finds the same fenced blocks in lint and in --fix', () => {
  fc.assert(
    fc.property(fc.array(block, { minLength: 1, maxLength: 4 }), (blocks) => {
      const text = blocks
        .map(({ ticks, tag, inner, longerClose }, k) => {
          const run = '`'.repeat(ticks);
          // A shorter inner fence line is content of the outer block.
          const body = ticks > 3 && inner !== '' ? [inner] : [];
          return [
            `Step ${k}:`,
            '',
            run + tag,
            ...body,
            `[x] --> [a${k}]`,
            `[yy]  --> [b${k}]`,
            longerClose ? run + '`' : run,
            '',
          ].join('\n');
        })
        .join('\n');
      const nodes = parse(text).map((node) => node.content);
      const fixed = autofix(text, { processFenced: true }).split('\n');
      const lines = text.split('\n');
      blocks.forEach(({ tag }, k) => {
        const row = lines.indexOf(`[x] --> [a${k}]`);
        const linted = nodes.some((content) => content.includes(`[a${k}]`));
        const rewritten = fixed[row] !== lines[row];
        assert.equal(linted, tag === '', `lint, block ${k}`);
        assert.equal(rewritten, tag === '', `--fix, block ${k}`);
      });
    }),
    { seed: 20261206, numRuns: 200 },
  );
});

it('skips a tagged block whatever its tag looks like', () => {
  for (const open of ['``` ts', '```c++', '```ts title="a.ts"', '````ts']) {
    const close = open.startsWith('````') ? '````' : '```';
    assert.deepEqual(parse(`${open}\n┌──┐\n│ x │\n└──┘\n${close}`), [], open);
  }
});

it('reads a longer fence to its own closing line', () => {
  const text = '````\n```\n┌──┐\n│ x │\n└──┘\n```\n````';
  assert.deepEqual(
    parse(text).map(({ startLine, endLine }) => [startLine, endLine]),
    [[2, 7]],
  );
});

it('numbers lines the same way for every line ending', () => {
  const rows = ['Prose right above.', '```', '┌──┐', '│ x│', '└──┘', '```'];
  const report = (text: string) =>
    lint(text, { rules: ['L14'] }).issues.map((issue) => [issue.rule, issue.line]);
  const expected = report(rows.join('\n'));
  assert.notDeepEqual(expected, []);
  for (const ending of ['\r\n', '\r'])
    assert.deepEqual(report(rows.join(ending)), expected, JSON.stringify(ending));
});
