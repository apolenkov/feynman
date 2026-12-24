import assert from 'node:assert/strict';
import { test } from 'node:test';

import * as fc from 'fast-check';

import { autofix } from '../../../lib/lint/autofix.ts';
import { iterateFrames } from '../../../lib/lint/frames.ts';
import { lint } from '../../../lib/lint/index.ts';
import { parse } from '../../../lib/lint/parser.ts';
import { assertBoundedWork } from '../../helpers/scan-work.ts';

const properties = { seed: 20261124, numRuns: 200 };
const fenced = (content: string): string => `\`\`\`\n${content}\n\`\`\``;
const locations = (input: string, rules: readonly string[]) =>
  lint(input, { rules }).issues.map(({ rule, line, column }) => [rule, line, column]);

test('F25 labeled connections: preserves the accepted labels and L05 source locations', async () => {
  const label = fc.array(fc.constantFrom('load', '\t', ' ', '-', '─', '<', '>', '→', '\u2028'), {
    maxLength: 10,
  });
  const start = fc.constantFrom('--', '<--', '----', '-', '<--- ');
  const end = fc.constantFrom('--', '-->', '---->', '-', '--> tail');
  await fc.assert(
    fc.property(start, label, end, (left, parts, right) => {
      const connection = ` ${left}${parts.join('')}${right} `;
      // Keep the audited grammar as an oracle on short, shrinkable values only.
      const bare = /^\s*(?:(?:<-+>|<-+|-+>{1,2})|(?:←|↔|→|─+(?:→|>))|-{2,})\s*$/.test(connection);
      const text = /^\s*<?-{2,}\s*(.+?)\s*-{2,}>?\s*$/.exec(connection)?.[1]?.trim();
      const labeled = Boolean(text) && !/<-|->|←|↔|→|─+(?:→|>)/.test(text ?? '');
      const row = `  [A]${connection}[B]`;
      assert.deepEqual(parse(fenced(row)), [
        { type: 'diagram', content: row, startLine: 2, endLine: 3, indent: 0 },
      ]);
      assert.deepEqual(locations(fenced(row), ['L05']), bare || labeled ? [] : [['L05', 2, 3]]);
      const fixed = autofix(row);
      assert.equal(fixed, row);
      assert.equal(autofix(fixed), fixed);
    }),
    properties,
  );
});

function connector(size: number, shape: 'valid' | 'bad suffix' | 'stroke label'): string {
  if (shape === 'valid') return `--${'x'.repeat(size - 5)}-->`;
  if (shape === 'bad suffix') return '-'.repeat(size / 2) + ' '.repeat(size / 2 - 1) + 'x';
  return `--${'─'.repeat(size - 5)}-->`;
}

for (const [shape, repeated] of [
  ['valid', ['x']],
  ['bad suffix', ['-', ' ']],
  ['stroke label', ['─']],
] as const) {
  test(`F25 labeled connections: bounds lint work for ${shape} connectors`, () => {
    assertBoundedWork(1024, (n) => fenced(`[A] ${connector(n, shape)} [B]`), {
      run: (input) => lint(input, { rules: ['L05'] }),
      repeated,
    });
  });
}

// An arrow starts at its shaft. A run of the shaft character apart from the
// arrow, on the line above or earlier on the arrow's row, must not make
// finding that start superlinear in lint or in --fix. Two arrow rows make
// --fix align them, and a frame row makes it build a dot-leader list; both
// look for the start of each arrow.
for (const [shaft, arrow] of [
  ['-', '-->'],
  ['─', '→'],
] as const) {
  for (const [where, row] of [
    ['on the line above', (n: number) => `${shaft.repeat(n)}\n[A] ${arrow} [B]`],
    ['earlier on its row', (n: number) => `${shaft.repeat(n)} x${arrow} ok`],
    ['in an aligned row', (n: number) => `${shaft.repeat(n)} x${arrow} ok\nyy ${arrow} z`],
  ] as const) {
    test(`F25 labeled connections: bounds work for a ${shaft} run before ${arrow} ${where}`, () => {
      assertBoundedWork(1024, (n) => fenced(row(n)), {
        run: (input) => [lint(input), autofix(input, { processFenced: true })],
        repeated: [shaft],
      });
    });
  }
}

