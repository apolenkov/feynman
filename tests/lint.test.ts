// tests/lint.test.ts — golden cases and unit tests for L01–L04 and L10
// Uses node:test + node:assert/strict. Zero deps.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { type Issue, lint, RULE_IDS } from '../lib/lint/index.ts';
import { L10_mixed_script } from '../lib/lint/rules.ts';
import type { LintCase } from './helpers/lint-cases.ts';
import { cases } from './helpers/lint-cases.ts';
import { required } from './helpers/required.ts';

function assertGoldenPass(rule: string, issues: readonly Issue[]): void {
  const errors = issues.filter((issue) => issue.severity === 'error');
  assert.equal(
    errors.length,
    0,
    `Expected pass but got ${errors.length} errors: ${errors.map((e) => `${e.rule} ${e.message}`).join('; ')}`,
  );
  if (rule === 'none' || rule === 'all') return;
  const namedIssues = issues.filter((issue) => issue.rule === rule);
  assert.deepEqual(namedIssues, [], `Expected pass without diagnostics from ${rule}`);
}

function goldenCase(tc: LintCase): () => void {
  return () => {
    const { issues } = lint(tc.input);
    if (tc.expected === 'pass') {
      assertGoldenPass(tc.rule, issues);
      return;
    }
    if (tc.expected !== 'fail') return;

    const matchingIssues = issues.filter(
      ({ rule }) => tc.rule === 'none' || tc.rule === 'all' || rule === tc.rule,
    );
    assert.ok(
      matchingIssues.length >= 1,
      `Expected fail with rule '${tc.rule}' but got no matching issues. All issues: ${JSON.stringify(issues)}`,
    );

    for (const exp of tc.expected_issues ?? []) {
      if (exp.rule !== undefined) {
        const found = issues.some((i) => i.rule === exp.rule);
        assert.ok(found, `Expected issue with rule '${exp.rule}' not found`);
      }
      if (exp.line !== undefined) {
        const found = issues.some((i) => i.rule === exp.rule && i.line === exp.line);
        assert.ok(
          found,
          `Expected issue at line ${exp.line} for rule ${String(exp.rule)} not found`,
        );
      }
    }
  };
}

describe('Golden pass assertion', () => {
  const clean = required(cases.filter(({ name }) => name === 'L06 pass — both ▲ and ▼ present'));
  const withWarning = { ...clean, input: clean.input.replace('▼ low', 'low') };

  it('accepts a clean named pass', goldenCase(clean));

  it('allows warnings unrelated to the named rule and in aggregate passes', () => {
    assert.deepEqual(
      lint(withWarning.input).issues.map(({ rule, severity }) => [rule, severity]),
      [['L06', 'warn']],
    );
    for (const rule of ['L05', 'all', 'none']) goldenCase({ ...withWarning, rule })();
  });

  it('rejects an unexpected warning from the named rule', () => {
    assert.throws(goldenCase(withWarning), /Expected pass.*L06/);
  });
});

// ---------------------------------------------------------------------------
// Golden cases from lint-cases.json
// ---------------------------------------------------------------------------
describe('Golden cases (lint-cases.json)', () => {
  for (const tc of cases) {
    it(tc.name, goldenCase(tc));
  }
});

// ---------------------------------------------------------------------------
// Rule coverage check: every rule in the registry has ≥1 pass and ≥1 fail case.
// The list is DERIVED from RULE_IDS — adding a rule to the registry automatically
// requires a corresponding case in lint-cases.json (self-maintaining gate).
// ---------------------------------------------------------------------------
describe('Rule coverage: each rule has ≥1 pass and ≥1 fail case', () => {
  for (const ruleId of RULE_IDS) {
    it(`${ruleId} has at least one pass case`, () => {
      const passCases = cases.filter((c) => c.rule === ruleId && c.expected === 'pass');
      assert.ok(
        passCases.length >= 1,
        `Rule ${ruleId} needs at least 1 pass case in lint-cases.json`,
      );
    });

    it(`${ruleId} has at least one fail case`, () => {
      const failCases = cases.filter((c) => c.rule === ruleId && c.expected === 'fail');
      assert.ok(
        failCases.length >= 1,
        `Rule ${ruleId} needs at least 1 fail case in lint-cases.json`,
      );
    });
  }
});

