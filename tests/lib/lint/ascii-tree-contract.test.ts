import assert from 'node:assert/strict';
import { test } from 'node:test';

import { lint } from '../../../lib/lint/index.ts';
import { parse } from '../../../lib/lint/parser.ts';

// rules/feynman-contract.md asks for "ASCII tree (+--)"; the linter also draws trees with
// ├── and └──. The parser must treat both forms as diagrams.
const forms = {
  '├── and └──': (a: string, b: string) => ['Project', `├── ${a}`, `└── ${b}`].join('\n'),
  '+--': (a: string, b: string) => ['Project', `+-- ${a}`, `+-- ${b}`].join('\n'),
};

for (const [name, tree] of Object.entries(forms)) {
  test(`tree branches in plain text: parses a tree drawn with ${name} as a diagram`, () => {
    const nodes = parse(`Intro text.\n\n${tree('src', 'tests')}\n\nOutro text.`);
    assert.equal(nodes.length, 1);
    assert.match(nodes.map(({ content }) => content).join('\n'), /src/);
  });

  test(`tree branches in plain text: lints a tree drawn with ${name} like any other diagram`, () => {
    const issues = lint(tree('a --> b', 'c → d'), { rules: ['L03'] }).issues;
    assert.deepEqual(
      issues.map(({ rule }) => rule),
      ['L03'],
    );
  });
}

test('tree branches in plain text: does not take +--> flow branches, +--- table borders, +--x or a bare +-- for trees', () => {
  assert.deepEqual(parse('Rates are fixed\n+--> see below'), []);
  assert.deepEqual(parse('Rates are fixed\n+---+---+'), []);
  assert.deepEqual(parse('Rates are fixed\n+--x see below'), []);
  assert.deepEqual(parse('Rates are fixed\n+--'), []);
});

test('tree branches in plain text: lints a +-- tree inside a fence without a language like any other diagram', () => {
  const fenced = ['```', 'Project', '+-- a --> b', '+-- c → d', '```'].join('\n');
  assert.deepEqual(
    lint(fenced, { rules: ['L03'] }).issues.map(({ rule }) => rule),
    ['L03'],
  );
  const sqlDiff = [
    '```',
    '-SELECT a;',
    '+--x users --> orders, see → page',
    '+SELECT a;',
    '```',
  ].join('\n');
  assert.deepEqual(lint(sqlDiff, { rules: ['L03'] }).issues, []);
});
