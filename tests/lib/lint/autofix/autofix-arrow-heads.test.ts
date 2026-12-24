// tests/lib/lint/autofix/autofix-arrow-heads.test.ts — arrow alignment in autofix (Pattern A):
// heads lined up by shaft length stay lined up, and padding never splits a
// connector from its arrow or shifts an arrow that starts its row.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { autofix } from '../../../../lib/lint/autofix.ts';

test('Pattern A — arrow heads and connectors: keeps heads that share a column through different shaft lengths', () => {
  for (const rows of [
    ['Build  ───→ Test', 'Lint ─────→ Deploy'],
    ['A    ---> B', 'CC -----> D'],
  ]) {
    const text = rows.join('\n');
    assert.equal(autofix(text), text);
  }
});

test('Pattern A — arrow heads and connectors: brings a nearby row to heads aligned by shaft length', () => {
  const before = ['Build  ───→ Test', 'Lint ─────→ Deploy', 'Ship ──→ Done'].join('\n');
  const after = ['Build  ───→ Test', 'Lint ─────→ Deploy', 'Ship    ──→ Done'].join('\n');
  assert.equal(autofix(before), after);
});

test('Pattern A — arrow heads and connectors: never separates a box-drawing connector from the arrow it continues', () => {
  for (const rows of [
    ['root', '├──→ a', '├──→ b', '└──→ c'],
    ['  ├──→ a', '  ├─→ bb'],
    ['A ──┬──→ x', 'BB ─┴──→ y'],
    ['╰──→ a', '╰──→ bb'],
  ]) {
    const text = rows.join('\n');
    assert.equal(autofix(text), text);
  }
});

test('Pattern A — arrow heads and connectors: leaves an arrow that starts its row, and its indentation, unchanged', () => {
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

test('Pattern A — arrow heads and connectors: keeps the rows around a row it cannot move in their column', () => {
  for (const rows of [
    ['Build ──→ a', '      ──→ b', 'Go    ──→ c', 'Run   ──→ d'],
    ['Build ──→ a', '     ├──→ b', 'Go    ──→ c', 'Run   ──→ d'],
    ['Client    ──→ API', 'Server    ──→ DB', '          ──→ Cache'],
    ['Go    ──→ a', '└────→ b', 'Lint  ──→ c'],
    ['Go → t0', '└────→ t1', '漢字 → t2', '      --> t3'],
  ]) {
    const text = rows.join('\n');
    assert.equal(autofix(text), text);
  }
});

test('Pattern A — arrow heads and connectors: lines up the other rows with a row it cannot move', () => {
  const before = ['Build ──→ a', '      ──→ b', 'Go ──→ c'].join('\n');
  const after = ['Build ──→ a', '      ──→ b', 'Go    ──→ c'].join('\n');
  assert.equal(autofix(before), after);
});

test('Pattern A — arrow heads and connectors: leaves the group alone when the rows it cannot move leave no room', () => {
  for (const rows of [
    ['ab ──→ x', '├──→ y'],
    ['x ──→ b', '  ──→ a', '──→ c'],
  ]) {
    const text = rows.join('\n');
    assert.equal(autofix(text), text);
  }
});

test('Pattern A — arrow heads and connectors: keeps a left head written against the shaft part of the arrow', () => {
  for (const arrow of ['←──→', '<──>', '<-->', '<──→', '←--->']) {
    const before = ['a ' + arrow + ' b', 'bbbb ' + arrow + ' c'].join('\n');
    const after = ['a    ' + arrow + ' b', 'bbbb ' + arrow + ' c'].join('\n');
    assert.equal(autofix(before), after);
  }
});

test('Pattern A — arrow heads and connectors: keeps the left head of an arrow in a row of its own group', () => {
  const before = ['Run ←──→ a', 'Go ──→ b'].join('\n');
  assert.equal(autofix(before), ['Run ←──→ a', 'Go   ──→ b'].join('\n'));
});

test('Pattern A — arrow heads and connectors: does not take a left head that stands apart from the shaft', () => {
  const before = ['a ← ──→ b', 'bbbb ← ──→ c'].join('\n');
  assert.equal(autofix(before), ['a ←    ──→ b', 'bbbb ← ──→ c'].join('\n'));
});

test('Pattern A — arrow heads and connectors: still puts one space between text and an arrow glued to it', () => {
  const before = ['[x]──→ [a]', '[yy] ──→ [b]'].join('\n');
  assert.equal(autofix(before), ['[x]  ──→ [a]', '[yy] ──→ [b]'].join('\n'));
});