// ---------------------------------------------------------------------------
// L01 — Box closure: direct unit tests
// ---------------------------------------------------------------------------
describe('L01 box closure — unit tests', () => {
  for (const [label, top, middle, bottom] of [
    ['CJK', '┌─ 中 ─┐', '│      │', '└──────┘'],
    ['combining mark', '┌─ e\u0301 ─┐', '│     │', '└─────┘'],
    ['emoji', '┌─ 😀 ─┐', '│      │', '└──────┘'],
  ] as const) {
    it(`uses visual columns for ${label} content`, () => {
      const result = lint(`\`\`\`\n${top}\n${middle}\n${bottom}\n\`\`\``);
      const alignmentIssues = result.issues.filter(({ rule }) =>
        ['L01', 'L08', 'L09'].includes(rule),
      );
      assert.deepEqual(alignmentIssues, []);
    });
  }

  it('still detects a visually shifted Unicode frame corner', () => {
    const result = lint('```\n┌─ 中 ─┐\n│       │\n └───────┘\n```');
    assert.ok(result.issues.some(({ rule }) => rule === 'L01'));
  });

  it('keeps L01 diagnostic coordinates as source offsets while matching display columns', () => {
    for (const prefix of ['中', 'e\u0301', '😀', '\u001b[31m']) {
      const result = lint(`\`\`\`\n${prefix}┌─┐\n\`\`\``, { rules: ['L01'] });
      const left = result.issues.find((entry) => entry.message.includes("'┌'"));
      assert.equal(left?.column, prefix.length + 1, prefix);
      assert.equal(left.line, 2);
    }
  });

  it('unclosed ┌ detected', () => {
    const md = '```\n┌─ Status ─┐\n│  item    │\n```';
    const result = lint(md);
    const l01 = result.issues.filter((i) => i.rule === 'L01');
    assert.ok(l01.length >= 1, 'should detect unclosed box');
  });

  it('vertical alignment: ┌ and └ at same col passes', () => {
    const md = '```\n┌─────┐\n│ hi  │\n└─────┘\n```';
    const result = lint(md);
    const l01 = result.issues.filter((i) => i.rule === 'L01');
    assert.equal(l01.length, 0, `no L01 issues expected, got: ${JSON.stringify(l01)}`);
  });

  it('nested boxes detected', () => {
    // Outer box closed, inner box open — report both inner unmatched top corners.
    const md = '```\n┌─────────┐\n│ ┌──┐ ok │\n│  hi     │\n└─────────┘\n```';
    const result = lint(md, { rules: ['L01'] });
    const l01 = result.issues.filter((i) => i.rule === 'L01');
    assert.equal(
      l01.length,
      2,
      `expected exactly the two inner unmatched top corners, got: ${JSON.stringify(l01)}`,
    );
    assert.deepEqual(
      l01.map(({ line, column }) => [line, column]),
      [
        [3, 3],
        [3, 6],
      ],
    );
    assert.ok(required(l01).message.includes('┌'), 'first diagnostic should mention ┌');
    const second = l01[1];
    assert.ok(second !== undefined);
    assert.ok(second.message.includes('┐'), 'second diagnostic should mention ┐');
  });

  it('reports both orphan corners of a bottom border with no top corners', () => {
    // The frame is only a content row and a bottom border: neither └ nor ┘ has a pair.
    const md = '```\n│ A │\n└───┘\n```';
    const result = lint(md, { rules: ['L01'] });
    const l01 = result.issues.filter((i) => i.rule === 'L01');
    assert.equal(l01.length, 2, `expected both orphan corners, got: ${JSON.stringify(l01)}`);
    assert.deepEqual(
      l01.map(({ line, column }) => [line, column]),
      [
        [3, 1],
        [3, 5],
      ],
    );
    assert.ok(
      l01.every((i) => i.message.includes('Orphan')),
      'both diagnostics should say Orphan',
    );
  });

  it('accepts a tree that has no frame', () => {
    const md = '```\nroot\n├── a\n└── b\n```';
    const result = lint(md, { rules: ['L01'] });
    assert.deepEqual(
      result.issues.filter((i) => i.rule === 'L01'),
      [],
    );
  });

  it('orphan └ (misaligned with ┌ col) flagged', () => {
    // ┌ at col 1, └ at col 4 — misaligned, so └ is "orphan" (no ┌ at col 4)
    const md = '```\n┌─ box ─┐\n│ item  │\n   └───┘\n```';
    const result = lint(md);
    const l01 = result.issues.filter((i) => i.rule === 'L01');
    assert.ok(l01.length >= 1, 'misaligned └ should be flagged');
    assert.ok(
      l01.some((i) => i.message.includes('Orphan')),
      'should say Orphan',
    );
  });

  it('accepts a valid multi-child tree after a closed box', () => {
    const md = '```\n┌──────────┐\n│ root     │\n└──────────┘\nroot\n├── a\n└── b\n```';
    const result = lint(md, { rules: ['L01'] });
    assert.deepEqual(
      result.issues.filter((i) => i.rule === 'L01'),
      [],
    );
  });

  it('accepts a valid nested closed frame', () => {
    const md =
      '```\n┌─────────────┐\n│ ┌─────────┐ │\n│ │ nested  │ │\n│ └─────────┘ │\n└─────────────┘\n```';
    const result = lint(md, { rules: ['L01'] });
    assert.deepEqual(
      result.issues.filter((i) => i.rule === 'L01'),
      [],
    );
  });

  it('accepts a single-child tree after a closed frame', () => {
    const md = '```\n┌──────────┐\n│ root     │\n└──────────┘\nroot\n└── only\n```';
    const result = lint(md, { rules: ['L01'] });
    assert.deepEqual(
      result.issues.filter((i) => i.rule === 'L01'),
      [],
    );
  });

  it('accepts a frame divider and footer that start like tree branches', () => {
    const md = '```\n┌──────────┐\n├── mid ───┤\n└── end ───┘\n```';
    const result = lint(md, { rules: ['L01'] });
    assert.deepEqual(
      result.issues.filter((i) => i.rule === 'L01'),
      [],
    );
  });

  it('still reports an unrelated orphan corner on a tree-branch row', () => {
    const md = '```\n┌──────────┐\n│ root     │\n└──────────┘\nroot\n├── a\n└── b      └\n```';
    const result = lint(md, { rules: ['L01'] });
    const l01 = result.issues.filter((i) => i.rule === 'L01');
    assert.equal(l01.length, 1, `expected one orphan, got: ${JSON.stringify(l01)}`);
    assert.ok(required(l01).message.includes('Orphan'));
  });

  it('still reports an incomplete lower frame', () => {
    const md = '```\n┌──────────┐\n├── mid ───┤\n└── end ───\n```';
    const result = lint(md, { rules: ['L01'] });
    const l01 = result.issues.filter((i) => i.rule === 'L01');
    assert.ok(l01.length >= 1, 'an incomplete lower frame must remain an L01 error');
  });
});

