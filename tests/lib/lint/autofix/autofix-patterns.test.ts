// tests/lib/lint/autofix/autofix-patterns.test.ts — titled frames, arrows, junctions, separators and idempotency
// Uses node:test + node:assert/strict. Zero deps.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import { autofix, autofixFrame } from '../../../../lib/lint/autofix.ts';
import { cases as allCases } from '../../../helpers/lint-cases.ts';
import {
  AUTOFIX_FIXTURES_DIR as fixturesDir,
  frameNode,
  lineAt,
} from '../../../helpers/test-utils.ts';

if (!allCases.every(isAutofixCase)) throw new TypeError('lint cases must contain autofix cases');
const cases: readonly AutofixCase[] = allCases.filter(isAutofixCase);

interface AutofixCase {
  name: string;
  input: string;
  expected_after_autofix_shape?: {
    no_frame_chars?: boolean;
    row_count?: number;
    mode?: string;
    aligned_dots?: boolean;
    preserves?: string[];
  };
}

function isAutofixCase(value: unknown): value is AutofixCase {
  if (typeof value !== 'object' || value === null) return false;
  const record = Object.fromEntries(Object.entries(value));
  return typeof record.name === 'string' && typeof record.input === 'string';
}

type AutofixShape = NonNullable<AutofixCase['expected_after_autofix_shape']>;

function assertDotLeaderMode(body: readonly string[], out: string, fx: AutofixCase): void {
  for (const ln of body) {
    assert.match(ln, / \.{3,} /, `row "${ln}" must be dot-leader shape in "${fx.name}"`);
  }
  if (fx.expected_after_autofix_shape?.aligned_dots !== true) return;
  const dotCounts = body.map((ln) => (/\.+/.exec(ln) ?? [''])[0].length);
  assert.equal(
    new Set(dotCounts).size,
    1,
    `dot-counts must align in "${fx.name}": got ${dotCounts.join(',')}\n${out}`,
  );
}

function assertShapeMode(body: readonly string[], out: string, fx: AutofixCase): void {
  const mode = fx.expected_after_autofix_shape?.mode;
  if (mode === 'dot_leader') {
    assertDotLeaderMode(body, out, fx);
    return;
  }
  if (mode === 'bullet') {
    for (const ln of body) {
      assert.match(ln, /^\s*-\s+\S/, `row "${ln}" must be bullet in "${fx.name}"`);
    }
    return;
  }
  if (mode === 'no_change') {
    assert.equal(out, fx.input, `no_change mode: output must equal input for "${fx.name}"`);
  }
}

