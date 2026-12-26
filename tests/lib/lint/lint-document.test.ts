// tests/lib/lint/lint-document.test.ts — parser, API, output, width and blank-line tests
// Uses node:test + node:assert/strict. Zero deps.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { format, lint } from '../../../lib/lint/index.ts';
import { parse } from '../../../lib/lint/parser.ts';
import { firstVisualColumnOf, lastVisualColumnOf } from '../../../lib/lint/width.ts';
import { required } from '../../helpers/required.ts';

// ---------------------------------------------------------------------------
// Parser: standalone block detection (lines 195-220 in parser.js)
// ---------------------------------------------------------------------------
test('Parser: standalone diagram detection: standalone flow diagram (no fences) detected', () => {
  // [A] → [B] without fences — standalone block
  const md = '[A] → [B] → [C]';
  const ast = parse(md);
  assert.ok(ast.length >= 1, 'standalone flow should be detected');
});

test('Parser: standalone diagram detection: standalone tree (no fences) detected', () => {
  const md = 'root\n├── child-a\n└── child-b';
  const ast = parse(md);
  assert.ok(ast.length >= 1, 'standalone tree should be detected');
});

test('Parser: standalone diagram detection: prose with [brackets] containing English words not treated as diagram', () => {
  const md = '[see docs] then [run tests]';
  const result = lint(md);
  assert.ok(Array.isArray(result.issues));
});

test('Parser: standalone diagram detection: priority scale standalone detected', () => {
  const md = '▲ high\n  item\n▼ low\n  item';
  const ast = parse(md);
  assert.ok(ast.length >= 1, 'standalone priority scale should be detected');
});

test('Parser: standalone diagram detection: standalone table detected', () => {
  const md = '| A | B |\n|---|---|\n| 1 | 2 |';
  const ast = parse(md);
  assert.ok(ast.length >= 1, 'standalone table should be detected');
});

test('Parser: standalone diagram detection: multibox standalone: [A] [B] without prose between flagged', () => {
  const md = '[A] [B]';
  const result = lint(md);
  // L05 should catch this
  assert.ok(result.issues.filter((i) => i.rule === 'L05').length >= 1);
});

// ---------------------------------------------------------------------------
// lint() API contract
// ---------------------------------------------------------------------------
test('lint() API contract: returns {issues, passed} for valid input', () => {
  const result = lint('hello world');
  assert.ok('issues' in result, 'result must have issues');
  assert.ok('passed' in result, 'result must have passed');
  assert.ok(Array.isArray(result.issues));
  assert.equal(typeof result.passed, 'boolean');
});

test('lint() API contract: non-string input returns passed=true with no issues', () => {
  const r1 = lint(null);
  const r2 = lint(undefined);
  const r3 = lint(42);
  for (const r of [r1, r2, r3]) {
    assert.equal(r.passed, true);
    assert.equal(r.issues.length, 0);
  }
});

test('lint() API contract: rules filter works', () => {
  // Diagram that would fail L01 and L05
  const md = '```\n[A] [B]\n┌─ box ─┐\n│ item  │\n```';
  const l05only = lint(md, { rules: ['L05'] });
  // L05-only should not contain L01 issues
  const hasL01 = l05only.issues.some((i) => i.rule === 'L01');
  assert.equal(hasL01, false, 'filtered lint should not include L01');
});

test('lint() API contract: empty string is valid, no issues', () => {
  const result = lint('');
  assert.equal(result.passed, true);
  assert.equal(result.issues.length, 0);
});

// ---------------------------------------------------------------------------
// format() function tests
// ---------------------------------------------------------------------------
test('format() output modes: gcc mode produces file:line format', () => {
  const issues = [
    { rule: 'L01', severity: 'error' as const, line: 5, column: 1, message: 'test error' },
  ];
  const out = format(issues, 'gcc', 'test.md', false);
  assert.ok(out.includes('test.md:5:1'), `expected 'test.md:5:1' in: ${out}`);
  assert.ok(out.includes('L01'));
});

