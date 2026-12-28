import assert from 'node:assert/strict';
import { test } from 'node:test';

import { OUTSIDE_FENCE } from '../../../lib/lint/syntax/fences.ts';
import { blockChange } from '../../../lib/lint/syntax/markdown-blocks.ts';
import { verifiedFix } from '../../../lib/lint/verified-fix.ts';

test('Markdown block comparison distinguishes literal text from active block markers', () => {
  for (const [before, after, expected] of [
    ['plain', '# Heading', 'Markdown headings'],
    ['plain', 'title\n---', 'Markdown thematic breaks'],
    ['plain', 'a | b\n--- | ---', 'Markdown tables'],
    ['plain', '[ref]: address', 'link definitions'],
    ['plain', '[WARN]: disk is full', undefined],
    ['plain', '> - <details>', 'HTML blocks'],
    ['```text\nplain\n```', '```text\n# Heading\n```', undefined],
  ] as const) {
    assert.equal(blockChange(before, after, OUTSIDE_FENCE), expected);
  }
});

test('verified fix is a pure operation that returns safe output and refuses block changes', () => {
  const safe = '┌──────────┐\n│ example  │\n└──────────┘\n';
  assert.equal(verifiedFix(safe), '- example\n');
  const denied = '┌──────────┐\n│ # Title  │\n└──────────┘\n';
  assert.throws(() => verifiedFix(denied), /would change Markdown headings at line 1/u);
});
