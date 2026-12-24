// tests/lib/lint/frames/lint-frame-economy.test.ts — unit tests for frame economy rules (L11–L13, L15)
// Uses node:test + node:assert/strict. Zero deps.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { lint } from '../../../../lib/lint/index.ts';
import { estimateFrameCost } from '../../../../lib/lint/rules.ts';
import { required } from '../../../helpers/required.ts';

// ---------------------------------------------------------------------------
// L11 overdecoration — unit tests
// ---------------------------------------------------------------------------
test('L11 overdecoration — unit tests: frame with 5 inner lines flagged as warn', () => {
  const md =
    '```\n┌─────────┐\n│ a ... 1 │\n│ b ... 2 │\n│ c ... 3 │\n│ d ... 4 │\n│ e ... 5 │\n└─────────┘\n```';
  const result = lint(md);
  const l11 = result.issues.filter((i) => i.rule === 'L11');
  assert.ok(l11.length >= 1, 'should detect overdecoration');
  const issue = required(l11);
  assert.equal(issue.severity, 'warn');
  assert.match(issue.message, /5 items/);
  assert.match(issue.message, /saves ~\d+ chars/);
});

test('L11 overdecoration — unit tests: frame with 6 inner lines NOT flagged (boundary)', () => {
  const md =
    '```\n┌─────────┐\n│ a ... 1 │\n│ b ... 2 │\n│ c ... 3 │\n│ d ... 4 │\n│ e ... 5 │\n│ f ... 6 │\n└─────────┘\n```';
  const result = lint(md);
  assert.equal(result.issues.filter((i) => i.rule === 'L11').length, 0);
});

test('L11 overdecoration — unit tests: frame containing tree NOT flagged (whitelist) — L11 only', () => {
  const md =
    '```\n┌──────────────┐\n│ root         │\n│ ├── child    │\n│ └── leaf     │\n└──────────────┘\n```';
  const result = lint(md);
  assert.equal(result.issues.filter((i) => i.rule === 'L11').length, 0);
});

test('L11 overdecoration — unit tests: frame containing embedded table column NOT flagged (whitelist)', () => {
  const md =
    '```\n┌────────────────────────┐\n│ phase │ owner  │ state │\n│ alpha │ tom    │ done  │\n│ beta  │ jules  │ wip   │\n└────────────────────────┘\n```';
  const result = lint(md);
  assert.equal(result.issues.filter((i) => i.rule === 'L11').length, 0);
});

test('L11 overdecoration — unit tests: frame with 1 inner line is overdecoration (lower bound)', () => {
  const md = '```\n┌──────────┐\n│ alone ok │\n└──────────┘\n```';
  const result = lint(md);
  const l11 = result.issues.filter((i) => i.rule === 'L11');
  assert.equal(l11.length, 1);
  assert.match(required(l11).message, /1 items/);
});

test('L11 overdecoration — unit tests: no frame, no L11 fire', () => {
  const md = 'just prose\nwith no diagrams';
  const result = lint(md);
  assert.equal(result.issues.filter((i) => i.rule === 'L11').length, 0);
});

// ---------------------------------------------------------------------------
// L12 token-budget — unit tests
// ---------------------------------------------------------------------------
test('L12 token-budget — unit tests: estimateFrameCost returns required cost shape', () => {
  const cost = estimateFrameCost({
    top: '┌──────────┐',
    inner: ['│ a     │', '│ b     │'],
    bottom: '└──────────┘',
  });
  assert.equal(typeof cost.framing_chars, 'number');
  assert.equal(typeof cost.content_chars, 'number');
  assert.equal(typeof cost.border_chars, 'number');
  assert.equal(typeof cost.padding_chars, 'number');
  assert.equal(typeof cost.dotleader_equivalent, 'number');
  assert.equal(typeof cost.saving, 'number');
  assert.ok(cost.saving >= 0, 'saving must be non-negative');
});

test('L12 token-budget — unit tests: padding-dominated frame flagged', () => {
  const md =
    '```\n┌────────────────────────────┐\n│ a                          │\n│ b                          │\n│ c                          │\n└────────────────────────────┘\n```';
  const result = lint(md);
  const l12 = result.issues.filter((i) => i.rule === 'L12');
  assert.ok(l12.length >= 1);
  assert.equal(required(l12).severity, 'warn');
});

test('L12 token-budget — unit tests: content-dominated frame NOT flagged', () => {
  const md =
    '```\n┌──────────────────────────────┐\n│ deploy production step alpha │\n│ deploy production step beta  │\n└──────────────────────────────┘\n```';
  const result = lint(md);
  const l12 = result.issues.filter((i) => i.rule === 'L12');
  assert.equal(l12.length, 0);
});

test('L12 token-budget — unit tests: tree composition inside frame is NOT flagged (whitelist)', () => {
  const md =
    '```\n┌──────────────┐\n│ root         │\n│ ├── child    │\n│ └── leaf     │\n└──────────────┘\n```';
  const result = lint(md);
  assert.equal(result.issues.filter((i) => i.rule === 'L12').length, 0);
});

// ---------------------------------------------------------------------------
// L13 double-wrap — unit tests
// ---------------------------------------------------------------------------
test('L13 double-wrap — unit tests: tree inside frame flagged', () => {
  const md = '```\n┌──────────┐\n│ root     │\n│ ├── a    │\n│ └── b    │\n└──────────┘\n```';
  const result = lint(md);
  const l13 = result.issues.filter((i) => i.rule === 'L13');
  assert.ok(l13.length >= 1);
  assert.equal(required(l13).severity, 'warn');
});

test('L13 double-wrap — unit tests: bare tree (no frame) NOT flagged', () => {
  const md = '```\nroot\n├── a\n└── b\n```';
  const result = lint(md);
  assert.equal(result.issues.filter((i) => i.rule === 'L13').length, 0);
});

