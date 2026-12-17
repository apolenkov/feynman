// tests/autofix-junction-shafts.test.ts — autofix keeps junction shafts and
// glued arrows whole, never moves arrow rows apart in the junction step, and a
// second run changes nothing.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { autofix } from '../lib/lint/autofix.ts';

function assertFix(before: readonly string[], after: readonly string[] = before): void {
  const fixed = autofix(before.join('\n'));
  assert.equal(fixed, after.join('\n'));
  assert.equal(autofix(fixed), fixed);
}

describe('junction alignment', () => {
  it('keeps a long shaft before ┐ whole', () => {
    assertFix(['A  ────┐', 'BB ────┘']);
  });

  it('lines up long shafts without splitting them', () => {
    assertFix(['A ────┐', 'BBB ────┘'], ['A   ────┐', 'BBB ────┘']);
    assertFix(['A ─────┤', 'BBBB ────┘'], ['A   ─────┤', 'BBBB ────┘']);
  });

  it('keeps corners that share a column through different shaft lengths', () => {
    assertFix(['A ─────┐', 'BB ────┘']);
  });

  it('keeps a long shaft that carries on to an arrow', () => {
    assertFix(['A ────┤──→ x', 'BB ────┤──→ yy']);
  });

  it('keeps shafts that start their rows', () => {
    assertFix(['────┐', '────┘']);
  });

  it('keeps a left head written against the shaft', () => {
    assertFix(['a <──┐', 'bbb <──┘'], ['a   <──┐', 'bbb <──┘']);
  });

  it('never separates a shaft from the connector it continues', () => {
    assertFix(['A ──┬──┐', 'BBB ──┬──┘']);
    assertFix(['+──┐', '| +──┘']);
  });

  // Both rows used to stay as written. The expectation changed because they are
  // what the arrow step makes of the fan below, so the two cannot be told apart.
  it('does not move the arrow after a junction', () => {
    assertFix(['a ──┤   → x', 'bbb ──┤ → x'], ['a   ──┤ → x', 'bbb ──┤ → x']);
  });

  it('lines up corners into the space before the arrows', () => {
    assertFix(['a ──┤ → x', 'bbb ──┤ → x'], ['a   ──┤ → x', 'bbb ──┤ → x']);
  });

  it('still lines up the other rows with arrow rows that can stay', () => {
    assertFix(['x   ──┐', 'a ──┤ → y', 'b ──┤ → z'], ['x ──┐', 'a ──┤ → y', 'b ──┤ → z']);
  });

  it('keeps a fan whose arrow has too little space before it', () => {
    assertFix(['a ──┤ → x', 'bbb ──┤      → x']);
  });

  it('keeps a fan with text between the junction and its arrow', () => {
    assertFix(['a ──┤ ok   → x', 'bbb ──┤ ok → x']);
  });

  it('lines up a fan with outputs on two neighbouring rows', () => {
    assertFix(
      ['api ──┐', 'auth  ──┤──→ gateway', 'db     ──┤──→ log', 'queue ──┘'],
      ['api    ──┐', 'auth   ──┤──→ gateway', 'db     ──┤──→ log', 'queue  ──┘'],
    );
  });

  it('lines up an output row next to an unrelated arrow row', () => {
    assertFix(
      ['in → x', '[B] ──┤──→ out', '[CCCC] ──┘'],
      ['in → x', '[B]    ──┤──→ out', '[CCCC] ──┘'],
    );
  });

  it('leaves two fans that share an arrow group', () => {
    assertFix(['api ──┐', 'db ──┤──→ out', 'log   → sink', 'api ──┤──→ done', 'auth ──┘']);
  });

  it('does not pull apart output heads that share a column', () => {
    assertFix(['a ──┤───→ x', 'b ───┤──→ y', 'cccc ──┘']);
  });

  it('does not pad a row that starts with a tree branch', () => {
    assertFix(['├──→ a ──┐', '├──→ bb ──┤']);
  });

  it('lines up the other rows with a row that holds an arrow', () => {
    assertFix(['a ──┐', 'bbb ──┤──→ out'], ['a   ──┐', 'bbb ──┤──→ out']);
  });

  it('still lines up corners behind arrows the arrow step moves', () => {
    assertFix(['a ──→ xxx ──┐', 'bbb ──→ y ──┘'], ['a   ──→ xxx ──┐', 'bbb ──→ y   ──┘']);
  });

  it('still lines up a fan with one output arrow', () => {
    assertFix(
      ['[A] ──┐', '[BB] ──┤─→ [merge]', '[CCC]──┘'],
      ['[A]   ──┐', '[BB]  ──┤─→ [merge]', '[CCC] ──┘'],
    );
  });

  it('leaves corners that already share a column', () => {
    assertFix(['Users    ──┐', 'Admins   ──┤', '           ├──→ API']);
    assertFix(['        ──┐', '        ──┤']);
  });

  it('brings a short corner right instead of pulling the others left', () => {
    assertFix(['Users    ──┐', 'Admins  ──┤'], ['Users    ──┐', 'Admins   ──┤']);
  });

  it('still lines up labels that end like a corner', () => {
    assertFix(['C++──┐', 'Rust──┘'], ['C++  ──┐', 'Rust ──┘']);
    assertFix(['`api`──┐', '`worker`──┘'], ['`api`    ──┐', '`worker` ──┘']);
  });

  it('is stable when a fan output row sits next to a distant arrow', () => {
    assertFix(['client       → x', '[B] ──┤──→ out', '[CCCC] ──┘']);
  });

  it('reads long runs of arrow rows around a fan', () => {
    const rows = Array.from({ length: 40000 }, () => 'a long item name → value');
    const fan = ['cccc ──┘', 'a ──┤──→ x', ...rows];
    assertFix(fan, ['cccc ──┘', 'a    ──┤──→ x', ...rows]);
  });

  it('keeps a triangle head against its shaft', () => {
    assertFix(['api ◄──┐', 'worker ──┘']);
  });
});

describe('arrows written against an ASCII connector', () => {
  it('keeps a hyphen shaft before an arrow glyph', () => {
    assertFix(['A -→ b', 'BB --→ c']);
  });

  it('keeps a plus corner joined to its arrow', () => {
    assertFix(['+--> a', '|  +--> bb']);
  });

  it('keeps a node in the middle of an ASCII shaft', () => {
    for (const node of ['--+', '--|', '──+', '|\\']) {
      assertFix([`a ${node}--> x`, `bbb ${node}--> y`]);
    }
  });

  it('keeps a pipe joined to its arrow', () => {
    assertFix(['|--> a', '  |--> bb']);
  });

  it('keeps a backslash or backtick corner joined to its arrow', () => {
    for (const corner of ['\\', '`']) {
      assertFix([`${corner}--> a`, `|  ${corner}--> bb`]);
    }
  });
});