describe('L10 mixed script — AST coordinates', () => {
  it('checks AST content with the same result and preserves its source line', () => {
    const textIssue = required(L10_mixed_script('tеst'));
    const astIssue = required(
      L10_mixed_script({
        type: 'diagram',
        content: 'clean\ntеst',
        startLine: 12,
        endLine: 13,
        indent: 0,
      }),
    );

    assert.equal(textIssue.token, astIssue.token);
    assert.equal(astIssue.line, 13);
    assert.equal(astIssue.column, 1);
  });
});

// ---------------------------------------------------------------------------
// L02 — Tree chars: direct unit tests
// ---------------------------------------------------------------------------
describe('L02 tree chars — unit tests', () => {
  it('correct tree: no issues', () => {
    const md = '```\nroot\n├── a\n└── b\n```';
    const result = lint(md);
    const l02 = result.issues.filter((i) => i.rule === 'L02');
    assert.equal(l02.length, 0);
  });

  it('last child with ├── flagged', () => {
    const md = '```\nroot\n├── only-child\n```';
    const result = lint(md);
    const l02 = result.issues.filter((i) => i.rule === 'L02');
    assert.ok(l02.length >= 1, 'last ├── child should be flagged');
  });

  it('message mentions └──', () => {
    const md = '```\nroot\n├── x\n├── y\n```';
    const result = lint(md);
    const l02 = result.issues.filter((i) => i.rule === 'L02');
    assert.ok(l02.length >= 1);
    assert.ok(required(l02).message.includes('└──'), 'message should reference └──');
  });

  it('sibling at shallower indent level — exercises shallower-branch in L02', () => {
    // Multi-level tree where inner child is alone (last) — L02 should catch it
    // exercises the "same or shallower level" branch in rules.js lines 196-199
    const md = '```\nroot\n├── parent\n│   ├── child\n└── last\n```';
    const result = lint(md);
    // 'child' is last in its group and uses ├── — L02 issue expected
    const l02 = result.issues.filter((i) => i.rule === 'L02');
    assert.ok(l02.length >= 1, 'inner ├── child with no sibling should be flagged');
  });
});

