import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { lint } from '../lib/lint/index.ts';
import { parse } from '../lib/lint/parser.ts';

// rules/feynman-contract.md asks for "ASCII tree (+--)"; the linter also draws trees with
// ├── and └──. The parser must treat both forms as diagrams.
const forms = {
  '├── and └──': (a: string, b: string) => ['Project', `├── ${a}`, `└── ${b}`].join('\n'),
  '+--': (a: string, b: string) => ['Project', `+-- ${a}`, `+-- ${b}`].join('\n'),
};

describe('tree branches in plain text', () => {
  for (const [name, tree] of Object.entries(forms)) {
    it(`parses a tree drawn with ${name} as a diagram`, () => {
      const nodes = parse(`Intro text.\n\n${tree('src', 'tests')}\n\nOutro text.`);
      assert.equal(nodes.length, 1);
      assert.match(nodes.map(({ content }) => content).join('\n'), /src/);
    });

    it(`lints a tree drawn with ${name} like any other diagram`, () => {
      const issues = lint(tree('a --> b', 'c → d'), { rules: ['L03'] }).issues;
      assert.deepEqual(
        issues.map(({ rule }) => rule),
        ['L03'],
      );
    });
  }

  it('does not take +--> flow branches or +--- table borders for trees', () => {
    assert.deepEqual(parse('Rates are fixed\n+--> see below'), []);
    assert.deepEqual(parse('Rates are fixed\n+---+---+'), []);
  });
});
