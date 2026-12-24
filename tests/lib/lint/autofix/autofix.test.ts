// tests/lib/lint/autofix/autofix.test.ts — unit tests for lib/lint/autofix frame repair and fences
// Uses node:test + node:assert/strict. Zero deps.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { autofix, autofixFrame } from '../../../../lib/lint/autofix.ts';
import { iterateFrames } from '../../../../lib/lint/frames.ts';
import {
  frameNode,
  lineAt,
  runFixInTempFile,
  withFrameIndent,
} from '../../../helpers/test-utils.ts';

test('iterates closed and nested unclosed frame openers in source order', () => {
  const lines = ['┌────┐', '│ ok │', '└────┘', 'text', '┌─ Outer ─┐', '┌─ Inner ─┐'];
  assert.deepEqual(
    Array.from(iterateFrames(lines), ({ topLi, closeLi }) => ({ topLi, closeLi })),
    [
      { topLi: 0, closeLi: 2 },
      { topLi: 4, closeLi: -1 },
      { topLi: 5, closeLi: -1 },
    ],
  );
});

// ---------------------------------------------------------------------------
// autofixFrame — direct frame rewriting
// ---------------------------------------------------------------------------
test('autofixFrame — single-frame repair: repairs a frame whose inner line is wider than the border', () => {
  // Top says width=10 dashes. Inner content needs 14 chars.
  const node = frameNode(
    '┌──────────┐',
    ['│ short                │', '│ this line is too wide │'],
    '└──────────┘',
  );
  const out = autofixFrame(node);
  const lines = out.split('\n');
  // Top, two inner, bottom — 4 lines.
  assert.equal(lines.length, 4);
  // Top and bottom widths must match.
  assert.equal(lineAt(lines, 0).length, lineAt(lines, 3).length);
  // Every inner line must end with │ at the same column as ┐ on top.
  const topBarEnd = Array.from(lineAt(lines, 0)).length;
  for (let i = 1; i < lines.length - 1; i++) {
    assert.equal(
      Array.from(lineAt(lines, i)).length,
      topBarEnd,
      `inner line ${String(i)} must match top width`,
    );
    assert.equal(Array.from(lineAt(lines, i)).pop(), '│');
  }
  assert.equal(Array.from(lineAt(lines, 3)).pop(), '┘');
});

test('autofixFrame — single-frame repair: repairs a frame whose right-edge │ is past the top ┐ column', () => {
  // Misaligned: inner │ overshoots the top ┐.
  const node = frameNode('┌─────┐', ['│ a       │', '│ b   │'], '└─────┘');
  const out = autofixFrame(node);
  const lines = out.split('\n');
  const topBarEnd = Array.from(lineAt(lines, 0)).length;
  for (const line of lines) {
    assert.equal(Array.from(line).length, topBarEnd);
  }
});

test('autofixFrame — single-frame repair: is idempotent on an already-clean frame', () => {
  const clean = ['┌────────┐', '│ hello  │', '│ world  │', '└────────┘'];
  const node = frameNode(lineAt(clean, 0), [lineAt(clean, 1), lineAt(clean, 2)], lineAt(clean, 3));
  const out = autofixFrame(node);
  assert.equal(out, clean.join('\n'));
  // Apply twice — no further change.
  const node2 = frameNode(lineAt(clean, 0), [lineAt(clean, 1), lineAt(clean, 2)], lineAt(clean, 3));
  assert.equal(autofixFrame(node2), out);
});

test('autofixFrame — single-frame repair: preserves Unicode content (▲▼ ✓✗ ├──) inside the frame', () => {
  const node = frameNode(
    '┌──────────┐',
    ['│ ▲ high     │', '│ ✓ done     │', '│ ├── child  │'],
    '└──────────┘',
  );
  const out = autofixFrame(node);
  assert.match(out, /▲ high/);
  assert.match(out, /✓ done/);
  assert.match(out, /├── child/);
  // All lines aligned.
  const lines = out.split('\n');
  const w = Array.from(lineAt(lines, 0)).length;
  for (const line of lines) assert.equal(Array.from(line).length, w);
});

test('autofixFrame — single-frame repair: preserves indent on every line of an indented frame', () => {
  const node = withFrameIndent(
    frameNode('    ┌────┐', ['    │ a    │', '    │ bb   │'], '    └────┘'),
    '    ',
  );
  const out = autofixFrame(node);
  for (const line of out.split('\n')) {
    assert.ok(line.startsWith('    '), `line missing indent: ${line}`);
  }
});