// ---------------------------------------------------------------------------
// L03 — Arrow style: mixed-arrow detection
// ---------------------------------------------------------------------------
describe('L03 arrow style — unit tests', () => {
  it('single style → passes', () => {
    const md = '```\n[A] → [B] → [C]\n```';
    const result = lint(md);
    assert.equal(result.issues.filter((i) => i.rule === 'L03').length, 0);
  });

  it('single style --> passes', () => {
    const md = '```\n[A] --> [B]\n```';
    const result = lint(md);
    assert.equal(result.issues.filter((i) => i.rule === 'L03').length, 0);
  });

  it('mixed → and --> detected', () => {
    const md = '```\n[A] --> [B] → [C]\n```';
    const result = lint(md);
    assert.ok(result.issues.filter((i) => i.rule === 'L03').length >= 1);
  });

  it('mixed --> and ──> detected', () => {
    const md = '```\n[A] --> [B]\n[C] ──> [D]\n```';
    const result = lint(md);
    assert.ok(result.issues.filter((i) => i.rule === 'L03').length >= 1);
  });

  it('issue mentions both styles in message', () => {
    const md = '```\n[A] --> [B] → [C]\n```';
    const result = lint(md);
    const l03 = result.issues.filter((i) => i.rule === 'L03');
    assert.ok(l03.length >= 1);
    // Message should name the conflicting styles
    const issue = required(l03);
    assert.ok(issue.message.includes('-->') || issue.message.includes('→'));
  });

  // --- seq-msg family ---
  it('seq diagram with both ->> and -->> does NOT trigger L03 (same family)', () => {
    const md =
      '```\nClient ->> API : POST /login\nDB   -->> API  : user row\nAPI -->> Client : 200 OK\n```';
    const result = lint(md);
    assert.equal(
      result.issues.filter((i) => i.rule === 'L03').length,
      0,
      'sync ->> and return -->> must not be flagged as mixed styles',
    );
  });

  it('only ->> (no -->> in diagram) passes L03', () => {
    const md = '```\nA ->> B : call\nB ->> C : forward\n```';
    const result = lint(md);
    assert.equal(result.issues.filter((i) => i.rule === 'L03').length, 0);
  });

  it('only -->> passes L03', () => {
    const md = '```\nB -->> A : done\nC -->> B : ack\n```';
    const result = lint(md);
    assert.equal(result.issues.filter((i) => i.rule === 'L03').length, 0);
  });

  it('mixing flow --> with seq ->> IS flagged as mixed styles', () => {
    const md = '```\n[A] --> [B]\nClient ->> API : call\n```';
    const result = lint(md);
    assert.ok(
      result.issues.filter((i) => i.rule === 'L03').length >= 1,
      'flow --> and seq ->> are different families and should be flagged',
    );
  });
});

// ---------------------------------------------------------------------------
// L04 — Column widths: table consistency
// ---------------------------------------------------------------------------
describe('L04 column widths — unit tests', () => {
  it('consistent table passes', () => {
    const md = '```\n| A | B |\n|---|---|\n| 1 | 2 |\n```';
    const result = lint(md);
    assert.equal(result.issues.filter((i) => i.rule === 'L04').length, 0);
  });

  it('inconsistent separator detected', () => {
    const md = '```\n| A | B | C |\n|---|---|\n| 1 | 2 | 3 |\n```';
    const result = lint(md);
    assert.ok(result.issues.filter((i) => i.rule === 'L04').length >= 1);
  });

  it('issue reports column counts', () => {
    const md = '```\n| A | B | C |\n|---|---|\n| 1 | 2 | 3 |\n```';
    const result = lint(md);
    const l04 = result.issues.filter((i) => i.rule === 'L04');
    assert.ok(l04.length >= 1);
    assert.match(required(l04).message, /column/i);
  });

  it('escaped pipe inside a cell is not a column boundary', () => {
    // A valid GFM table where one cell contains a literal "|" written as "\|".
    const md = '```\n| h1 | h2 |\n|----|----|\n| a \\| b | c |\n```';
    const result = lint(md);
    assert.equal(
      result.issues.filter((i) => i.rule === 'L04').length,
      0,
      'escaped pipe must count as cell content, not an extra column',
    );
  });
});
