// tests/autofix-patterns.test.ts — titled frames, arrows, junctions, separators and idempotency
// Uses node:test + node:assert/strict. Zero deps.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

import type { FrameNodeFull } from '../lib/lint/autofix.ts';
import { autofix, autofixFrame } from '../lib/lint/autofix.ts';
import { cases as allCases } from './helpers/lint-cases.ts';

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
  return typeof record['name'] === 'string' && typeof record['input'] === 'string';
}

function lineAt(lines: readonly string[], index: number): string {
  const line = lines[index];
  if (line === undefined) throw new RangeError(`missing line ${index}`);
  return line;
}

// ---------------------------------------------------------------------------
// Helpers — build frame node objects matching the autofix.ts contract.
// A frame node = { kind: 'frame', top, inner, bottom, indent, start, end }
// `top` and `bottom` are the raw border lines (with corners), `inner` is an
// array of raw inner lines (with leading and trailing │ as authored).
// `indent` is the leading-space string of the top line.
// ---------------------------------------------------------------------------
function frameNode(top: string, inner: string[], bottom: string, indent?: string): FrameNodeFull {
  return {
    kind: 'frame',
    top,
    inner,
    bottom,
    indent: indent ?? '',
  };
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
// Shared fixture directory for Pattern D/A/B/C tests
// ---------------------------------------------------------------------------
const fixturesDir = path.resolve(import.meta.dirname, 'fixtures', 'autofix');

// ---------------------------------------------------------------------------
// Pattern D — titled top frame (`┌─ Title ─┐`)
// ---------------------------------------------------------------------------
describe('Pattern D — titled top frame', () => {
  it('preserves compact accepted titles during alignment-only repair', () => {
    for (const top of ['┌─Deploy┐', '┌─Deploy─┐', '┌── Deploy ──┐']) {
      const out = autofixFrame(frameNode(top, ['│ api ok │'], '└────────┘'));
      assert.ok(out.includes('Deploy'), `lost compact title from ${top}: ${out}`);
      assert.ok(out.includes('api ok'));
    }
  });
  it('autofixFrame: preserves title and expands width to widest inner line', () => {
    const node = frameNode(
      '┌─ Status ─┐',
      ['│ ok       │', '│ long content here │'],
      '└──────────┘',
    );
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

  it('autofixFrame: plain frame (no title) still works correctly', () => {
    const node = frameNode('┌──────────┐', ['│ short  │', '│ wider content │'], '└──────────┘');
    const out = autofixFrame(node);
    const lines = out.split('\n');
    assert.match(lineAt(lines, 0), /^┌─+┐$/);
    const w = Array.from(lineAt(lines, 0)).length;
    for (const l of lines) assert.equal(Array.from(l).length, w);
  });

  it('autofixFrame: titled frame is idempotent', () => {
    // After fix, apply again — must produce the same output.
    const node = frameNode(
      '┌─ Status ─┐',
      ['│ ok       │', '│ long content here │'],
      '└──────────┘',
    );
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

  it('autofix(text): repairs titled top via fixture file', () => {
    const before = fs.readFileSync(path.join(fixturesDir, 'titled-frame-before.md'), 'utf8').trim();
    const expected = fs
      .readFileSync(path.join(fixturesDir, 'titled-frame-after.md'), 'utf8')
      .trim();
    const actual = autofix(before).trim();
    assert.equal(
      actual,
      expected,
      `titled frame autofix mismatch\nactual:\n${actual}\nexpected:\n${expected}`,
    );
  });

  it('autofix(text): titled frame idempotency via fixture', () => {
    const after = fs.readFileSync(path.join(fixturesDir, 'titled-frame-after.md'), 'utf8').trim();
    const twice = autofix(after).trim();
    assert.equal(twice, after, 'already-fixed titled frame must be a no-op');
  });

  it('autofix(text): top bar regex catches titled tops inside full document', () => {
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
    for (const l of frameLines)
      assert.equal(Array.from(l).length, w, `misaligned frame line: ${l}`);
  });
});

// ---------------------------------------------------------------------------
// Pattern A — arrow column alignment (`→` / `-->` / `──>`)
// ---------------------------------------------------------------------------
describe('Pattern A — arrow column alignment', () => {
  it('aligns arrows in a 3-line group', () => {
    const before = ['service A → db', 'service BB → cache', 'service CCC → queue'].join('\n');
    const after = ['service A   → db', 'service BB  → cache', 'service CCC → queue'].join('\n');
    assert.equal(autofix(before), after);
  });

  it('does not touch a single-line arrow (no group)', () => {
    const s = 'service A → db';
    assert.equal(autofix(s), s);
  });

  it('does not touch arrows more than ±3 cols apart', () => {
    const s = ['a → x', 'very long label here → y'].join('\n');
    assert.equal(autofix(s), s);
  });

  it('does not touch arrows inside frame inner lines', () => {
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

  it('uses before/after fixtures', () => {
    const before = fs
      .readFileSync(path.join(fixturesDir, 'arrow-basic-before.md'), 'utf8')
      .trimEnd();
    const after = fs.readFileSync(path.join(fixturesDir, 'arrow-basic-after.md'), 'utf8').trimEnd();
    assert.equal(autofix(before), after);
  });

  it('is idempotent — double pass equals single pass', () => {
    const before = fs
      .readFileSync(path.join(fixturesDir, 'arrow-basic-before.md'), 'utf8')
      .trimEnd();
    const once = autofix(before);
    const twice = autofix(once);
    assert.equal(twice, once, 'second autofix pass should be a no-op');
  });

  it('pads before a long shaft and never inside the arrow', () => {
    const before = ['Build ──→ Test', 'Lint ──→ Deploy now', 'Ship ──→ Done'].join('\n');
    const after = ['Build ──→ Test', 'Lint  ──→ Deploy now', 'Ship  ──→ Done'].join('\n');
    assert.equal(autofix(before), after);
    const ascii = ['A ───> B', 'CC ───> D', 'DDD ---> E'].join('\n');
    assert.equal(autofix(ascii), ['A   ───> B', 'CC  ───> D', 'DDD ---> E'].join('\n'));
  });

  it('lines up the heads of arrows whose shafts differ in length', () => {
    const before = ['Build ─→ Test', 'Lint ──→ Deploy now', 'Ship ───→ Done'].join('\n');
    const after = ['Build  ─→ Test', 'Lint  ──→ Deploy now', 'Ship ───→ Done'].join('\n');
    assert.equal(autofix(before), after);
  });
});

describe('autofix(text) — frame conversion keeps arrows whole', () => {
  const options = { processFenced: true, convertL11: true, convertL15: true };

  it('keeps the shaft of `──→` with its head in dot-leader rows', () => {
    const before = [
      '```',
      '┌──────────────────┐',
      '│ API ──→ Queue    │',
      '│ Queue ──→ Worker │',
      '└──────────────────┘',
      '```',
    ].join('\n');
    assert.equal(
      autofix(before, options),
      ['```', 'API   .... ──→ Queue', 'Queue .... ──→ Worker', '```'].join('\n'),
    );
  });

  it('keeps `──→` whole in bullet rows', () => {
    const before = [
      '```',
      '┌────────────────┐',
      '│ Build ──→ Test │',
      '│ Deploy         │',
      '└────────────────┘',
      '```',
    ].join('\n');
    assert.equal(
      autofix(before, options),
      ['```', '- Build ──→ Test', '- Deploy', '```'].join('\n'),
    );
  });

  it('keeps a left head with its shaft in dot-leader rows', () => {
    const before = [
      '```',
      '┌───────────────────┐',
      '│ API <──→ Queue    │',
      '│ Queue <──→ Worker │',
      '└───────────────────┘',
      '```',
    ].join('\n');
    assert.equal(
      autofix(before, options),
      ['```', 'API   .... <──→ Queue', 'Queue .... <──→ Worker', '```'].join('\n'),
    );
  });

  it('keeps a left head with its shaft in bullet rows that line up', () => {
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
        autofix(before, options),
        ['```', '- a    ' + arrow + ' b', '- bbbb ' + arrow + ' c', '- Deploy', '```'].join('\n'),
      );
    }
  });
});

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
// Pattern B — junction fan alignment (`──┐` / `──┤` / `──┘`)
// ---------------------------------------------------------------------------
describe('Pattern B — junction fan alignment', () => {
  it('aligns junction connectors in a 3-line group', () => {
    const before = ['[A] ──┐', '[BB] ──┤─→ [merge]', '[CCC]──┘'].join('\n');
    const after = ['[A]   ──┐', '[BB]  ──┤─→ [merge]', '[CCC] ──┘'].join('\n');
    assert.equal(autofix(before), after);
  });

  it('does not touch a single junction line', () => {
    const s = '[A] ──┐';
    assert.equal(autofix(s), s);
  });

  it('does not touch junctions more than ±3 cols apart', () => {
    const s = ['[A] ──┐', '[very long label here] ──┤'].join('\n');
    assert.equal(autofix(s), s);
  });

  it('uses before/after fixtures', () => {
    const before = fs
      .readFileSync(path.join(fixturesDir, 'junction-fan-before.md'), 'utf8')
      .trimEnd();
    const after = fs
      .readFileSync(path.join(fixturesDir, 'junction-fan-after.md'), 'utf8')
      .trimEnd();
    assert.equal(autofix(before), after);
  });

  it('is idempotent — double pass equals single pass', () => {
    const before = fs
      .readFileSync(path.join(fixturesDir, 'junction-fan-before.md'), 'utf8')
      .trimEnd();
    const once = autofix(before);
    const twice = autofix(once);
    assert.equal(twice, once, 'second autofix pass should be a no-op');
  });
});

// ---------------------------------------------------------------------------
// Pattern C — separator length normalization
// ---------------------------------------------------------------------------
describe('Pattern C — separator length normalization', () => {
  it('normalizes all document-wide separators to the maximum', () => {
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

  it('normalizes two separators on adjacent lines', () => {
    const before = ['──────────', '─────────────────'].join('\n');
    const after = ['─────────────────', '─────────────────'].join('\n');
    assert.equal(autofix(before), after);
  });

  it('does not touch a single separator line (needs ≥2 to trigger)', () => {
    const s = '──────────';
    assert.equal(autofix(s), s);
  });

  it('uses before/after fixtures', () => {
    const before = fs
      .readFileSync(path.join(fixturesDir, 'separator-length-before.md'), 'utf8')
      .trimEnd();
    const after = fs
      .readFileSync(path.join(fixturesDir, 'separator-length-after.md'), 'utf8')
      .trimEnd();
    assert.equal(autofix(before), after);
  });

  it('is idempotent — double pass equals single pass', () => {
    const before = fs
      .readFileSync(path.join(fixturesDir, 'separator-length-before.md'), 'utf8')
      .trimEnd();
    const once = autofix(before);
    const twice = autofix(once);
    assert.equal(twice, once, 'second autofix pass should be a no-op');
  });
});

// ---------------------------------------------------------------------------
// autofix end-to-end via lint-cases.json fixtures (shape-based)
// ---------------------------------------------------------------------------
describe('autofix end-to-end via lint-cases.json fixtures (shape-based)', () => {
  const fixtures = cases.filter((c) => c.expected_after_autofix_shape !== undefined);

  it('has ≥4 fixtures with expected_after_autofix_shape', () => {
    assert.ok(fixtures.length >= 4, `expected ≥4 shape fixtures, got ${fixtures.length}`);
  });

  for (const fx of fixtures) {
    it(`autofix shape matches: ${fx.name}`, () => {
      // CLI-context autofix: process fenced + convert L11.
      const out = autofix(fx.input, { processFenced: true, convertL11: true });
      const shape = fx.expected_after_autofix_shape;
      if (shape === undefined) throw new TypeError(`missing autofix shape for ${fx.name}`);

      if (shape.no_frame_chars === true) {
        // The fence ``` lines may remain in output — that's fine. Only frame
        // corners + outer pipes must be gone from any non-fence line.
        const nonFence = out
          .split('\n')
          .filter((l: string) => !/^\s*```/.test(l))
          .join('\n');
        assert.doesNotMatch(
          nonFence,
          /[┌┐└┘│]/,
          `frame chars must be removed in "${fx.name}":\n${out}`,
        );
      }

      // Extract the diagram body (strip surrounding ``` lines for row-count).
      const body = out
        .split('\n')
        .filter((l: string) => !/^\s*```/.test(l))
        .filter((l: string) => l.length > 0);

      if (typeof shape.row_count === 'number') {
        assert.equal(
          body.length,
          shape.row_count,
          `expected ${shape.row_count} rows, got ${body.length} in "${fx.name}":\n${out}`,
        );
      }

      if (shape.mode === 'dot_leader') {
        for (const ln of body) {
          assert.match(ln, / \.{3,} /, `row "${ln}" must be dot-leader shape in "${fx.name}"`);
        }
        if (shape.aligned_dots === true) {
          const dotCounts = body.map((ln: string) => (/\.+/.exec(ln) ?? [''])[0].length);
          assert.equal(
            new Set(dotCounts).size,
            1,
            `dot-counts must align in "${fx.name}": got ${dotCounts.join(',')}\n${out}`,
          );
        }
      } else if (shape.mode === 'bullet') {
        for (const ln of body) {
          assert.match(ln, /^\s*-\s+\S/, `row "${ln}" must be bullet in "${fx.name}"`);
        }
      } else if (shape.mode === 'no_change') {
        assert.equal(out, fx.input, `no_change mode: output must equal input for "${fx.name}"`);
      }

      for (const token of shape.preserves ?? []) {
        assert.ok(
          out.includes(token),
          `expected to preserve "${token}" in output of "${fx.name}":\n${out}`,
        );
      }
    });

    it(`autofix is idempotent: ${fx.name}`, () => {
      const opts = { processFenced: true, convertL11: true };
      const once = autofix(fx.input, opts);
      const twice = autofix(once, opts);
      assert.equal(twice, once, `second pass must be no-op for "${fx.name}"`);
    });
  }
});

// ---------------------------------------------------------------------------
// Idempotency — all 4 patterns combined: autofix(autofix(x)) === autofix(x)
// ---------------------------------------------------------------------------
describe('idempotency — double-pass is a no-op for all patterns', () => {
  const fixtures = [
    'titled-frame-before.md',
    'arrow-basic-before.md',
    'junction-fan-before.md',
    'separator-length-before.md',
    'should-not-touch.md',
  ];
  for (const fixture of fixtures) {
    it(`${fixture}: double-pass equals single-pass`, () => {
      const text = fs.readFileSync(path.join(fixturesDir, fixture), 'utf8').trimEnd();
      const once = autofix(text);
      const twice = autofix(once);
      assert.equal(twice, once, `second autofix pass changed output for ${fixture}`);
    });
  }
});
