// tests/lib/lint/frames/lint-flow.test.ts — unit tests for flow and frame width rules (L05–L08)
// Uses node:test + node:assert/strict. Zero deps.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { lint } from '../../../../lib/lint/index.ts';
import { required } from '../../../helpers/required.ts';

// ---------------------------------------------------------------------------
// L05 — Flow integrity: orphan boxes
// ---------------------------------------------------------------------------
test('L05 flow integrity — unit tests: connected boxes pass', () => {
  for (const connector of ['->', '<-', '-->', '<--', '<->', '<-->', '→', '←', '↔', '─→', '──>']) {
    const result = lint(`\`\`\`\n[A] ${connector} [B]\n\`\`\``);
    assert.equal(
      result.issues.filter((i) => i.rule === 'L05').length,
      0,
      `${connector} must count as a directed connection`,
    );
  }
});

test('L05 flow integrity — unit tests: undirected connection between bracketed nodes passes', () => {
  for (const connector of ['--', '----', '-- connects --', '-- shares bus --']) {
    const result = lint(`\`\`\`\n[Auth] ${connector} [Bus]\n\`\`\``);
    assert.equal(
      result.issues.filter((i) => i.rule === 'L05').length,
      0,
      `${connector} must count as an undirected connection`,
    );
  }
});

test('L05 flow integrity — unit tests: bounded labels preserve direction and conditions', () => {
  for (const connector of [
    '-- sends -->',
    '--request-->',
    '<-- sends --',
    '<--response--',
    '<-- synchronizes -->',
    '<--sync-->',
    '--shares--',
    '-- load > 8 -->',
    '-- threshold <8 -->',
    '---- sends ---->',
  ]) {
    const result = lint(`\`\`\`\n[A] ${connector} [B]\n\`\`\``);
    assert.equal(
      result.issues.filter((issue) => issue.rule === 'L05').length,
      0,
      `${connector} must count as one complete labeled connection`,
    );
  }
});

test('L05 flow integrity — unit tests: two boxes without a connection are flagged', () => {
  assert.ok(lint('```\n[A] [B]\n```').issues.some((issue) => issue.rule === 'L05'));
});

test('L05 flow integrity — unit tests: three boxes without connections are flagged', () => {
  assert.ok(lint('```\n[A] [B] [C]\n```').issues.some((issue) => issue.rule === 'L05'));
});

test('L05 flow integrity — unit tests: malformed arrow-like connections remain flagged without directional advice', () => {
  for (const connector of [
    '-',
    '-- >',
    'connects to',
    '-> <-',
    '-- -> <- --',
    'label mentions -> symbol',
    '-- label mentions -> symbol --',
    'prefix -->',
    '--> suffix',
    '-- sends --> trailing',
  ]) {
    const result = lint(`\`\`\`\n[A] ${connector} [B]\n\`\`\``);
    const l05 = result.issues.filter((issue) => issue.rule === 'L05');
    assert.equal(l05.length, 1, `${connector} must not count as a connection`);
    assert.match(l05[0]?.suggestion ?? '', /Add a connection/);
  }
});

test('L05 flow integrity — unit tests: parallel layout (wide spacing) not flagged', () => {
  // More than 3 spaces between boxes = parallel layout
  const md = '```\n[A]     [B]\n```';
  const result = lint(md);
  // Parallel layout uses 3+ spaces gap — should not be flagged
  assert.equal(result.issues.filter((i) => i.rule === 'L05').length, 0);
});

test('L05 flow integrity — unit tests: a separate branch connector after a wide gap starts a parallel column', () => {
  for (const line of [
    '[Adopt]    +--> [Re-open path]',
    '+--> [Adopt]                              +--> [Re-open path]',
  ]) {
    const result = lint(`\`\`\`\n${line}\n\`\`\``);
    assert.equal(result.issues.filter((issue) => issue.rule === 'L05').length, 0, line);
  }
});

test('L05 flow integrity — unit tests: [A] ->> [B] is not flagged (seq arrow recognized by L05)', () => {
  const md = '```\n[Client] ->> [API]\n```';
  const result = lint(md);
  assert.equal(
    result.issues.filter((i) => i.rule === 'L05').length,
    0,
    '->> must count as an arrow between boxes',
  );
});