test('F25 labeled connections: bounds work for a ─ run before → in a dot-leader frame row', () => {
  assertBoundedWork(1024, (n) => `┌──┐\n│ A ${'─'.repeat(n)} x→ Q │\n│ B ─→ ok │\n└──┘`, {
    run: (input) => autofix(input, { convertL11: true }),
    repeated: ['─'],
  });
});

function findFrameTop(lines: readonly string[], start: number): number {
  return lines.findIndex((line, li) => li >= start && /^\s*┌─[^┌\n]*┐\s*$/.test(line));
}

function findFrameClose(lines: readonly string[], topLi: number, indent: string): number {
  return lines.findIndex(
    (line, li) => li > topLi && /^\s*└─*┘\s*$/.test(line) && /^\s*/.exec(line)?.[0] === indent,
  );
}

// The frame definition written plainly: the first same-indent closer after an
// opener ends the frame, its inner rows are the fully bordered rows between
// (to the end of the lines when no closer follows), and a frame inside a closed
// frame is skipped.
function readReferenceFrame(lines: readonly string[], topLi: number) {
  const indent = /^\s*/.exec(lines[topLi] ?? '')?.[0] ?? '';
  const closeLi = findFrameClose(lines, topLi, indent);
  const end = closeLi === -1 ? lines.length : closeLi;
  const inner = lines.slice(topLi + 1, end).filter((row) => /^\s*│.*│\s*$/.test(row));
  return {
    frame: { topLi, closeLi, indent, inner },
    nextStart: (closeLi === -1 ? topLi : closeLi) + 1,
  };
}

function referenceFrames(lines: readonly string[]) {
  const frames = [];
  for (let start = 0; start < lines.length;) {
    const topLi = findFrameTop(lines, start);
    if (topLi === -1) break;
    const { frame, nextStart } = readReferenceFrame(lines, topLi);
    frames.push(frame);
    start = nextStart;
  }
  return frames;
}

const frame = '┌─────┐\n│ row │\n└─────┘';

const unclosed = '  ┌───┐\n  │ x │';

const frameRules = ['L11', 'L12', 'L13', 'L15'];

test('F26 frame iteration: preserves mixed-indent closer order and inner rows', async () => {
  const rows = fc.array(
    fc.constantFrom(
      '┌─ Title ─┐',
      '  ┌───┐',
      '│ x │',
      '  │ y │',
      '  │ open',
      '└┘',
      '  └───┘',
      'prose',
      '',
    ),
    { maxLength: 24 },
  );
  await fc.assert(
    fc.property(rows, (lines) => {
      assert.deepEqual([...iterateFrames(Object.freeze(lines))], referenceFrames(lines));
    }),
    properties,
  );
});

test('F26 frame iteration: preserves lint locations and autofix bytes around an unclosed frame and a fence', () => {
  const content = `${unclosed}\n┌─────┐\n│ row │\n└─────┘\n  ┌───┐\n  │ y │`;
  assert.deepEqual(parse(fenced(content)), [
    { type: 'diagram', content, startLine: 2, endLine: 9, indent: 0 },
  ]);
  assert.deepEqual(locations(fenced(content), frameRules), [
    ['L11', 4, 1],
    ['L12', 4, 1],
  ]);
  const input = `${unclosed}\n${fenced('┌─┐\n│ row │\n└─┘')}\n  └───┘`;
  assert.equal(autofix(input), input);
  const options = { processFenced: true };
  const fixed = autofix(input, options);
  assert.equal(fixed, `${unclosed}\n${fenced('┌────┐\n│ row│\n└────┘')}\n  └───┘`);
  assert.equal(autofix(fixed, options), fixed);
});

test('F26 frame iteration: uses the nearest later L09 closer at the same visual left column', () => {
  const content = [
    '    ┌─┐',
    '中┌─┐',
    '└─┘',
    '  │x││',
    '\u001b[31m  └─┘┘\u001b[0m',
    '  └─┘',
    '┌─┐',
    '│x││',
    '└─┘',
  ].join('\n');
  assert.deepEqual(locations(fenced(content), ['L09']), [
    ['L09', 5, 5],
    ['L09', 6, 5],
    ['L09', 9, 3],
  ]);
});