function assertAutofixShape(out: string, fx: AutofixCase, shape: AutofixShape): void {
  const nonFenceLines = out.split('\n').filter((l) => !/^\s*```/.test(l));
  if (shape.no_frame_chars === true) {
    assert.doesNotMatch(
      nonFenceLines.join('\n'),
      /[┌┐└┘│]/,
      `frame chars must be removed in "${fx.name}":\n${out}`,
    );
  }
  const body = nonFenceLines.filter((l) => l.length > 0);
  if (typeof shape.row_count === 'number') {
    assert.equal(
      body.length,
      shape.row_count,
      `expected ${String(shape.row_count)} rows, got ${String(body.length)} in "${fx.name}":\n${out}`,
    );
  }
  assertShapeMode(body, out, fx);
  for (const token of shape.preserves ?? []) {
    assert.ok(
      out.includes(token),
      `expected to preserve "${token}" in output of "${fx.name}":\n${out}`,
    );
  }
}

function assertFixtureIdempotent(fixtureFile: string): void {
  const before = fs.readFileSync(path.join(fixturesDir, fixtureFile), 'utf8').trimEnd();
  const once = autofix(before);
  assert.equal(autofix(once), once, 'second autofix pass should be a no-op');
}

// ---------------------------------------------------------------------------
// Pattern D — titled top frame (`┌─ Title ─┐`)
// ---------------------------------------------------------------------------
test('Pattern D — titled top frame: preserves compact accepted titles during alignment-only repair', () => {
  for (const top of ['┌─Deploy┐', '┌─Deploy─┐', '┌── Deploy ──┐']) {
    const out = autofixFrame(frameNode(top, ['│ api ok │'], '└────────┘'));
    assert.ok(out.includes('Deploy'), `lost compact title from ${top}: ${out}`);
    assert.ok(out.includes('api ok'));
  }
});

test('Pattern D — titled top frame: autofixFrame preserves title and expands width to widest inner line', () => {
  const node = frameNode('┌─ Status ─┐', ['│ ok       │', '│ long content here │'], '└──────────┘');
  const out = autofixFrame(node);
  const lines = out.split('\n');
  // Title preserved in top bar.
  assert.match(lineAt(lines, 0), /^┌─ Status /);
  assert.ok(lineAt(lines, 0).endsWith('┐'), `top must end with ┐: ${lineAt(lines, 0)}`);
  // All lines same width.
  const w = Array.from(lineAt(lines, 0)).length;
  for (const l of lines) assert.equal(Array.from(l).length, w, `misaligned: ${l}`);
  // Wider inner content forces expansion.
  assert.ok(w > '┌─ Status ─┐'.length, 'frame must expand to fit content');
});

test('Pattern D — titled top frame: autofixFrame plain frame (no title) still works correctly', () => {
  const node = frameNode('┌──────────┐', ['│ short  │', '│ wider content │'], '└──────────┘');
  const out = autofixFrame(node);
  const lines = out.split('\n');
  assert.match(lineAt(lines, 0), /^┌─+┐$/);
  const w = Array.from(lineAt(lines, 0)).length;
  for (const l of lines) assert.equal(Array.from(l).length, w);
});

test('Pattern D — titled top frame: autofixFrame titled frame is idempotent', () => {
  // After fix, apply again — must produce the same output.
  const node = frameNode('┌─ Status ─┐', ['│ ok       │', '│ long content here │'], '└──────────┘');
  const once = autofixFrame(node);
  const onceLines = once.split('\n');
  const node2 = frameNode(
    lineAt(onceLines, 0),
    onceLines.slice(1, -1),
    lineAt(onceLines, onceLines.length - 1),
  );
  const twice = autofixFrame(node2);
  assert.equal(twice, once, 'titled frame fix must be idempotent');
});

test('Pattern D — titled top frame: autofix(text) repairs titled top via fixture file', () => {
  const before = fs.readFileSync(path.join(fixturesDir, 'titled-frame-before.md'), 'utf8').trim();
  const expected = fs.readFileSync(path.join(fixturesDir, 'titled-frame-after.md'), 'utf8').trim();
  const actual = autofix(before).trim();
  assert.equal(
    actual,
    expected,
    `titled frame autofix mismatch\nactual:\n${actual}\nexpected:\n${expected}`,
  );
});

test('Pattern D — titled top frame: autofix(text) titled frame idempotency via fixture', () => {
  const after = fs.readFileSync(path.join(fixturesDir, 'titled-frame-after.md'), 'utf8').trim();
  const twice = autofix(after).trim();
  assert.equal(twice, after, 'already-fixed titled frame must be a no-op');
});

test('Pattern D — titled top frame: autofix(text) top bar regex catches titled tops inside full document', () => {
  const doc = [
    '# heading',
    '',
    '┌─ Gate ─┐',
    '│ tests pass │',
    '│ lint clean  │',
    '└─────────┘',
    '',
    'prose after',
  ].join('\n');
  const out = autofix(doc);
  // Title preserved.
  assert.match(out, /┌─ Gate /);
  // Prose untouched.
  assert.match(out, /^# heading$/m);
  assert.match(out, /^prose after$/m);
  // All frame lines same width.
  const frameLines = out.split('\n').filter((l) => /[┌│└]/.test(l));
  const w = Array.from(lineAt(frameLines, 0)).length;
  for (const l of frameLines) assert.equal(Array.from(l).length, w, `misaligned frame line: ${l}`);
});

// ---------------------------------------------------------------------------
// Pattern A — arrow column alignment (`→` / `-->` / `──>`)
// ---------------------------------------------------------------------------
test('Pattern A — arrow column alignment: aligns arrows in a 3-line group', () => {
  const before = ['service A → db', 'service BB → cache', 'service CCC → queue'].join('\n');
  const after = ['service A   → db', 'service BB  → cache', 'service CCC → queue'].join('\n');
  assert.equal(autofix(before), after);
});

test('Pattern A — arrow column alignment: does not touch a single-line arrow (no group)', () => {
  const s = 'service A → db';
  assert.equal(autofix(s), s);
});

test('Pattern A — arrow column alignment: does not touch arrows more than ±3 cols apart', () => {
  const s = ['a → x', 'very long label here → y'].join('\n');
  assert.equal(autofix(s), s);
});

test('Pattern A — arrow column alignment: does not touch arrows inside frame inner lines', () => {
  const s = [
    '┌─────────────────────────┐',
    '│ service A → db          │',
    '│ service BB → cache      │',
    '│ service CCC → queue     │',
    '└─────────────────────────┘',
  ].join('\n');
  // autofix runs frame alignment pass first, arrow pass skips frame lines
  const result = autofix(s);
  assert.ok(!result.includes('service A  '), 'should not double-pad inside frame');
});

test('Pattern A — arrow column alignment: uses before/after fixtures', () => {
  const before = fs.readFileSync(path.join(fixturesDir, 'arrow-basic-before.md'), 'utf8').trimEnd();
  const after = fs.readFileSync(path.join(fixturesDir, 'arrow-basic-after.md'), 'utf8').trimEnd();
  assert.equal(autofix(before), after);
});

test('Pattern A — arrow column alignment: is idempotent — double pass equals single pass', () => {
  const before = fs.readFileSync(path.join(fixturesDir, 'arrow-basic-before.md'), 'utf8').trimEnd();
  const once = autofix(before);
  const twice = autofix(once);
  assert.equal(twice, once, 'second autofix pass should be a no-op');
});

test('Pattern A — arrow column alignment: pads before a long shaft and never inside the arrow', () => {
  const before = ['Build ──→ Test', 'Lint ──→ Deploy now', 'Ship ──→ Done'].join('\n');
  const after = ['Build ──→ Test', 'Lint  ──→ Deploy now', 'Ship  ──→ Done'].join('\n');
  assert.equal(autofix(before), after);
  const ascii = ['A ───> B', 'CC ───> D', 'DDD ---> E'].join('\n');
  assert.equal(autofix(ascii), ['A   ───> B', 'CC  ───> D', 'DDD ---> E'].join('\n'));
});

test('Pattern A — arrow column alignment: lines up the heads of arrows whose shafts differ in length', () => {
  const before = ['Build ─→ Test', 'Lint ──→ Deploy now', 'Ship ───→ Done'].join('\n');
  const after = ['Build  ─→ Test', 'Lint  ──→ Deploy now', 'Ship ───→ Done'].join('\n');
  assert.equal(autofix(before), after);
});

const frameConversionOptions = { processFenced: true, convertL11: true, convertL15: true };

test('autofix(text) — frame conversion keeps arrows whole: keeps the shaft of `──→` with its head in dot-leader rows', () => {
  const before = [
    '```',
    '┌──────────────────┐',
    '│ API ──→ Queue    │',
    '│ Queue ──→ Worker │',
    '└──────────────────┘',
    '```',
  ].join('\n');
  assert.equal(
    autofix(before, frameConversionOptions),
    ['```', 'API   .... ──→ Queue', 'Queue .... ──→ Worker', '```'].join('\n'),
  );
});

