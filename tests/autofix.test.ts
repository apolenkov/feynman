// tests/autofix.test.ts — unit tests for lib/lint/autofix
// Pure-function autofix engine: rewrites misaligned ASCII frames.
// Zero deps. node:test + node:assert/strict.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import { createRequire } from 'node:module';

import {
  autofixFrame,
  autofix,
  autofixFrameToDotLeader,
  autofixFrameToPlain,
} from '../lib/lint/autofix.ts';
import type { FrameNodeFull } from '../lib/lint/autofix.ts';
import { iterateFrames } from '../lib/lint/frames.ts';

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

const require = createRequire(import.meta.url);
const loadedCases: unknown = require(path.resolve(import.meta.dirname, 'lint-cases.json'));
if (!Array.isArray(loadedCases) || !loadedCases.every(isAutofixCase)) {
  throw new TypeError('tests/lint-cases.json must contain autofix cases');
}
const cases: readonly AutofixCase[] = loadedCases;

function lineAt(lines: readonly string[], index: number): string {
  const line = lines[index];
  if (line === undefined) throw new RangeError(`missing line ${index}`);
  return line;
}

it('iterates closed and nested unclosed frame openers in source order', () => {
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
// autofixFrame — direct frame rewriting
// ---------------------------------------------------------------------------
describe('autofixFrame — single-frame repair', () => {
  it('repairs a frame whose inner line is wider than the border', () => {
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
        `inner line ${i} must match top width`,
      );
      assert.equal(Array.from(lineAt(lines, i)).pop(), '│');
    }
    assert.equal(Array.from(lineAt(lines, 3)).pop(), '┘');
  });

  it('repairs a frame whose right-edge │ is past the top ┐ column', () => {
    // Misaligned: inner │ overshoots the top ┐.
    const node = frameNode('┌─────┐', ['│ a       │', '│ b   │'], '└─────┘');
    const out = autofixFrame(node);
    const lines = out.split('\n');
    const topBarEnd = Array.from(lineAt(lines, 0)).length;
    for (const line of lines) {
      assert.equal(Array.from(line).length, topBarEnd);
    }
  });

  it('is idempotent on an already-clean frame', () => {
    const clean = ['┌────────┐', '│ hello  │', '│ world  │', '└────────┘'];
    const node = frameNode(
      lineAt(clean, 0),
      [lineAt(clean, 1), lineAt(clean, 2)],
      lineAt(clean, 3),
    );
    const out = autofixFrame(node);
    assert.equal(out, clean.join('\n'));
    // Apply twice — no further change.
    const node2 = frameNode(
      lineAt(clean, 0),
      [lineAt(clean, 1), lineAt(clean, 2)],
      lineAt(clean, 3),
    );
    assert.equal(autofixFrame(node2), out);
  });

  it('preserves Unicode content (▲▼ ✓✗ ├──) inside the frame', () => {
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

  it('preserves indent on every line of an indented frame', () => {
    const node = frameNode('    ┌────┐', ['    │ a    │', '    │ bb   │'], '    └────┘', '    ');
    const out = autofixFrame(node);
    for (const line of out.split('\n')) {
      assert.ok(line.startsWith('    '), `line missing indent: ${line}`);
    }
  });
});

// ---------------------------------------------------------------------------
// autofix(text) — text-level walker
// ---------------------------------------------------------------------------
describe('autofix(text) — full document rewriting', () => {
  it('leaves text without frames unchanged', () => {
    const text = '# Heading\n\nSome prose paragraph.\n\n- list item\n- another\n';
    assert.equal(autofix(text), text);
  });

  it('only touches frame regions — non-frame text is byte-identical', () => {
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

  it('is idempotent — autofix(autofix(x)) === autofix(x)', () => {
    const text = ['preface', '┌────┐', '│ longer content │', '│ x   │', '└────┘', 'epilogue'].join(
      '\n',
    );
    const once = autofix(text);
    const twice = autofix(once);
    assert.equal(twice, once);
  });

  it('handles multiple sibling frames in one document', () => {
    const text = ['┌───┐', '│ aaaa  │', '└───┘', '', '┌──────┐', '│ b │', '└──────┘'].join('\n');
    const out = autofix(text);
    // Two frames — each must be self-consistent.
    const frames = out.match(/┌[─]+┐\n(?:│[^\n]*│\n)+└[─]+┘/g);
    assert.ok(frames?.length === 2, `expected 2 frames, got ${frames?.length ?? 0}`);
    for (const f of frames) {
      const fl = f.split('\n');
      const w = Array.from(lineAt(fl, 0)).length;
      for (const l of fl) assert.equal(Array.from(l).length, w);
    }
  });

  it('skips empty frames (┌┐ / └┘) — no crash, returns unchanged', () => {
    const text = '┌┐\n└┘\n';
    assert.equal(autofix(text), text);
  });

  it('does not touch frames inside fenced code blocks', () => {
    const text = ['before', '```', '┌──┐', '│ broken inside fence │', '└──┘', '```', 'after'].join(
      '\n',
    );
    // Code-block frames are user-rendered samples — leave them alone.
    const out = autofix(text);
    assert.equal(out, text);
  });
});

// ---------------------------------------------------------------------------
// Shared frame definition with the linter (nextFrame consolidation)
// ---------------------------------------------------------------------------
// autofix detects frames using the SAME canonical nextFrame helper as the lint
// rules (L08/L11/L12/L15): a frame's inner rows are the fully-bordered │ … │
// lines between the opener and the first matching closer found scanning forward,
// even past a hole (blank line or stray prose). These cases pin the resulting
// behaviour change. See openspec change consolidate-autofix-frame-iteration.
describe('autofix(text) — frame definition shared with the linter', () => {
  // Scenario (a): a frame with a non-bordered inner line (here a blank line) is
  // still one frame — the closer is found past the hole and the │ … │ rows are
  // aligned. The hole line is collapsed away.
  it('aligns a holed frame, collapsing the non-bordered inner line', () => {
    const text = ['┌────┐', '│ alpha │', '', '│ b │', '└────┘'].join('\n');
    const out = autofix(text);
    assert.equal(out, ['┌──────┐', '│ alpha│', '│ b    │', '└──────┘'].join('\n'));
  });

  // A malformed row has ambiguous structure. Keep its content for manual repair.
  it('preserves a frame containing a row missing its right border', () => {
    const text = ['┌────┐', '│ alpha │', '│ runaway with no right border', '│ b │', '└────┘'].join(
      '\n',
    );
    const out = autofix(text);
    assert.equal(out, text);
  });

  // Guard: an opener OUTSIDE a fence must not let frame detection scan across the
  // ``` boundary into fenced sample content. The scan is bounded to the current
  // non-fence segment, so the opener stays unclosed and the block is untouched —
  // preserving the fenced-samples contract.
  it('does not scan a frame across a fence boundary', () => {
    const text = ['┌──┐', '│ a │', '```', '│ b │', '└──┘', '```'].join('\n');
    assert.equal(autofix(text), text);
  });

  // Scenario (c): a well-formed frame's aligned output is byte-identical to the
  // pre-consolidation output.
  it('leaves well-formed frame output unchanged', () => {
    const text = ['┌───┐', '│ aaaa │', '│ b │', '└───┘'].join('\n');
    assert.equal(autofix(text), ['┌─────┐', '│ aaaa│', '│ b   │', '└─────┘'].join('\n'));
  });

  // The new holed-frame behaviour must also be idempotent: a second pass sees an
  // already well-formed frame and changes nothing.
  it('is idempotent on a holed frame', () => {
    const text = ['┌────┐', '│ alpha │', '', '│ b │', '└────┘'].join('\n');
    const once = autofix(text);
    assert.equal(autofix(once), once);
  });

  it('is idempotent when preserving a runaway row', () => {
    const text = ['┌────┐', '│ alpha │', '│ runaway with no right border', '│ b │', '└────┘'].join(
      '\n',
    );
    const once = autofix(text);
    assert.equal(autofix(once), once);
  });

  it('preserves unbordered text in all frame conversion modes', () => {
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
});

// ---------------------------------------------------------------------------
// autofixFrameToDotLeader — L11 conversion (Plan 09-04 / LINT-14)
// ---------------------------------------------------------------------------
describe('autofix(text) — language-tagged fences are never rewritten', () => {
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
    it(`leaves a \`\`\`${tag} fence byte-identical under the CLI options`, () => {
      const input = `Intro.\n\n\`\`\`${tag}\n${body}\n\`\`\`\n`;
      assert.equal(autofix(input, cliOptions), input);
    });
  }

  it('still repairs the same content in a plain ``` fence', () => {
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
    it(`the ${name} pass rewrites a plain fence but not \`\`\`text or \`\`\`bash`, () => {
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

  it('treats ```ts inside a ```markdown block as content', () => {
    const input = `\`\`\`markdown\n\`\`\`ts\n${brokenFrame}\n\`\`\`\n`;
    assert.equal(autofix(input, cliOptions), input);
  });

  it('treats ```js inside a plain block as content and still repairs the block', () => {
    const trigger = 'a --> b\nbb  --> c';
    const input = `\`\`\`\n\`\`\`js\n${brokenFrame}\n\`\`\`\n\n\`\`\`bash\n${trigger}\n\`\`\`\n`;
    const expected = `\`\`\`\n\`\`\`js\nx\n- y\n\`\`\`\n\n\`\`\`bash\n${trigger}\n\`\`\`\n`;
    assert.equal(autofix(input, cliOptions), expected);
  });

  it('keeps a four-backtick fence open past an inner ``` fence', () => {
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

  it('repairs frames on both sides of a ```js line inside a plain block', () => {
    const input = ['```', brokenFrame, '```js', brokenFrame, '```', ''].join('\n');
    const expected = ['```', 'x\n- y', '```js', 'x\n- y', '```', ''].join('\n');
    assert.equal(autofix(input, cliOptions), expected);
  });

  it('does not open a block on two backticks', () => {
    const input = ['``', brokenFrame, '``', ''].join('\n');
    assert.notEqual(autofix(input), input);
  });

  it('does not close a four-backtick fence with a shorter backtick line', () => {
    const input = ['````markdown', '```', brokenFrame, '````', ''].join('\n');
    assert.equal(autofix(input, cliOptions), input);
  });

  it('closes a three-backtick fence with a longer backtick line', () => {
    const input = ['```', 'plain', '````', '', '```ts', brokenFrame, '```', ''].join('\n');
    assert.equal(autofix(input, cliOptions), input);
  });

  it('repairs a bare four-backtick fence like a plain one', () => {
    const input = ['````', brokenFrame, '````', ''].join('\n');
    assert.equal(autofix(input, cliOptions), ['````', 'x\n- y', '````', ''].join('\n'));
  });

  it('treats tags the parser does not recognise, such as ```c++, as tagged', () => {
    const input = `\`\`\`c++\n${brokenFrame}\n\`\`\`\n`;
    assert.equal(autofix(input, cliOptions), input);
  });

  it('does not open a block on inline code such as ```npm ci``` in prose', () => {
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

  it('feynman-lint --fix leaves code fences on disk unchanged', (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'feynman-tagged-'));
    t.after(() => {
      fs.rmSync(dir, { recursive: true, force: true });
    });
    const tmp = path.join(dir, 'input.md');
    const input = `# Sample\n\n\`\`\`ts\nconst t = \`\n${body}\n\`;\n\`\`\`\n\n\`\`\`bash\na --> b\nbb  --> c\n\`\`\`\n`;
    fs.writeFileSync(tmp, input);
    const result = spawnSync(
      process.execPath,
      [path.resolve(import.meta.dirname, '..', 'bin', 'feynman-lint.ts'), '--fix', tmp],
      { encoding: 'utf8' },
    );
    assert.equal(result.status, 0, result.stderr);
    assert.equal(fs.readFileSync(tmp, 'utf8'), input);
  });
});

describe('autofixFrameToDotLeader — L11 conversion', () => {
  it('exports autofixFrameToDotLeader', () => {
    assert.equal(typeof autofixFrameToDotLeader, 'function');
  });

  it('5-row frame with label/state pattern converts to dot-leader (shape check)', () => {
    const node = {
      kind: 'frame',
      top: '┌──────────────┐',
      inner: [
        '│ a ........ ok    │',
        '│ b ........ wait  │',
        '│ c ........ wip   │',
        '│ d ........ done  │',
        '│ e ........ done  │',
      ],
      bottom: '└──────────────┘',
      indent: '',
    };
    const out = autofixFrameToDotLeader(node);
    const lines = out.split('\n');
    assert.equal(lines.length, 5, '5 output rows');
    for (const ln of lines) {
      // No frame chars
      assert.doesNotMatch(ln, /[│┌┐└┘]/, `row "${ln}" must have no frame chars`);
      // Dot-leader shape: label + spaces + dots(>=3) + spaces + state
      assert.match(ln, / \.{3,} /, `row "${ln}" must be dot-leader`);
    }
    // Column alignment: every row has same dot-count
    const dotCounts = lines.map((ln) => (/\.+/.exec(ln) ?? [''])[0].length);
    assert.equal(new Set(dotCounts).size, 1, `dot-counts must be equal: ${dotCounts.join(',')}`);
    // Content preserved
    assert.ok(out.includes('ok'));
    assert.ok(out.includes('wait'));
    assert.ok(out.includes('done'));
  });

  it('preserves Unicode markers (✓, ✗, ←)', () => {
    const node = {
      kind: 'frame',
      top: '┌──────────────────┐',
      inner: ['│ a ........ ✓ done  │', '│ b ........ ✗ fail  │', '│ c ........ ← готов │'],
      bottom: '└──────────────────┘',
      indent: '',
    };
    const out = autofixFrameToDotLeader(node);
    assert.ok(out.includes('✓ done'), `expected '✓ done' in: ${out}`);
    assert.ok(out.includes('✗ fail'), `expected '✗ fail' in: ${out}`);
    assert.ok(out.includes('← готов'), `expected '← готов' in: ${out}`);
  });

  it('preserves the complete multiword payload after directional status markers', () => {
    for (const payload of ['✓ built successfully', '← готов к запуску']) {
      const node = frameNode('┌─ Deploy ─┐', [`│ api ${payload} │`], '└──────────┘');
      const out = autofixFrameToDotLeader(node);
      assert.ok(out.includes('Deploy'));
      assert.ok(out.includes('api'));
      assert.ok(out.includes(payload), `lost status payload from ${payload}: ${out}`);
    }
  });

  it('starts a `→` state at its shaft and leaves `──` before `✓` or `←` in the label', () => {
    const node = frameNode(
      '┌──────────────────┐',
      ['│ Web ──✓ ok       │', '│ X ──← готов      │', '│ API ──→ Queue    │'],
      '└──────────────────┘',
    );
    assert.equal(
      autofixFrameToDotLeader(node),
      ['Web ── .... ✓ ok', 'X ──   .... ← готов', 'API    .... ──→ Queue'].join('\n'),
    );
  });

  it('preserves the title, labels, and statuses during direct conversion', () => {
    const node = frameNode(
      '┌─ Production ─┐',
      ['│ API ... ok   │', '│ Web ... fail │'],
      '└──────────────┘',
    );
    const out = autofixFrameToDotLeader(node);
    assert.equal(out.split('\n')[0], 'Production');
    for (const content of ['API', 'ok', 'Web', 'fail']) assert.ok(out.includes(content));
  });

  it('preserves a title for the one-item L11 conversion and converges', () => {
    const input = '┌─ Release ─┐\n│ Deploy ... ready │\n└──────────────────┘';
    const options = { processFenced: true, convertL11: true } as const;
    const once = autofix(input, options);
    assert.equal(once.split('\n')[0], 'Release');
    assert.ok(once.includes('Deploy'));
    assert.ok(once.includes('ready'));
    assert.equal(autofix(once, options), once);
  });

  it('preserves a title through the L15 status fallback to L11', () => {
    const input = '┌─ Production ─┐\n│ API ... ok   │\n│ Web ... fail │\n└──────────────┘';
    const options = { processFenced: true, convertL11: true, convertL15: true } as const;
    const once = autofix(input, options);
    assert.equal(once.split('\n')[0], 'Production');
    for (const content of ['API', 'ok', 'Web', 'fail']) assert.ok(once.includes(content));
    assert.equal(autofix(once, options), once);
  });

  it('non-pattern prose emits bullets', () => {
    const node = {
      kind: 'frame',
      top: '┌──────────────────┐',
      inner: ['│ free-form note   │', '│ another sentence │'],
      bottom: '└──────────────────┘',
      indent: '',
    };
    const out = autofixFrameToDotLeader(node);
    const lines = out.split('\n');
    assert.match(lineAt(lines, 0), /^\s*-\s+/);
    assert.match(lineAt(lines, 1), /^\s*-\s+/);
  });

  it('preserves indentation', () => {
    const node = {
      kind: 'frame',
      top: '    ┌──────────┐',
      inner: ['    │ a ... ok   │', '    │ b ... wait │'],
      bottom: '    └──────────┘',
      indent: '    ',
    };
    const out = autofixFrameToDotLeader(node);
    const lines = out.split('\n');
    assert.ok(lineAt(lines, 0).startsWith('    '), 'indentation preserved on row 1');
    assert.ok(lineAt(lines, 1).startsWith('    '), 'indentation preserved on row 2');
  });

  it('idempotency: autofix(autofix(x), CLI opts) is no-op on second pass', () => {
    const input = '┌────────────┐\n│ a ... ok   │\n│ b ... wait │\n└────────────┘';
    const opts = { processFenced: true, convertL11: true };
    const once = autofix(input, opts);
    const twice = autofix(once, opts);
    assert.equal(twice, once, 'second pass must be no-op');
  });

  it('frame with ≥6 inner lines NOT converted (still autofixFrame alignment-only)', () => {
    const input =
      '┌──────────┐\n│ a       │\n│ b       │\n│ c       │\n│ d       │\n│ e       │\n│ f       │\n└──────────┘';
    const out = autofix(input, { processFenced: true, convertL11: true });
    assert.ok(out.includes('┌'), 'frame top corner preserved');
    assert.ok(out.includes('└'), 'frame bottom corner preserved');
  });

  it('frame containing tree NOT converted (whitelist fall-through)', () => {
    const input =
      '┌──────────────┐\n│ root         │\n│ ├── child    │\n│ ├── leaf     │\n└──────────────┘';
    const out = autofix(input, { processFenced: true, convertL11: true });
    assert.ok(out.includes('┌'), 'tree-frame top corner preserved');
    assert.ok(out.includes('├──'), 'tree chars preserved');
  });

  it('frame containing embedded table column NOT converted', () => {
    const input =
      '┌────────────────────────┐\n│ phase │ owner  │ state │\n│ alpha │ tom    │ done  │\n│ beta  │ jules  │ wip   │\n└────────────────────────┘';
    const out = autofix(input, { processFenced: true, convertL11: true });
    assert.ok(out.includes('┌'), 'table-frame preserved');
  });

  it('default autofix() WITHOUT opts still skips fenced content (Phase 8.5 contract)', () => {
    const fenced = '```\n┌────────────┐\n│ a ... ok   │\n│ b ... wait │\n└────────────┘\n```';
    const out = autofix(fenced);
    assert.equal(out, fenced, 'default autofix must NOT touch fenced content');
  });

  it('default autofix() does NOT convert L11 frames (Phase 8.5 alignment-only)', () => {
    // Frame OUTSIDE fences, ≤5 lines. Default autofix must align, not convert.
    const input = '┌──────┐\n│ a ok │\n│ b wait │\n└──────┘';
    const out = autofix(input);
    assert.ok(out.includes('┌'), 'frame must be preserved without convertL11 opt');
  });

  it('CLI opts (processFenced + convertL11) processes fenced content AND converts L11', () => {
    const fenced = '```\n┌────────────┐\n│ a ... ok   │\n│ b ... wait │\n└────────────┘\n```';
    const out = autofix(fenced, { processFenced: true, convertL11: true });
    assert.notEqual(out, fenced, 'CLI opts must transform fenced frame');
    // Frame chars in the body must be gone (fence lines ``` remain).
    const body = out
      .split('\n')
      .filter((l: string) => !/^\s*```/.test(l))
      .join('\n');
    assert.doesNotMatch(body, /[┌┐└┘]/, 'frame corners removed from body');
  });
});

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
// False-positive corpus — should-not-touch.md must remain unchanged
// ---------------------------------------------------------------------------
describe('false-positive corpus — autofix must not touch unrelated content', () => {
  it('does not modify should-not-touch.md', () => {
    const text = fs.readFileSync(path.join(fixturesDir, 'should-not-touch.md'), 'utf8').trimEnd();
    assert.equal(autofix(text), text, 'should-not-touch.md was modified by autofix');
  });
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

// ---------------------------------------------------------------------------
// feynman-lint --fix CLI for L11 dot-leader conversion (smoke)
// ---------------------------------------------------------------------------
describe('feynman-lint --fix CLI for L11 dot-leader conversion', () => {
  it('--fix converts L11-eligible frame in file in place', (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'feynman-l11-'));
    t.after(() => {
      fs.rmSync(dir, { recursive: true, force: true });
    });
    const tmp = path.join(dir, 'input.md');
    const input =
      '# title\n\n```\n┌────────────┐\n│ a ... ok   │\n│ b ... wait │\n└────────────┘\n```\n';
    fs.writeFileSync(tmp, input);
    const result = spawnSync(
      process.execPath,
      [path.resolve(import.meta.dirname, '..', 'bin', 'feynman-lint.ts'), '--fix', tmp],
      { encoding: 'utf8' },
    );
    assert.equal(
      result.status,
      0,
      `expected exit 0, got ${String(result.status)}; stderr: ${result.stderr}`,
    );
    const after = fs.readFileSync(tmp, 'utf8');
    assert.notEqual(after, input, 'file must have been modified');
    assert.ok(!after.includes('┌'), 'frame must be removed by L11 dot-leader autofix');
  });

  it('--fix preserves a titled status frame in place', (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'feynman-l11-'));
    t.after(() => {
      fs.rmSync(dir, { recursive: true, force: true });
    });
    const tmp = path.join(dir, 'input.md');
    const input =
      '# Report\n\n```\n┌─ Production ─┐\n│ API ... ok   │\n│ Web ... fail │\n└──────────────┘\n```\n';
    fs.writeFileSync(tmp, input);
    const result = spawnSync(
      process.execPath,
      [path.resolve(import.meta.dirname, '..', 'bin', 'feynman-lint.ts'), '--fix', tmp],
      { encoding: 'utf8' },
    );
    assert.equal(result.status, 0, result.stderr);
    const after = fs.readFileSync(tmp, 'utf8');
    for (const content of ['Production', 'API', 'ok', 'Web', 'fail'])
      assert.ok(after.includes(content), `lost ${content}: ${after}`);
    assert.doesNotMatch(after, /┌─ Production/);
  });

  it('--fix preserves compact title and complete multiword status payloads', (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'feynman-l11-'));
    t.after(() => {
      fs.rmSync(dir, { recursive: true, force: true });
    });
    const tmp = path.join(dir, 'input.md');
    const input =
      '# Report\n\n```\n┌─Deploy┐\n│ api ✓ built successfully │\n│ web ← готов к запуску │\n└────────┘\n```\n';
    fs.writeFileSync(tmp, input);
    const result = spawnSync(
      process.execPath,
      [path.resolve(import.meta.dirname, '..', 'bin', 'feynman-lint.ts'), '--fix', tmp],
      { encoding: 'utf8' },
    );
    assert.equal(result.status, 0, result.stderr);
    const after = fs.readFileSync(tmp, 'utf8');
    for (const content of ['Deploy', 'api', '✓ built successfully', 'web', '← готов к запуску'])
      assert.ok(after.includes(content), `lost ${content}: ${after}`);
    assert.equal(
      autofix(after, { processFenced: true, convertL11: true, convertL15: true }),
      after,
    );
  });
});

// ---------------------------------------------------------------------------
// Pattern L15 — homogeneous frame → plain format
// ---------------------------------------------------------------------------
describe('Pattern L15 — homogeneous frame to plain', () => {
  it('converts kv frame to plain key:value lines (fixture)', () => {
    const before = fs.readFileSync(path.join(fixturesDir, 'homogeneous-kv-before.md'), 'utf8');
    const after = fs.readFileSync(path.join(fixturesDir, 'homogeneous-kv-after.md'), 'utf8');
    assert.equal(autofix(before, { convertL15: true }), after);
  });

  it('converts bullet frame to plain - item lines (fixture)', () => {
    const before = fs.readFileSync(path.join(fixturesDir, 'homogeneous-bullet-before.md'), 'utf8');
    const after = fs.readFileSync(path.join(fixturesDir, 'homogeneous-bullet-after.md'), 'utf8');
    assert.equal(autofix(before, { convertL15: true }), after);
  });

  it('converts prose frame to plain lines (fixture)', () => {
    const before = fs.readFileSync(path.join(fixturesDir, 'homogeneous-prose-before.md'), 'utf8');
    const after = fs.readFileSync(path.join(fixturesDir, 'homogeneous-prose-after.md'), 'utf8');
    assert.equal(autofix(before, { convertL15: true }), after);
  });

  it('preserves titled-top title as plain header', () => {
    const node: FrameNodeFull = {
      top: '┌─ Config ─┐',
      inner: ['│ host: localhost │', '│ port: 3000      │'],
      bottom: '└───────────┘',
      indent: '',
    };
    const result = autofixFrameToPlain(node);
    assert.ok(result.startsWith('Config\n'), 'title should appear as first line');
    assert.ok(result.includes('host: localhost'), 'kv lines should be present');
  });

  it('does not convert complex frame (has tree chars)', () => {
    const input = '┌─────────┐\n│ ├── foo │\n│ └── bar │\n└─────────┘\n';
    const result = autofix(input, { convertL15: true });
    assert.ok(result.includes('┌'), 'complex frame must be kept as frame');
  });

  it('does not convert status frame (state markers — left to L11)', () => {
    const input = '┌────────────┐\n│ a ... ok   │\n│ b ... wait │\n└────────────┘\n';
    const result = autofix(input, { convertL15: true });
    assert.ok(result.includes('┌'), 'status frame must not be touched by L15');
  });

  it('does not convert single-inner-line frame (below minimum)', () => {
    const input = '┌─────────────────┐\n│ host: localhost │\n└─────────────────┘\n';
    const result = autofix(input, { convertL15: true });
    assert.ok(result.includes('┌'), 'single-line frame must be kept (L15 requires ≥2 inner lines)');
  });

  it('is idempotent: double pass produces identical output', () => {
    const before = fs.readFileSync(path.join(fixturesDir, 'homogeneous-kv-before.md'), 'utf8');
    const once = autofix(before, { convertL15: true });
    const twice = autofix(once, { convertL15: true });
    assert.equal(twice, once, 'L15 autofix must be idempotent');
  });

  it('opts.convertL15=false leaves frame unchanged', () => {
    const before = fs.readFileSync(path.join(fixturesDir, 'homogeneous-kv-before.md'), 'utf8');
    const result = autofix(before);
    assert.ok(result.includes('┌'), 'frame must be kept when convertL15 is off');
  });
});
