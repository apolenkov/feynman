// tests/lib/lint/autofix/autofix-repair-contract.test.ts — one contract per rule
// with an autofix: the text before, the exact text after, proof the repair cleared
// the issues it claims, that the fixed document still parses, and that a second
// run changes nothing. The shared damage contract (words, issues, idempotency)
// comes from tests/helpers/autofix-invariants.ts.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { autofix } from '../../../../lib/lint/autofix.ts';
import { lint } from '../../../../lib/lint/index.ts';
import { parse } from '../../../../lib/lint/parser.ts';
import { assertRepairsNoDamage } from '../../../helpers/autofix-invariants.ts';

function fenced(...rows: readonly string[]): string {
  return ['```', ...rows, '```'].join('\n');
}

function rulesWithIssues(text: string, rules: readonly string[]): string[] {
  return lint(text, { rules })
    .issues.map((entry) => `${entry.rule}/${entry.severity}`)
    .toSorted();
}

// ---------------------------------------------------------------------------
// L08/L09 — frame width and right-edge alignment repair
// ---------------------------------------------------------------------------
const alignOptions = { processFenced: true } as const;
const alignBefore = fenced(
  '┌──────────────┐',
  '│ api    ──→ db      │',
  '│ web    ──→ api  │',
  '│ cache  ──→ db   │',
  '│ queue  ──→ db   │',
  '│ log    ──→ db   │',
  '│ gate   ──→ web  │',
  '└──────────────┘',
);
const alignAfter = fenced(
  '┌───────────────┐',
  '│ api    ──→ db │',
  '│ web    ──→ api│',
  '│ cache  ──→ db │',
  '│ queue  ──→ db │',
  '│ log    ──→ db │',
  '│ gate   ──→ web│',
  '└───────────────┘',
);

test('L08/L09 contract — a frame over-wide at one row comes back aligned, parseable and stable', () => {
  assert.deepEqual(rulesWithIssues(alignBefore, ['L08', 'L09']), [
    'L08/error',
    'L08/error',
    'L08/error',
    'L08/error',
    'L08/error',
    'L08/error',
    'L09/error',
    'L09/error',
    'L09/error',
    'L09/error',
    'L09/error',
    'L09/error',
  ]);
  assert.equal(autofix(alignBefore, alignOptions), alignAfter);
  assert.deepEqual(lint(alignAfter, { rules: ['L01', 'L08', 'L09'] }).issues, []);
  assert.equal(parse(alignAfter).length, 1, 'the repaired frame must parse as one diagram');
  assertRepairsNoDamage(alignBefore, alignAfter, alignOptions);
});

// ---------------------------------------------------------------------------
// L11 — dot-leader conversion of an overdecorated frame
// ---------------------------------------------------------------------------
const l11Options = { processFenced: true, convertL11: true } as const;
const l11Before = fenced(
  '┌─ Deploy ─────┐',
  '│ s1  ← готов  │',
  '│ s2  ✓ done   │',
  '└──────────────┘',
);
const l11After = fenced('Deploy', 's1 .... ← готов', 's2 .... ✓ done');

test('L11 contract — an overdecorated frame becomes a dot-leader list, silent and stable', () => {
  assert.deepEqual(rulesWithIssues(l11Before, ['L11']), ['L11/warn']);
  assert.equal(autofix(l11Before, l11Options), l11After);
  assert.deepEqual(lint(l11After, { rules: ['L11'] }).issues, []);
  assert.deepEqual(lint(l11After).issues, [], 'the converted block must stay issue-free');
  assert.equal(parse(l11After).length, 0, 'the dot-leader list parses as plain text');
  assertRepairsNoDamage(l11Before, l11After, l11Options);
});

// ---------------------------------------------------------------------------
// L15 — plain conversion of a homogeneous frame
// ---------------------------------------------------------------------------
const l15Options = { processFenced: true, convertL15: true } as const;
const l15Before = fenced(
  '┌───────────────────────┐',
  '│ host:    api.internal │',
  '│ port:    8443         │',
  '│ timeout: 30s          │',
  '└───────────────────────┘',
);
const l15After = fenced('host:    api.internal', 'port:    8443', 'timeout: 30s');

test('L15 contract — a k:v frame becomes plain lines, silent and stable', () => {
  assert.ok(rulesWithIssues(l15Before, ['L15']).includes('L15/warn'));
  assert.equal(autofix(l15Before, l15Options), l15After);
  assert.deepEqual(lint(l15After, { rules: ['L15'] }).issues, []);
  assert.deepEqual(lint(l15After).issues, [], 'the converted block must stay issue-free');
  assert.equal(parse(l15After).length, 0, 'the plain lines parse as plain text');
  assertRepairsNoDamage(l15Before, l15After, l15Options);
});

// ---------------------------------------------------------------------------
// Arrow head alignment
// ---------------------------------------------------------------------------
const arrowOptions = { processFenced: true } as const;
const arrowBefore = fenced('[A] --> b', '[BB]  --> c');
const arrowAfter = fenced('[A]  --> b', '[BB] --> c');

test('arrow contract — heads line up, the arrow style and the diagram survive', () => {
  assert.equal(autofix(arrowBefore, arrowOptions), arrowAfter);
  assert.deepEqual(rulesWithIssues(arrowBefore, ['L03']), []);
  assert.deepEqual(lint(arrowAfter, { rules: ['L03'] }).issues, [], 'alignment kept L03 clean');
  assert.equal(parse(arrowAfter).length, 1, 'the aligned rows must parse as one diagram');
  assert.deepEqual(lint(arrowAfter).issues, []);
  assertRepairsNoDamage(arrowBefore, arrowAfter, arrowOptions);
});

// ---------------------------------------------------------------------------
// Junction fan alignment
// ---------------------------------------------------------------------------
const junctionOptions = { processFenced: true } as const;
const junctionBefore = fenced('[A] ──┐', '[BB] ──┘');
const junctionAfter = fenced('[A]  ──┐', '[BB] ──┘');

test('junction contract — corners line up and clear the L01 error of the uneven fan', () => {
  assert.deepEqual(rulesWithIssues(junctionBefore, ['L01']), ['L01/error', 'L01/error']);
  assert.equal(autofix(junctionBefore, junctionOptions), junctionAfter);
  assert.deepEqual(lint(junctionAfter, { rules: ['L01'] }).issues, []);
  assert.equal(parse(junctionAfter).length, 1, 'the aligned fan must parse as one diagram');
  assert.deepEqual(lint(junctionAfter).issues, []);
  assertRepairsNoDamage(junctionBefore, junctionAfter, junctionOptions);
});

// ---------------------------------------------------------------------------
// Separator length normalization
// ---------------------------------------------------------------------------
const separatorBefore = ['section one', '─────', 'body', '', 'section two', '──────', 'body'].join(
  '\n',
);
const separatorAfter = ['section one', '──────', 'body', '', 'section two', '──────', 'body'].join(
  '\n',
);

test('separator contract — separators grow to one length and the document parses as before', () => {
  assert.equal(autofix(separatorBefore, alignOptions), separatorAfter);
  assert.deepEqual(lint(separatorAfter).issues, []);
  assert.equal(
    parse(separatorAfter).length,
    parse(separatorBefore).length,
    'normalization must not change how many blocks parse',
  );
  assertRepairsNoDamage(separatorBefore, separatorAfter, alignOptions);
});