test('F26 frame iteration: skips a frame inside a closed frame and checks the rows after it', () => {
  const content = [
    '┌──────────┐',
    '│ ┌─┐      │',
    '│ └──┘     │',
    '│ row        │',
    '└──────────┘',
  ];
  assert.deepEqual(locations(fenced(content.join('\n')), ['L09']), [['L09', 5, 12]]);
});

test('F26 frame iteration: bounds lint work for unclosed frames with all default rules', () => {
  assertBoundedWork(1024, (n) => fenced(`${unclosed}\n`.repeat(n).trimEnd()), lint);
});

for (const [name, rows] of [
  ['closed', frame],
  ['unclosed', unclosed],
] as const) {
  test(`F26 frame iteration: bounds lint work for ${name} frames`, () => {
    assertBoundedWork(
      128,
      (n) => fenced(`${rows}\n`.repeat(n).trimEnd()),
      (input) => lint(input, { rules: frameRules }),
    );
  });

  test(`F26 frame iteration: bounds autofix work for ${name} frames`, () => {
    assertBoundedWork(128, (n) => `${rows}\n`.repeat(n), autofix);
  });
}

const row = 'ordinary prose without chart marks '.repeat(4).trimEnd();
const barLine = '│'.padEnd(row.length) + '\n';
const verticalBarSuffix = (n: number) => `${row}\n`.repeat(n) + barLine.repeat(n);

const suffix = '  ┌─────┐\n  │ row │\n  └┘';

const repaired = '  ┌─────┐\n  │ row │\n  └─────┘';

function assertStandaloneBlockSuffix(lines: readonly string[]): void {
  const prose = lines.join('\n');
  assert.deepEqual(parse(prose), []);
  assert.deepEqual(locations(prose, ['L09']), []);
  assert.equal(autofix(prose), prose);
  const accepted = `description\n${suffix}`;
  assert.deepEqual(parse(accepted), [
    { type: 'diagram', content: accepted, startLine: 1, endLine: 4, indent: 0 },
  ]);
  const mixed = `${prose}\n<!-- note\n${suffix}`;
  assert.deepEqual(parse(mixed), [
    {
      type: 'diagram',
      content: suffix,
      startLine: lines.length + 2,
      endLine: lines.length + 4,
      indent: 2,
    },
  ]);
  assert.deepEqual(locations(mixed, ['L09']), [['L09', lines.length + 4, 9]]);
  assert.equal(autofix(mixed), `${prose}\n<!-- note\n${repaired}`);
  assert.equal(autofix(autofix(mixed)), autofix(mixed));
}

test('F27 contiguous standalone blocks: keeps accepted blocks and recovers a diagram suffix at its original source range', async () => {
  const lineArb = fc.constantFrom(row, row.replace('without', 'with │ '));
  await fc.assert(
    fc.property(fc.array(lineArb, { minLength: 1, maxLength: 12 }), (lines) => {
      assert.equal(autofix(lines.join('\n')), lines.join('\n'));
      assertStandaloneBlockSuffix(lines);
    }),
    properties,
  );
});

test('F27 contiguous standalone blocks: bounds parse work for an accepted prose block', () => {
  assertBoundedWork(48, (n) => `${`${'─'.repeat(110)} words\n`.repeat(n)}${suffix}`, parse);
});

test('F27 contiguous standalone blocks: bounds parse work for a rejected prose block', () => {
  assertBoundedWork(48, (n) => `${row}\n`.repeat(n), parse);
});

test('F27 contiguous standalone blocks: bounds lint work for prose with a valid diagram suffix', () => {
  assertBoundedWork(
    48,
    (n) => `${row}\n`.repeat(n) + suffix,
    (input) => lint(input, { rules: ['L09'] }),
  );
});

test('F27 contiguous standalone blocks: bounds parse work for a suffix of vertical bars', () => {
  assertBoundedWork(128, verticalBarSuffix, { run: parse, repeated: [barLine] });
});

