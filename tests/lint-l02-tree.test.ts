import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { lint } from '../lib/lint/index.ts';

const fenced = (content: string): string => `\`\`\`\n${content}\n\`\`\``;
/** 1-based line numbers inside the fenced block (the first content line is 1). */
const l02Lines = (content: string): number[] =>
  lint(fenced(content), { rules: ['L02'] })
    .issues.filter(({ rule }) => rule === 'L02')
    .map(({ line }) => line - 1);

describe('L02 last child of a nested group', () => {
  it('flags a last ├── at depth 2 even when a later group reuses the same prefix', () => {
    const tree = [
      'root',
      '├── a',
      '│   ├── b',
      '│   │   ├── x', // last child of b, must be └──
      '│   ├── c',
      '│   │   └── y',
      '│   └── d',
      '└── z',
    ].join('\n');
    assert.deepEqual(l02Lines(tree), [4]);
  });

  it('flags a last ├── at depth 2 under a closed parent', () => {
    const tree = [
      '└── a',
      '    ├── b',
      '    │   ├── x',
      '    ├── c',
      '    │   └── y',
      '    └── d',
    ].join('\n');
    assert.deepEqual(l02Lines(tree), [3]);
  });

  it('accepts a correctly drawn nested tree', () => {
    const tree = [
      'root',
      '├── a',
      '│   ├── b',
      '│   │   └── x',
      '│   └── c',
      '│       ├── y',
      '│       └── w',
      '└── z',
    ].join('\n');
    assert.deepEqual(l02Lines(tree), []);
  });

  it('keeps depth 0 and 1 verdicts', () => {
    assert.deepEqual(l02Lines('├── a\n├── b'), [2]);
    assert.deepEqual(l02Lines('├── a\n│   ├── b\n│   └── c\n└── d'), []);
    assert.deepEqual(l02Lines('├── a\n│   ├── b\n└── d'), [2]);
  });

  it('matches an independent oracle on seeded random trees', () => {
    let seed = 20261206;
    const random = (): number => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };
    type Tree = Tree[];
    const grow = (depth: number): Tree =>
      Array.from({ length: depth >= 4 || random() < 0.35 ? 0 : 1 + Math.floor(random() * 3) }, () =>
        grow(depth + 1),
      );
    const lines: string[] = [];
    const expected: number[] = [];
    const draw = (children: Tree, prefix: string, flipLast: number): void => {
      for (const [index, child] of children.entries()) {
        const last = index === children.length - 1;
        const wrong = last && random() < flipLast;
        lines.push(`${prefix}${last && !wrong ? '└── ' : '├── '}n${lines.length}`);
        if (wrong) expected.push(lines.length);
        draw(child, prefix + (last ? '    ' : '│   '), flipLast);
      }
    };
    for (let trial = 0; trial < 1500; trial += 1) {
      lines.length = 0;
      expected.length = 0;
      lines.push('root');
      const roots = Array.from({ length: 1 + Math.floor(random() * 3) }, () => grow(1));
      draw(roots, '', 0.3);
      assert.deepEqual(l02Lines(lines.join('\n')), expected, lines.join('\n'));
    }
  });
});
