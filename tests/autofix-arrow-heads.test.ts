// tests/autofix-arrow-heads.test.ts — arrow alignment in autofix (Pattern A):
// heads lined up by shaft length stay lined up, and padding never splits a
// connector from its arrow or shifts an arrow that starts its row.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { autofix } from '../lib/lint/autofix.ts';

describe('Pattern A — arrow heads and connectors', () => {
  it('keeps heads that share a column through different shaft lengths', () => {
    for (const rows of [
      ['Build  ───→ Test', 'Lint ─────→ Deploy'],
      ['A    ---> B', 'CC -----> D'],
    ]) {
      const text = rows.join('\n');
      assert.equal(autofix(text), text);
    }
  });

  it('brings a nearby row to heads aligned by shaft length', () => {
    const before = ['Build  ───→ Test', 'Lint ─────→ Deploy', 'Ship ──→ Done'].join('\n');
    const after = ['Build  ───→ Test', 'Lint ─────→ Deploy', 'Ship    ──→ Done'].join('\n');
    assert.equal(autofix(before), after);
  });

  it('never separates a box-drawing connector from the arrow it continues', () => {
    for (const rows of [
      ['root', '├──→ a', '├──→ b', '└──→ c'],
      ['  ├──→ a', '  ├─→ bb'],
      ['A ──┬──→ x', 'BB ─┴──→ y'],
    ]) {
      const text = rows.join('\n');
      assert.equal(autofix(text), text);
    }
  });

  it('leaves an arrow that starts its row, and its indentation, unchanged', () => {
    for (const rows of [
      ['──→ a', '──→ b'],
      ['  ──→ a', '  ──→ b'],
      ['──→ a', '  ──→ b'],
      ['Client ──→ API', '       ──→ Cache'],
    ]) {
      const text = rows.join('\n');
      assert.equal(autofix(text), text);
    }
  });

  it('still puts one space between text and an arrow glued to it', () => {
    const before = ['[x]──→ [a]', '[yy] ──→ [b]'].join('\n');
    assert.equal(autofix(before), ['[x]  ──→ [a]', '[yy] ──→ [b]'].join('\n'));
  });
});