test('autofix(text) — frame conversion keeps arrows whole: keeps `──→` whole in bullet rows', () => {
  const before = [
    '```',
    '┌────────────────┐',
    '│ Build ──→ Test │',
    '│ Deploy         │',
    '└────────────────┘',
    '```',
  ].join('\n');
  assert.equal(
    autofix(before, frameConversionOptions),
    ['```', '- Build ──→ Test', '- Deploy', '```'].join('\n'),
  );
});

test('autofix(text) — frame conversion keeps arrows whole: keeps a left head with its shaft in dot-leader rows', () => {
  const before = [
    '```',
    '┌───────────────────┐',
    '│ API <──→ Queue    │',
    '│ Queue <──→ Worker │',
    '└───────────────────┘',
    '```',
  ].join('\n');
  assert.equal(
    autofix(before, frameConversionOptions),
    ['```', 'API   .... <──→ Queue', 'Queue .... <──→ Worker', '```'].join('\n'),
  );
});

test('autofix(text) — frame conversion keeps arrows whole: keeps a left head with its shaft in bullet rows that line up', () => {
  for (const arrow of ['←──→', '<──→', '<-->']) {
    const before = [
      '```',
      '┌──────────────────┐',
      '│ a ' + arrow + ' b       │',
      '│ bbbb ' + arrow + ' c    │',
      '│ Deploy           │',
      '└──────────────────┘',
      '```',
    ].join('\n');
    assert.equal(
      autofix(before, frameConversionOptions),
      ['```', '- a    ' + arrow + ' b', '- bbbb ' + arrow + ' c', '- Deploy', '```'].join('\n'),
    );
  }
});

// ---------------------------------------------------------------------------
// Pattern B — junction fan alignment (`──┐` / `──┤` / `──┘`)
// ---------------------------------------------------------------------------
test('Pattern B — junction fan alignment: aligns junction connectors in a 3-line group', () => {
  const before = ['[A] ──┐', '[BB] ──┤─→ [merge]', '[CCC]──┘'].join('\n');
  const after = ['[A]   ──┐', '[BB]  ──┤─→ [merge]', '[CCC] ──┘'].join('\n');
  assert.equal(autofix(before), after);
});