// ---------------------------------------------------------------------------
// autofix(text) — text-level walker
// ---------------------------------------------------------------------------
test('autofix(text) — full document rewriting: leaves text without frames unchanged', () => {
  const text = '# Heading\n\nSome prose paragraph.\n\n- list item\n- another\n';
  assert.equal(autofix(text), text);
});

test('autofix(text) — full document rewriting: only touches frame regions — non-frame text is byte-identical', () => {
  const before = [
    '# Title',
    '',
    'prose before',
    '',
    '┌────┐',
    '│ a    │',
    '└────┘',
    '',
    'prose after',
    '',
  ].join('\n');
  const after = autofix(before);
  // Prose blocks survive verbatim.
  assert.match(after, /^# Title$/m);
  assert.match(after, /^prose before$/m);
  assert.match(after, /^prose after$/m);
  // Frame is now well-formed.
  const frameMatch = /┌[─]+┐\n(?:│[^\n]*│\n)+└[─]+┘/.exec(after);
  assert.ok(frameMatch, 'frame must be repaired and matchable');
  // Width consistency on the rewritten frame.
  const flines = frameMatch[0].split('\n');
  const w = Array.from(lineAt(flines, 0)).length;
  for (const l of flines) assert.equal(Array.from(l).length, w);
});

test('autofix(text) — full document rewriting: is idempotent — autofix(autofix(x)) === autofix(x)', () => {
  const text = ['preface', '┌────┐', '│ longer content │', '│ x   │', '└────┘', 'epilogue'].join(
    '\n',
  );
  const once = autofix(text);
  const twice = autofix(once);
  assert.equal(twice, once);
});

test('autofix(text) — full document rewriting: handles multiple sibling frames in one document', () => {
  const text = ['┌───┐', '│ aaaa  │', '└───┘', '', '┌──────┐', '│ b │', '└──────┘'].join('\n');
  const out = autofix(text);
  // Two frames — each must be self-consistent.
  const frames = out.match(/┌[─]+┐\n(?:│[^\n]*│\n)+└[─]+┘/g);
  assert.ok(frames?.length === 2, `expected 2 frames, got ${String(frames?.length ?? 0)}`);
  for (const f of frames) {
    const fl = f.split('\n');
    const w = Array.from(lineAt(fl, 0)).length;
    for (const l of fl) assert.equal(Array.from(l).length, w);
  }
});

test('autofix(text) — full document rewriting: skips empty frames (┌┐ / └┘) — no crash, returns unchanged', () => {
  const text = '┌┐\n└┘\n';
  assert.equal(autofix(text), text);
});

test('autofix(text) — full document rewriting: does not touch frames inside fenced code blocks', () => {
  const text = ['before', '```', '┌──┐', '│ broken inside fence │', '└──┘', '```', 'after'].join(
    '\n',
  );
  // Code-block frames are user-rendered samples — leave them alone.
  assert.equal(autofix(text), text);
});

// ---------------------------------------------------------------------------
// Shared frame definition with the linter
// ---------------------------------------------------------------------------
// autofix detects frames with the SAME iterateFrames helper as the lint
// rules (L11/L12/L13/L15): a frame's inner rows are the fully-bordered │ … │
// lines between the opener and the first matching closer found scanning forward,
// even past a hole (blank line or stray prose). These cases pin the resulting
// behaviour. See openspec/specs/diagram-autofix/spec.md.
// Scenario (a): a frame with a non-bordered inner line (here a blank line) is
// still one frame — the closer is found past the hole and the │ … │ rows are
// aligned. The hole line is collapsed away.
test('autofix(text) — frame definition shared with the linter: aligns a holed frame, collapsing the non-bordered inner line', () => {
  const text = ['┌────┐', '│ alpha │', '', '│ b │', '└────┘'].join('\n');
  const out = autofix(text);
  assert.equal(out, ['┌──────┐', '│ alpha│', '│ b    │', '└──────┘'].join('\n'));
});

// A malformed row has ambiguous structure. Keep its content for manual repair.
test('autofix(text) — frame definition shared with the linter: preserves a frame containing a row missing its right border', () => {
  const text = ['┌────┐', '│ alpha │', '│ runaway with no right border', '│ b │', '└────┘'].join(
    '\n',
  );
  assert.equal(autofix(text), text);
});

// Guard: an opener OUTSIDE a fence must not let frame detection scan across the
// ``` boundary into fenced sample content. The scan is bounded to the current
// non-fence segment, so the opener stays unclosed and the block is untouched —
// preserving the fenced-samples contract.
test('autofix(text) — frame definition shared with the linter: does not scan a frame across a fence boundary', () => {
  const text = ['┌──┐', '│ a │', '```', '│ b │', '└──┘', '```'].join('\n');
  assert.equal(autofix(text), text);
});

// Scenario (c): a well-formed frame's aligned output is byte-identical to the
// pre-consolidation output.
test('autofix(text) — frame definition shared with the linter: leaves well-formed frame output unchanged', () => {
  const text = ['┌───┐', '│ aaaa │', '│ b │', '└───┘'].join('\n');
  assert.equal(autofix(text), ['┌─────┐', '│ aaaa│', '│ b   │', '└─────┘'].join('\n'));
});

// The new holed-frame behaviour must also be idempotent: a second pass sees an
// already well-formed frame and changes nothing.
test('autofix(text) — frame definition shared with the linter: is idempotent on a holed frame', () => {
  const text = ['┌────┐', '│ alpha │', '', '│ b │', '└────┘'].join('\n');
  const once = autofix(text);
  assert.equal(autofix(once), once);
});

test('autofix(text) — frame definition shared with the linter: is idempotent when preserving a runaway row', () => {
  const text = ['┌────┐', '│ alpha │', '│ runaway with no right border', '│ b │', '└────┘'].join(
    '\n',
  );
  const once = autofix(text);
  assert.equal(autofix(once), once);
});

test('autofix(text) — frame definition shared with the linter: preserves unbordered text in all frame conversion modes', () => {
  for (const body of ['Important explanation', '│ alpha │\nImportant explanation\n│ b │']) {
    const text = `┌────┐\n${body}\n└────┘`;
    for (const options of [
      {},
      { convertL11: true },
      { convertL15: true },
      { convertL11: true, convertL15: true },
    ]) {
      assert.equal(autofix(text, options), text);
      const fenced = `\`\`\`\n${text}\n\`\`\``;
      assert.equal(autofix(fenced, { ...options, processFenced: true }), fenced);
    }
  }
});

// ---------------------------------------------------------------------------
// autofixFrameToDotLeader — L11 conversion (Plan 09-04 / LINT-14)
// ---------------------------------------------------------------------------
const cliOptions = { processFenced: true, convertL11: true, convertL15: true } as const;

const body = [
  '┌─ x ─┐',
  '│ y │',
  '└──────┘',
  'echo "C  -->  D"',
  'alpha  →  one',
  'b →     two',
  '├── first',
  '└─ second',
  '────────────',
].join('\n');

for (const tag of ['ts', 'bash', 'mermaid', 'text']) {
  test(`autofix(text) — language-tagged fences are never rewritten: leaves a \`\`\`${tag} fence byte-identical under the CLI options`, () => {
    const input = `Intro.\n\n\`\`\`${tag}\n${body}\n\`\`\`\n`;
    assert.equal(autofix(input, cliOptions), input);
  });
}

test('autofix(text) — language-tagged fences are never rewritten: still repairs the same content in a plain ``` fence', () => {
  const input = `Intro.\n\n\`\`\`\n${body}\n\`\`\`\n`;
  assert.notEqual(autofix(input, cliOptions), input);
});

// The arrow, junction and separator passes run after the frame loop, with their
// own fence tracking. Each trigger below is rewritten in a plain fence under
// the CLI options (arrows: spread 1 <= 3 and two lines; junctions: same;
// separators: two lines of different length).
const passTriggers = [
  {
    name: 'arrow',
    body: 'a --> b\nbb  --> c',
    fixed: 'a  --> b\nbb --> c',
  },
  {
    name: 'junction',
    body: 'foo ──┐\nbarbaz ──┘',
    fixed: 'foo    ──┐\nbarbaz ──┘',
  },
  {
    name: 'separator',
    body: '───\n──────',
    fixed: '──────\n──────',
  },
] as const;

for (const { name, body: trigger, fixed } of passTriggers) {
  test(`autofix(text) — language-tagged fences are never rewritten: the ${name} pass rewrites a plain fence but not \`\`\`text or \`\`\`bash`, () => {
    assert.equal(autofix(`\`\`\`\n${trigger}\n\`\`\``, cliOptions), `\`\`\`\n${fixed}\n\`\`\``);
    for (const tag of ['text', 'bash']) {
      const tagged = `\`\`\`${tag}\n${trigger}\n\`\`\``;
      assert.equal(autofix(tagged, cliOptions), tagged);
    }
  });
}

// A fence line closes a block only when it is backticks alone, at least as long
// as the opening run (CommonMark). Everything else is block content.
const brokenFrame = '┌─ x ─┐\n│ y │\n└──────┘';

test('autofix(text) — language-tagged fences are never rewritten: treats ```ts inside a ```markdown block as content', () => {
  const input = `\`\`\`markdown\n\`\`\`ts\n${brokenFrame}\n\`\`\`\n`;
  assert.equal(autofix(input, cliOptions), input);
});

test('autofix(text) — language-tagged fences are never rewritten: treats ```js inside a plain block as content and still repairs the block', () => {
  const trigger = 'a --> b\nbb  --> c';
  const input = `\`\`\`\n\`\`\`js\n${brokenFrame}\n\`\`\`\n\n\`\`\`bash\n${trigger}\n\`\`\`\n`;
  const expected = `\`\`\`\n\`\`\`js\nx\n- y\n\`\`\`\n\n\`\`\`bash\n${trigger}\n\`\`\`\n`;
  assert.equal(autofix(input, cliOptions), expected);
});

test('autofix(text) — language-tagged fences are never rewritten: keeps a four-backtick fence open past an inner ``` fence', () => {
  const trigger = 'a --> b\nbb  --> c';
  const input = [
    '````markdown',
    '```text',
    brokenFrame,
    trigger,
    '```',
    '````',
    '',
    '```',
    brokenFrame,
    '```',
    '',
  ].join('\n');
  const expected = [
    '````markdown',
    '```text',
    brokenFrame,
    trigger,
    '```',
    '````',
    '',
    '```',
    'x\n- y',
    '```',
    '',
  ].join('\n');
  assert.equal(autofix(input, cliOptions), expected);
});

test('autofix(text) — language-tagged fences are never rewritten: repairs frames on both sides of a ```js line inside a plain block', () => {
  const input = ['```', brokenFrame, '```js', brokenFrame, '```', ''].join('\n');
  const expected = ['```', 'x\n- y', '```js', 'x\n- y', '```', ''].join('\n');
  assert.equal(autofix(input, cliOptions), expected);
});

test('autofix(text) — language-tagged fences are never rewritten: does not open a block on two backticks', () => {
  const input = ['``', brokenFrame, '``', ''].join('\n');
  assert.notEqual(autofix(input), input);
});

test('autofix(text) — language-tagged fences are never rewritten: does not close a four-backtick fence with a shorter backtick line', () => {
  const input = ['````markdown', '```', brokenFrame, '````', ''].join('\n');
  assert.equal(autofix(input, cliOptions), input);
});

test('autofix(text) — language-tagged fences are never rewritten: closes a three-backtick fence with a longer backtick line', () => {
  const input = ['```', 'plain', '````', '', '```ts', brokenFrame, '```', ''].join('\n');
  assert.equal(autofix(input, cliOptions), input);
});

test('autofix(text) — language-tagged fences are never rewritten: repairs a bare four-backtick fence like a plain one', () => {
  const input = ['````', brokenFrame, '````', ''].join('\n');
  assert.equal(autofix(input, cliOptions), ['````', 'x\n- y', '````', ''].join('\n'));
});

test('autofix(text) — language-tagged fences are never rewritten: treats tags the parser does not recognise, such as ```c++, as tagged', () => {
  const input = `\`\`\`c++\n${brokenFrame}\n\`\`\`\n`;
  assert.equal(autofix(input, cliOptions), input);
});

test('autofix(text) — language-tagged fences are never rewritten: does not open a block on inline code such as ```npm ci``` in prose', () => {
  const input = [
    '```npm ci``` installs the exact lockfile.',
    '',
    '```',
    'plain',
    '```',
    '',
    '```ts',
    brokenFrame,
    '```',
    '',
  ].join('\n');
  assert.equal(autofix(input, cliOptions), input);
});

test('autofix(text) — language-tagged fences are never rewritten: feynman-lint --fix leaves code fences on disk unchanged', (t) => {
  const input = `# Sample\n\n\`\`\`ts\nconst t = \`\n${body}\n\`;\n\`\`\`\n\n\`\`\`bash\na --> b\nbb  --> c\n\`\`\`\n`;
  assert.equal(runFixInTempFile(t, 'feynman-tagged-', input), input);
});
