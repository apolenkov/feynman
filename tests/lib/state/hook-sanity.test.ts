// tests/lib/state/hook-sanity.test.ts — unit tests for assertTagPairs, the <intensity>
// tag pair check
// Uses node:test + node:assert/strict. Imports assertTagPairs from the shared
// core — no child-process spawn needed.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { assertTagPairs } from '../../../lib/state/index.ts';

test('assertTagPairs: returns true for well-formed rules file with matching tag pairs', () => {
  const content = [
    '<intensity name="lite">rules lite</intensity>',
    '<intensity name="full">rules full</intensity>',
    '<intensity name="ultra">rules ultra</intensity>',
  ].join('\n');
  assert.equal(assertTagPairs(content), true);
});

test('assertTagPairs: returns false for malformed file with unmatched opening tag', () => {
  const content = [
    '<intensity name="lite">rules lite</intensity>',
    '<intensity name="full">rules full without closing tag',
  ].join('\n');
  assert.equal(assertTagPairs(content), false);
});