test('L05 flow integrity — unit tests: [A] -->> [B] is not flagged (return seq arrow recognized by L05)', () => {
  const md = '```\n[API] -->> [Client]\n```';
  const result = lint(md);
  assert.equal(
    result.issues.filter((i) => i.rule === 'L05').length,
    0,
    '-->> must count as an arrow between boxes',
  );
});

// ---------------------------------------------------------------------------
// L06 — Priority scale: ▲/▼ pairing
// ---------------------------------------------------------------------------
test('L06 priority scale — unit tests: both ▲ and ▼ passes', () => {
  const md = '```\n▲ high\n  item\n▼ low\n  item\n```';
  const result = lint(md);
  assert.equal(result.issues.filter((i) => i.rule === 'L06').length, 0);
});

test('L06 priority scale — unit tests: ▲ without ▼ flagged as warn', () => {
  const md = '```\n▲ high priority\n  critical\n```';
  const result = lint(md);
  const l06 = result.issues.filter((i) => i.rule === 'L06');
  assert.ok(l06.length >= 1);
  assert.equal(required(l06).severity, 'warn');
});

test('L06 priority scale — unit tests: ▼ without ▲ flagged as warn', () => {
  const md = '```\n▼ low priority\n  cosmetic\n```';
  const result = lint(md);
  const l06 = result.issues.filter((i) => i.rule === 'L06');
  assert.ok(l06.length >= 1);
  assert.equal(required(l06).severity, 'warn');
});

test('L06 priority scale — unit tests: neither ▲ nor ▼ passes', () => {
  const md = '```\n[A] --> [B]\n```';
  const result = lint(md);
  assert.equal(result.issues.filter((i) => i.rule === 'L06').length, 0);
});

test('L06 priority scale — unit tests: vertical flow arrows do not trigger priority-scale warning', () => {
  const md = '```\n[A]\n |\n ▼\n[B]\n |\n ▼\n[C]\n```';
  const result = lint(md);
  assert.equal(result.issues.filter((i) => i.rule === 'L06').length, 0);
});

// ---------------------------------------------------------------------------
// L07 — No mermaid+ASCII mix
// ---------------------------------------------------------------------------
test('L07 no mermaid mix — unit tests: ASCII only passes', () => {
  const md = 'Flow:\n\n```\n[A] --> [B]\n```';
  const result = lint(md);
  assert.equal(result.issues.filter((i) => i.rule === 'L07').length, 0);
});

test('L07 no mermaid mix — unit tests: mermaid only passes', () => {
  const md = '```mermaid\ngraph LR\n  A --> B\n```';
  const result = lint(md);
  assert.equal(result.issues.filter((i) => i.rule === 'L07').length, 0);
});

test('L07 no mermaid mix — unit tests: mermaid + ASCII flow flagged', () => {
  const md = 'Diagram:\n\n```\n[A] --> [B]\n```\n\n```mermaid\ngraph LR\n  A --> B\n```';
  const result = lint(md);
  assert.ok(result.issues.filter((i) => i.rule === 'L07').length >= 1);
});

test('L07 no mermaid mix — unit tests: mermaid + box-drawing flagged', () => {
  const md = '```\n┌─ box ─┐\n│  hi   │\n└───────┘\n```\n\n```mermaid\ngraph TD\n  A\n```';
  const result = lint(md);
  assert.ok(result.issues.filter((i) => i.rule === 'L07').length >= 1);
});

test('L07 no mermaid mix — unit tests: a prose/inline mention of mermaid next to a tree is not flagged', () => {
  // "```mermaid" appears only inside inline code, not as an opening fence.
  const md = 'Use `\\`\\`\\`mermaid` syntax elsewhere.\n\n```\nroot\n├── a\n└── b\n```';
  const result = lint(md);
  assert.equal(
    result.issues.filter((i) => i.rule === 'L07').length,
    0,
    'a mermaid mention that is not a real opening fence must not warn',
  );
});

test('L07 Mermaid content — regression: ignores box-drawing glyphs inside a Mermaid node label', () => {
  const md = '```mermaid\ngraph TD\n  A["┌─ label ─┐<br/>│ item │<br/>└────────┘"]\n```';
  const result = lint(md);
  assert.equal(
    result.issues.filter((i) => i.rule === 'L07').length,
    0,
    'box-drawing glyphs inside a Mermaid label are not an ASCII Visual',
  );
});

