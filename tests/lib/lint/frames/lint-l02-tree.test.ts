import assert from 'node:assert/strict';
import { test } from 'node:test';

import { lint } from '../../../../lib/lint/index.ts';

const fenced = (content: string): string => `\`\`\`\n${content}\n\`\`\``;
/** 1-based line numbers inside the fenced block (the first content line is 1). */
const l02Lines = (content: string): number[] =>
  lint(fenced(content), { rules: ['L02'] })
    .issues.filter(({ rule }) => rule === 'L02')
    .map(({ line }) => line - 1);

test('L02 last child of a nested group: flags a last ├── at depth 2 even when a later group reuses the same prefix', () => {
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

test('L02 last child of a nested group: flags a last ├── at depth 2 under a closed parent', () => {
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

test('L02 last child of a nested group: accepts a correctly drawn nested tree', () => {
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

test('L02 last child of a nested group: keeps depth 0 and 1 verdicts', () => {
  assert.deepEqual(l02Lines('├── a\n├── b'), [2]);
  assert.deepEqual(l02Lines('├── a\n│   ├── b\n│   └── c\n└── d'), []);
  assert.deepEqual(l02Lines('├── a\n│   ├── b\n└── d'), [2]);
});

type RandomTree = RandomTree[];

function createSeededRandom(initialSeed: number): () => number {
  let seed = initialSeed;
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
}

function growTree(depth: number, random: () => number): RandomTree {
  const count = depth >= 4 || random() < 0.35 ? 0 : 1 + Math.floor(random() * 3);
  return Array.from({ length: count }, () => growTree(depth + 1, random));
}

function childConnector(last: boolean, wrong: boolean): string {
  return last && !wrong ? '└── ' : '├── ';
}

function childPrefix(prefix: string, last: boolean): string {
  return `${prefix}${last ? '    ' : '│   '}`;
}

function drawTreeChildren(
  children: RandomTree,
  prefix: string,
  ctx: Readonly<{ random: () => number; lines: string[]; expected: number[]; flipLast: number }>,
): void {
  for (const [index, child] of children.entries()) {
    const last = index === children.length - 1;
    const wrong = last && ctx.random() < ctx.flipLast;
    ctx.lines.push(`${prefix}${childConnector(last, wrong)}n${String(ctx.lines.length)}`);
    if (wrong) ctx.expected.push(ctx.lines.length);
    drawTreeChildren(child, childPrefix(prefix, last), ctx);
  }
}

test('L02 last child of a nested group: matches an independent oracle on seeded random trees', () => {
  const random = createSeededRandom(20261206);
  const lines: string[] = [];
  const expected: number[] = [];
  for (let trial = 0; trial < 1500; trial += 1) {
    lines.length = 0;
    expected.length = 0;
    lines.push('root');
    const roots = Array.from({ length: 1 + Math.floor(random() * 3) }, () => growTree(1, random));
    drawTreeChildren(roots, '', { random, lines, expected, flipLast: 0.3 });
    assert.deepEqual(l02Lines(lines.join('\n')), expected, lines.join('\n'));
  }
});
