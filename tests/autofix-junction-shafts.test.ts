// tests/autofix-junction-shafts.test.ts — autofix keeps junction shafts and
// glued arrows whole, never moves arrow rows apart in the junction step, and a
// second run changes nothing.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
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

  it('does not move the arrow after a junction', () => {
    assertFix(['a ──┤   → x', 'bbb ──┤ → x']);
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