test('Pattern B — junction fan alignment: does not touch a single junction line', () => {
  const s = '[A] ──┐';
  assert.equal(autofix(s), s);
});

test('Pattern B — junction fan alignment: does not touch junctions more than ±3 cols apart', () => {
  const s = ['[A] ──┐', '[very long label here] ──┤'].join('\n');
  assert.equal(autofix(s), s);
});

test('Pattern B — junction fan alignment: uses before/after fixtures', () => {
  const before = fs
    .readFileSync(path.join(fixturesDir, 'junction-fan-before.md'), 'utf8')
    .trimEnd();
  const after = fs.readFileSync(path.join(fixturesDir, 'junction-fan-after.md'), 'utf8').trimEnd();
  assert.equal(autofix(before), after);
});

test('Pattern B — junction fan alignment: is idempotent — double pass equals single pass', () => {
  assertFixtureIdempotent('junction-fan-before.md');
});

// ---------------------------------------------------------------------------
// Pattern C — separator length normalization
// ---------------------------------------------------------------------------
test('Pattern C — separator length normalization: normalizes all document-wide separators to the maximum', () => {
  const before = [
    'header one',
    '──────────',
    'text A',
    '',
    'header two',
    '─────────────────',
    'text B',
  ].join('\n');
  const after = [
    'header one',
    '─────────────────',
    'text A',
    '',
    'header two',
    '─────────────────',
    'text B',
  ].join('\n');
  assert.equal(autofix(before), after);
});

test('Pattern C — separator length normalization: normalizes two separators on adjacent lines', () => {
  const before = ['──────────', '─────────────────'].join('\n');
  const after = ['─────────────────', '─────────────────'].join('\n');
  assert.equal(autofix(before), after);
});

test('Pattern C — separator length normalization: does not touch a single separator line (needs ≥2 to trigger)', () => {
  const s = '──────────';
  assert.equal(autofix(s), s);
});

test('Pattern C — separator length normalization: uses before/after fixtures', () => {
  const before = fs
    .readFileSync(path.join(fixturesDir, 'separator-length-before.md'), 'utf8')
    .trimEnd();
  const after = fs
    .readFileSync(path.join(fixturesDir, 'separator-length-after.md'), 'utf8')
    .trimEnd();
  assert.equal(autofix(before), after);
});

test('Pattern C — separator length normalization: is idempotent — double pass equals single pass', () => {
  assertFixtureIdempotent('separator-length-before.md');
});

// ---------------------------------------------------------------------------
// autofix end-to-end via lint-cases.json fixtures (shape-based)
// ---------------------------------------------------------------------------
const shapeFixtures = cases.filter((c) => c.expected_after_autofix_shape !== undefined);

test('autofix end-to-end via lint-cases.json fixtures (shape-based): has ≥4 fixtures with expected_after_autofix_shape', () => {
  assert.ok(
    shapeFixtures.length >= 4,
    `expected ≥4 shape fixtures, got ${String(shapeFixtures.length)}`,
  );
});

for (const fx of shapeFixtures) {
  test(`autofix end-to-end via lint-cases.json fixtures (shape-based): autofix shape matches: ${fx.name}`, () => {
    // CLI-context autofix: process fenced + convert L11.
    const out = autofix(fx.input, { processFenced: true, convertL11: true });
    const shape = fx.expected_after_autofix_shape;
    assert.ok(shape !== undefined, `missing autofix shape for ${fx.name}`);
    assertAutofixShape(out, fx, shape);
  });

  test(`autofix end-to-end via lint-cases.json fixtures (shape-based): autofix is idempotent: ${fx.name}`, () => {
    const opts = { processFenced: true, convertL11: true };
    const once = autofix(fx.input, opts);
    const twice = autofix(once, opts);
    assert.equal(twice, once, `second pass must be no-op for "${fx.name}"`);
  });
}

// ---------------------------------------------------------------------------
// Idempotency — all 4 patterns combined: autofix(autofix(x)) === autofix(x)
// ---------------------------------------------------------------------------
const idempotencyFixtures = [
  'titled-frame-before.md',
  'arrow-basic-before.md',
  'junction-fan-before.md',
  'separator-length-before.md',
  'should-not-touch.md',
];
for (const fixture of idempotencyFixtures) {
  test(`idempotency — double-pass is a no-op for all patterns: ${fixture}: double-pass equals single-pass`, () => {
    const text = fs.readFileSync(path.join(fixturesDir, fixture), 'utf8').trimEnd();
    const once = autofix(text);
    const twice = autofix(once);
    assert.equal(twice, once, `second autofix pass changed output for ${fixture}`);
  });
}