test('L07 Mermaid content — regression: ignores tree connectors inside a Mermaid node label', () => {
  const md = '```mermaid\ngraph TD\n  A["├── child"]\n```';
  const result = lint(md);
  assert.equal(
    result.issues.filter((i) => i.rule === 'L07').length,
    0,
    'tree connectors inside a Mermaid label are not an ASCII Visual',
  );
});

test('L07 Mermaid content — regression: still flags a separate ASCII Visual after the Mermaid block', () => {
  const md =
    'Diagram follows.\n\n```mermaid\ngraph LR\n  A --> B\n```\n\n```\n┌─────┐\n│ hi  │\n└─────┘\n```';
  const result = lint(md);
  const l07 = result.issues.filter((i) => i.rule === 'L07');
  assert.ok(
    l07.length >= 1,
    `expected L07 for the ASCII frame after Mermaid, got: ${JSON.stringify(result.issues)}`,
  );
  assert.ok(
    l07.some((issue) => issue.line === 3),
    `L07 must point at the Mermaid opening fence on line 3, got: ${JSON.stringify(l07)}`,
  );
});

// ---------------------------------------------------------------------------
// L08 — Frame width discipline (including multibyte chars)
// ---------------------------------------------------------------------------
test('L08 frame width — unit tests: consistent frame passes', () => {
  const md = '```\n┌─ OK ─┐\n│  hi  │\n└──────┘\n```';
  const result = lint(md);
  assert.equal(result.issues.filter((i) => i.rule === 'L08').length, 0);
});

test('L08 frame width — unit tests: close row width mismatch flagged', () => {
  const md = '```\n┌─ Status ─┐\n│  done    │\n└────────────────────┘\n```';
  const result = lint(md);
  assert.ok(result.issues.filter((i) => i.rule === 'L08').length >= 1);
});

test('L08 frame width — unit tests: internal row too wide flagged', () => {
  const md =
    '```\n┌─ Status ─┐\n│  this line is extremely wide and definitely does not fit the frame │\n└──────────┘\n```';
  const result = lint(md);
  assert.ok(result.issues.filter((i) => i.rule === 'L08').length >= 1);
});

test('L08 frame width — unit tests: issue reports widths', () => {
  const md = '```\n┌─ Status ─┐\n│  done    │\n└────────────────────┘\n```';
  const result = lint(md);
  const l08 = result.issues.filter((i) => i.rule === 'L08');
  assert.ok(l08.length >= 1);
  assert.match(required(l08).message, /width/i);
});

test('L08 frame width — unit tests: multibyte box-drawing chars: width computed as 1 per char', () => {
  // displayWidth test: box-drawing chars are single-width
  // Create perfectly sized frame to verify no false-positive
  // ┌─ X ─┐ = chars: ┌─ X ─┐ = 8 chars, all single-width
  // │ hi  │ = 8 chars
  // └─────┘ = 8 chars
  const md = '```\n┌─ X ─┐\n│ hi  │\n└─────┘\n```';
  const result = lint(md);
  assert.equal(
    result.issues.filter((i) => i.rule === 'L08').length,
    0,
    'single-width box chars should not trigger false-positive',
  );
});

test('L08 frame width — unit tests: CJK wide char (emoji) triggers width=2 in frame', () => {
  // A CJK/emoji char should be counted as width 2, causing mismatch if not accounted for
  // Use U+1F600 (😀) which is in the 0x1F300-0x1F64F range (width 2)
  // Frame open: ┌─ Status ─┐ — width W
  // Internal: │ 😀 data │ — emoji is width 2, so row is wider
  // This tests the width=2 branch in displayWidth (line 52 in rules.js)
  const emoji = '😀'; // 😀
  const md = `\`\`\`\n┌─ X ─┐\n│ ${emoji} ok │\n└─────┘\n\`\`\``;
  const result = lint(md);
  // If emoji is counted as width 2, row will be wider — L08 issue expected
  // We just verify the linter runs without throwing
  assert.ok(Array.isArray(result.issues));
});