for (const [name, tail, expected] of [
  ['complete flow', ']', [['L07', 1, 1]]],
  ['incomplete bracket', '', []],
  ['incomplete arrow', ']', [['L05', 4, 1]]],
] as const) {
  const input = (n: number): string => {
    const label = 'x'.repeat(n / 2);
    const separator = name === 'incomplete arrow' ? '-- >' : '-->';
    const right = name === 'incomplete bracket' ? '['.repeat(label.length) : label;
    return `\`\`\`mermaid\n\`\`\`\n${fenced(`[${label}] ${separator} [${right}${tail}`)}`;
  };
  test(`landed L05 and L07 bracket scanning: retains bounded lint work for ${name}`, () => {
    const run = (text: string) => locations(text, ['L05', 'L07']);
    assert.deepEqual(run(input(64)), expected);
    assertBoundedWork(2048, input, { run, repeated: ['[', 'x'] });
  });
}

const letters = (n: number) => 'a'.repeat(n);

function rejects(reason: RegExp, ...args: Parameters<typeof assertBoundedWork>): void {
  assert.throws(() => {
    assertBoundedWork(...args);
  }, reason);
}

for (const method of ['includes', 'indexOf'] as const) {
  test(`scan work counters: counts the span searched by ${method}`, () => {
    rejects(/(?:substringChecks|searchUnits) at sizes/, 64, letters, (text) => {
      for (let i = 0; i < text.length; i++) text[method](']', i);
    });
    assertBoundedWork(64, letters, (text) => {
      for (let i = 0; i < text.length; i++) text[method]('a', i);
      text[method](']');
    });
  });
}

const rowMoves = {
  unshift: (rows: string[]) => rows.unshift('a'),
  shift: (rows: string[]) => rows.shift(),
  splice: (rows: string[]) => rows.splice(1, 0, 'a'),
  reverse: (rows: string[]) => rows.reverse(),
  toReversed: (rows: string[]) => rows.toReversed(),
};

for (const [method, move] of Object.entries(rowMoves)) {
  test(`scan work counters: counts elements moved by ${method}`, () => {
    rejects(/copiedRows at sizes/, 64, letters, (text) => {
      const rows = Array.from(text);
      for (let remaining = text.length; remaining > 0; remaining--) move(rows);
    });
    assertBoundedWork(64, letters, (text) => {
      const rows: string[] = [];
      for (const ch of text) rows.push(ch);
      move(rows);
    });
  });
}

test('scan work counters: counts equal-size splice replacements without shifting the tail', () => {
  assertBoundedWork(64, letters, (text) => {
    const rows = Array.from(text);
    for (const ch of text) rows.splice(1, 1, ch);
  });
});

test('scan work counters: detects a single exec scanning the vertical-bar suffix from each line', () => {
  rejects(/super-linear repetition/, 16, verticalBarSuffix, {
    run: (text) => /^[\s│]*[├└]──/m.exec(text),
    repeated: [barLine],
  });
  assertBoundedWork(16, verticalBarSuffix, {
    run: (text) => /[├└]──/.exec(text),
    repeated: [barLine],
  });
});

for (const method of ['sticky exec', 'split'] as const) {
  test(`scan work counters: counts the characters inspected by a rejecting ${method}`, () => {
    const scan = (text: string, pattern: RegExp) => {
      if (method === 'split') {
        assert.ok(text.split(pattern).length > 0);
        return;
      }
      const sticky = new RegExp(pattern, 'y');
      for (let i = 0; i < text.length; i++) {
        sticky.lastIndex = i;
        sticky.exec(text);
      }
    };
    rejects(/regexUnits at sizes/, 64, letters, (text) => {
      scan(text, /a+b/);
    });
    assertBoundedWork(64, letters, (text) => {
      scan(text, /b+a/);
    });
  });
}

test('scan work counters: distinguishes early and late rejection of an anchored expression', () => {
  const scan = (text: string, pattern: RegExp) => {
    for (let remaining = text.length; remaining > 0; remaining--) pattern.exec(text);
  };
  rejects(/regexUnits at sizes/, 64, letters, (text) => {
    scan(text, /^a+b/);
  });
  assertBoundedWork(64, letters, (text) => {
    scan(text, /^b/);
  });
});