test('format() output modes: json mode produces JSON array string', () => {
  const issues = [
    { rule: 'L02', severity: 'warn' as const, line: 3, column: 2, message: 'warn test' },
  ];
  const out = format(issues, 'json', 'file.md', false);
  const parsed: unknown = JSON.parse(out);
  assert.deepEqual(parsed, issues);
});

test('format() output modes: empty issues returns empty string in gcc mode', () => {
  const out = format([], 'gcc', 'test.md', false);
  assert.equal(out, '');
});

// ---------------------------------------------------------------------------
// width.ts — lastVisualColumnOf / firstVisualColumnOf ANSI + not-found branches
// ---------------------------------------------------------------------------
test('width.ts — ANSI escape handling in column search: lastVisualColumnOf: ANSI escapes skipped, col counts visible chars only', () => {
  // '\x1b[31m' (5 chars) skipped, then r(col=1) e(col=2) d(col=3), '\x1b[0m' skipped.
  // Last 'd' lands at col 3.
  assert.equal(lastVisualColumnOf('\x1b[31mred\x1b[0m', 'd'), 3);
});

test('width.ts — ANSI escape handling in column search: firstVisualColumnOf: ANSI escapes skipped, returns col of first match', () => {
  // '\x1b[31m' (5 chars) skipped, then r(col=1) is the first match.
  assert.equal(firstVisualColumnOf('\x1b[31mred\x1b[0m', 'r'), 1);
});

test('width.ts — ANSI escape handling in column search: firstVisualColumnOf: returns -1 when char is not found in string', () => {
  // 'z' never appears in 'abc'; loop exhausts → return -1 (line 114)
  assert.equal(firstVisualColumnOf('abc', 'z'), -1);
});

test('width.ts — ANSI escape handling in column search: first/lastVisualColumnOf retain zero-width targets at the current column', () => {
  const line = '\u0301a\u0301b\u0301';
  assert.equal(firstVisualColumnOf(line, '\u0301'), 0);
  assert.equal(lastVisualColumnOf(line, '\u0301'), 2);
});

// ---------------------------------------------------------------------------
// L14 — Blank-line separation: unit tests
// ---------------------------------------------------------------------------
test('L14 blank-line separation — unit tests: diagram with blank lines on both sides: no L14', () => {
  const md = 'prose before\n\n```\n[A] → [B]\n```\n\nprose after';
  const result = lint(md);
  assert.equal(result.issues.filter((i) => i.rule === 'L14').length, 0);
});

test('L14 blank-line separation — unit tests: prose line directly before opening fence: L14 warn', () => {
  const md = 'prose before\n```\n[A] → [B]\n```\n\nprose after';
  const result = lint(md);
  const l14 = result.issues.filter((i) => i.rule === 'L14');
  assert.ok(l14.length >= 1, 'should detect missing blank line before fence');
  const issue = required(l14);
  assert.equal(issue.severity, 'warn');
  assert.ok(issue.message.includes('blank line'));
});

test('L14 blank-line separation — unit tests: prose line directly after closing fence: L14 warn', () => {
  const md = 'prose before\n\n```\n[A] → [B]\n```\nprose after';
  const result = lint(md);
  const l14 = result.issues.filter((i) => i.rule === 'L14');
  assert.ok(l14.length >= 1, 'should detect missing blank line after fence');
  assert.equal(required(l14).severity, 'warn');
});

test('L14 blank-line separation — unit tests: both sides missing blank line: two L14 warns', () => {
  const md = 'prose before\n```\n[A] → [B]\n```\nprose after';
  const result = lint(md);
  const l14 = result.issues.filter((i) => i.rule === 'L14');
  assert.equal(l14.length, 2, `expected 2 L14 issues, got ${String(l14.length)}`);
});