test('L13 double-wrap — unit tests: frame without tree NOT flagged', () => {
  const md =
    '```\n┌─────────┐\n│ a       │\n│ b       │\n│ c       │\n│ d       │\n│ e       │\n│ f       │\n└─────────┘\n```';
  const result = lint(md);
  assert.equal(result.issues.filter((i) => i.rule === 'L13').length, 0);
});

test('L13 double-wrap — unit tests: L11 and L13 are complementary on tree-in-frame: L11 silent, L13 fires', () => {
  // Tree inside frame: L11 whitelists (so does not fire), L13 detects.
  const md = '```\n┌──────────┐\n│ root     │\n│ ├── a    │\n│ └── b    │\n└──────────┘\n```';
  const result = lint(md);
  const l11 = result.issues.filter((i) => i.rule === 'L11');
  const l13 = result.issues.filter((i) => i.rule === 'L13');
  assert.equal(l11.length, 0, 'L11 must whitelist tree-in-frame');
  assert.ok(l13.length >= 1, 'L13 must detect tree-in-frame');
});

// ---------------------------------------------------------------------------
// A01 regression: titled frames (┌─ Title ─┐) must be caught by L11/L12/L13
// Prior to the fix, L11/L12/L13 used /^(\s*)┌─+┐\s*$/ which missed titled openers.
// ---------------------------------------------------------------------------
test('A01 regression — titled frames caught by L11/L12/L13: titled frame with tree inside is caught by L13 (not invisible)', () => {
  const md = '```\n┌─ Section ─┐\n│ root      │\n│ ├── a     │\n│ └── b     │\n└───────────┘\n```';
  const result = lint(md);
  const l13 = result.issues.filter((i) => i.rule === 'L13');
  assert.ok(l13.length >= 1, 'titled frame with tree must be caught by L13');
  assert.equal(required(l13).severity, 'warn');
});

test('A01 regression — titled frames caught by L11/L12/L13: titled frame with ≤5 items is caught by L11 (not invisible)', () => {
  // Titled opener: ┌─ Status ─┐  (has non-dash text after ┌─)
  const md = '```\n┌─ Status ─┐\n│ a ... ok │\n│ b ... ok │\n│ c ... ok │\n└──────────┘\n```';
  const result = lint(md);
  const l11 = result.issues.filter((i) => i.rule === 'L11');
  assert.ok(l11.length >= 1, 'titled frame with 3 items must be caught by L11');
  assert.equal(required(l11).severity, 'warn');
});

test('A01 regression — titled frames caught by L11/L12/L13: titled frame with padding-dominated content is caught by L12 (not invisible)', () => {
  const md =
    '```\n┌─ Wide frame ─────────────────────────┐\n│ a                                    │\n│ b                                    │\n│ c                                    │\n└──────────────────────────────────────┘\n```';
  const result = lint(md);
  const l12 = result.issues.filter((i) => i.rule === 'L12');
  assert.ok(l12.length >= 1, 'titled frame with wide padding must be caught by L12');
  assert.equal(required(l12).severity, 'warn');
});

// ---------------------------------------------------------------------------
// L15 — Homogeneous frame: direct unit tests
// ---------------------------------------------------------------------------
test('L15 homogeneous frame — unit tests: frame wrapping kv pairs flagged', () => {
  const md =
    '```\n┌──────────────────┐\n│ name: Alice      │\n│ role: engineer   │\n│ team: backend    │\n└──────────────────┘\n```';
  const result = lint(md);
  const l15 = result.issues.filter((i) => i.rule === 'L15');
  assert.ok(l15.length >= 1, 'kv frame should be flagged by L15');
  const issue = required(l15);
  assert.equal(issue.severity, 'warn');
  assert.ok(issue.message.includes('kv'));
});

test('L15 homogeneous frame — unit tests: frame wrapping bullets flagged', () => {
  const md =
    '```\n┌────────────────┐\n│ - alpha        │\n│ - beta         │\n│ - gamma        │\n└────────────────┘\n```';
  const result = lint(md);
  const l15 = result.issues.filter((i) => i.rule === 'L15');
  assert.ok(l15.length >= 1, 'bullet frame should be flagged by L15');
  assert.ok(required(l15).message.includes('bullet'));
});

test('L15 homogeneous frame — unit tests: frame with arrow-bearing content NOT flagged by L15 (complex guard)', () => {
  // Arrow content triggers the complex-frame guard
  // so L15 skips this frame.
  const md =
    '```\n┌────────────────────┐\n│ [A] → [B]          │\n│ step → next step   │\n└────────────────────┘\n```';
  const result = lint(md);
  assert.equal(
    result.issues.filter((i) => i.rule === 'L15').length,
    0,
    'frame with arrows should not be flagged by L15 (complex guard)',
  );
});

test('L15 homogeneous frame — unit tests: frame with only 1 inner line NOT flagged by L15 (needs ≥2)', () => {
  const md = '```\n┌────────────┐\n│ name: Alice │\n└────────────┘\n```';
  const result = lint(md);
  assert.equal(
    result.issues.filter((i) => i.rule === 'L15').length,
    0,
    'single-line frame should not be flagged by L15',
  );
});

test('L15 homogeneous frame — unit tests: titled frame wrapping prose flagged by L15', () => {
  const md =
    '```\n┌─ Notes ──────────────────┐\n│ first observation here   │\n│ second observation here  │\n└──────────────────────────┘\n```';
  const result = lint(md);
  const l15 = result.issues.filter((i) => i.rule === 'L15');
  assert.ok(l15.length >= 1, 'titled frame wrapping prose should be flagged by L15');
  assert.ok(required(l15).message.includes('prose'));
});