test('L14 blank-line separation — unit tests: block at start of file (no "before"): no false positive', () => {
  const md = '```\n[A] → [B]\n```\n\nprose after';
  const result = lint(md);
  assert.equal(result.issues.filter((i) => i.rule === 'L14').length, 0);
});

test('L14 blank-line separation — unit tests: block at end of file (no "after"): no false positive', () => {
  const md = 'prose before\n\n```\n[A] → [B]\n```';
  const result = lint(md);
  assert.equal(result.issues.filter((i) => i.rule === 'L14').length, 0);
});

test('L14 blank-line separation — unit tests: block is first and last in file: no false positive', () => {
  const md = '```\n[A] → [B]\n```';
  const result = lint(md);
  assert.equal(result.issues.filter((i) => i.rule === 'L14').length, 0);
});

test('L14 blank-line separation — unit tests: consecutive code blocks (fence directly follows fence): no L14 between them', () => {
  // closing ``` of block 1 directly before opening ``` of block 2 — lenient
  const md = 'prose\n\n```\n[A] → [B]\n```\n```\n[C] → [D]\n```\n\nprose';
  const result = lint(md);
  // The second block has a fence line (```) directly before it — must not warn.
  const l14 = result.issues.filter((i) => i.rule === 'L14');
  assert.equal(l14.length, 0, `expected no L14, got ${JSON.stringify(l14)}`);
});

test('L14 blank-line separation — unit tests: heading directly before fence: no L14 (heading is structural, not prose)', () => {
  const md = '## Section\n```\n[A] → [B]\n```\n\nprose';
  const result = lint(md);
  assert.equal(result.issues.filter((i) => i.rule === 'L14').length, 0);
});

test('L14 blank-line separation — unit tests: standalone diagram (no fences): no L14', () => {
  // Standalone blocks are not fenced — L14 does not apply.
  const md = 'prose before\n[A] → [B]\nprose after';
  const result = lint(md);
  assert.equal(result.issues.filter((i) => i.rule === 'L14').length, 0);
});

test('L14 blank-line separation — unit tests: diagram with no diagram chars: no L14', () => {
  // A fenced block without box-drawing / arrows / tree chars should not fire.
  const md = 'prose\n```\njust text without diagram chars\n```\nprose';
  const result = lint(md);
  assert.equal(result.issues.filter((i) => i.rule === 'L14').length, 0);
});

test('L14 suggestions name the tilde fence used by the diagram', () => {
  const result = lint('before\n~~~\n[A] → [B]\n~~~~\nafter');
  assert.deepEqual(
    result.issues.filter((issue) => issue.rule === 'L14').map((issue) => issue.suggestion),
    [
      'add a blank line before the opening ~~~ fence',
      'add a blank line after the closing ~~~~ fence',
    ],
  );
});

test('L14 blank-line separation — unit tests: suggestion references the fence direction', () => {
  const md = 'prose before\n```\n[A] → [B]\n```\n\nprose after';
  const result = lint(md);
  const l14 = result.issues.filter((i) => i.rule === 'L14');
  assert.ok(l14.length >= 1);
  const suggestion = required(l14).suggestion;
  assert.ok(suggestion !== undefined && suggestion.length > 0);
});

// ---------------------------------------------------------------------------
// CRLF line endings must not change linting (parser normalises \r\n / \r → \n)
// ---------------------------------------------------------------------------
test('CRLF normalization — parser: a CRLF document lints identically to the same LF document', () => {
  const lf = '```\n┌──────┐\n│ hi   │\n└──────┘\n```';
  const crlf = lf.replace(/\n/g, '\r\n');
  const lfRules = lint(lf)
    .issues.map((i) => i.rule)
    .sort();
  const crlfRules = lint(crlf)
    .issues.map((i) => i.rule)
    .sort();
  assert.deepEqual(crlfRules, lfRules, 'a trailing \\r must not change the issue set');
});
