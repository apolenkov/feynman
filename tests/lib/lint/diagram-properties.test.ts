import assert from 'node:assert/strict';
import { it } from 'node:test';

import * as fc from 'fast-check';

import { autofix } from '../../../lib/lint/autofix.ts';
import { lint } from '../../../lib/lint/index.ts';
import { parse } from '../../../lib/lint/parser.ts';
import { flowArrowIndex, hasExactlyOneArrow } from '../../../lib/lint/syntax/arrows.ts';
import { boxes } from '../../../lib/lint/syntax/boxes.ts';
import { visualWidth } from '../../../lib/lint/width.ts';
import { assertBoundedWork } from '../../helpers/scan-work.ts';

const CONVERSION_MODES = [false, true].flatMap((convertL11) =>
  [false, true].map((convertL15) => Object.freeze({ processFenced: true, convertL11, convertL15 })),
);

function buildUnicodeFrame(script: string, scriptIndex: number, count: number) {
  const labels = Array.from(
    { length: count },
    (_, index) => `${script}_${String(count)}_${String(index)}`,
  );
  const title = `${script} status`;
  const width = Math.max(Math.max(...labels.map(visualWidth)) + 2, visualWidth(title) + 4);
  const indent = ' '.repeat(scriptIndex % 3);
  const rows = labels.map(
    (label) => `${indent}│ ${label}${' '.repeat(width - visualWidth(label) - 1)}│`,
  );
  const frame = [
    `${indent}┌─ ${title} ${'─'.repeat(width - visualWidth(title) - 3)}┐`,
    ...rows,
    `${indent}└${'─'.repeat(width)}┘`,
  ].join('\n');
  return { labels, title, indent, rows, frame };
}

function assertFrameConversionPreserves(
  built: ReturnType<typeof buildUnicodeFrame>,
  options: (typeof CONVERSION_MODES)[number],
): void {
  const input = `Before\n\n\`\`\`text\n${built.frame}\n\`\`\`\n\nAfter`;
  const fixed = autofix(input, options);
  assert.equal(autofix(fixed, options), fixed, `conversion must converge: ${input}`);
  for (const label of built.labels) assert.ok(fixed.includes(label), `lost label ${label}`);
  assert.ok(fixed.includes(built.title), `lost title ${built.title}`);
  assert.ok(fixed.startsWith('Before\n\n') && fixed.endsWith('\n\nAfter'));
  const damaged = built.frame.replace(
    built.rows[0] ?? '',
    `${built.indent}${built.labels[0] ?? ''}`,
  );
  const preserved = autofix(damaged, options);
  assert.ok(preserved.includes(built.title), `damaged frame lost title ${built.title}`);
  for (const label of built.labels)
    assert.ok(preserved.includes(label), `damaged frame lost ${label}`);
}

function assertScriptFramesConverge(script: string, scriptIndex: number): void {
  for (let count = 1; count <= 8; count++) {
    const built = buildUnicodeFrame(script, scriptIndex, count);
    assert.deepEqual(lint(built.frame, { rules: ['L08', 'L09'] }).issues, [], built.frame);
    assert.equal(autofix(built.frame), built.frame, 'valid frame alignment must be stable');
    for (const options of CONVERSION_MODES) assertFrameConversionPreserves(built, options);
  }
}

it('preserves generated Unicode labels and converges across frame conversion modes', () => {
  const scripts = ['Latin', 'Кириллица', '漢字', 'e\u0301', '🧭'];
  for (const [scriptIndex, script] of scripts.entries()) {
    assertScriptFramesConverge(script, scriptIndex);
  }
  assert.equal(scripts.length, 5);
});

it('preserves compact titles and complete generated status payloads', () => {
  const payloads = [
    '✓ built successfully',
    '✗ failed after retry',
    '◐ still processing items',
    '⌛ waiting for deployment',
    '← готов к запуску',
    '→ deploy next stage',
  ];
  for (const [index, payload] of payloads.entries()) {
    const title = `Deploy_${String(index)}`;
    const input = `┌─${title}┐\n│ service_${String(index)} ${payload} │\n└────────────────────┘`;
    const options = Object.freeze({ processFenced: true, convertL11: true, convertL15: true });
    const fixed = autofix(input, options);
    for (const token of [title, `service_${String(index)}`, payload])
      assert.ok(fixed.includes(token), `lost ${token}: ${fixed}`);
    assert.equal(autofix(fixed, options), fixed);
  }
});

it('aligns a narrow compact title once and satisfies frame rules', () => {
  const input = '┌─Deploy┐\n│ x │\n└───────┘';
  const fixed = autofix(input);
  assert.ok(fixed.includes('Deploy'));
  assert.equal(autofix(fixed), fixed);
  assert.deepEqual(lint(fixed, { rules: ['L01', 'L08', 'L09'] }).issues, []);
});

const propertyOptions = { seed: 20261123, numRuns: 100 };

interface GeneratedArrowRow {
  readonly text: string;
  readonly token: string;
  readonly fixed: boolean;
  readonly left: string;
  readonly padding: number;
  readonly label: string;
}

const ARROW_TOKEN = fc.constantFrom('-->', '→', '──>', '─→', '──→', '───>', '--->');
const ARROW_LABEL = fc.constantFrom('alpha', 'β', '漢字', '🧭');

function movableArrowRowArbitrary(): fc.Arbitrary<GeneratedArrowRow> {
  return fc
    .record({
      left: fc.constantFrom('x', '漢', '🧭'),
      padding: fc.integer({ min: 0, max: 2 }),
      token: ARROW_TOKEN,
      label: ARROW_LABEL,
    })
    .map(({ left, padding, token, label }) => ({
      text: `[${left}]${' '.repeat(padding)}${token} [${label}]`,
      token,
      fixed: false,
      left,
      padding,
      label,
    }));
}

function arrowRowArbitrary(): fc.Arbitrary<GeneratedArrowRow> {
  const anchored = fc
    .record({
      indent: fc.integer({ min: 2, max: 6 }),
      branch: fc.constantFrom('', '├', '└', '╰'),
      token: ARROW_TOKEN,
      label: ARROW_LABEL,
    })
    .map(({ indent, branch, token, label }) => ({
      text: `${' '.repeat(indent - branch.length)}${branch}${token} [${label}]`,
      token,
      fixed: true,
      left: '',
      padding: 0,
      label,
    }));
  return fc.oneof(
    { weight: 3, arbitrary: movableArrowRowArbitrary() },
    { weight: 1, arbitrary: anchored },
  );
}

function headColumn(line: string, token: string): number {
  return visualWidth(line.slice(0, line.indexOf(token) + token.length));
}

function assertRowUnchangedOrPadded(
  row: GeneratedArrowRow,
  line: string | undefined,
  changed: boolean,
): void {
  if (row.fixed) assert.equal(line, row.text);
  else if (changed)
    assert.equal(line?.replace(/ +/gu, ' '), `[${row.left}] ${row.token} [${row.label}]`);
}

function assertColumnPairPreserved(
  before: readonly number[],
  after: readonly number[],
  i: number,
): void {
  for (let j = i + 1; j < before.length; j++) {
    if (before[i] === before[j]) assert.equal(after[i], after[j]);
  }
}

function assertSharedHeadColumnsPreserved(
  before: readonly number[],
  after: readonly number[],
): void {
  for (let i = 0; i < before.length; i++) assertColumnPairPreserved(before, after, i);
}

function assertArrowAlignmentProperty(rows: readonly GeneratedArrowRow[]): void {
  const input = rows.map((r) => r.text).join('\n');
  const fixed = autofix(input);
  assert.equal(autofix(fixed), fixed);
  assert.deepEqual(
    parse(fixed).map((node) => node.content),
    [fixed],
  );
  const lines = fixed.split('\n');
  const before = rows.map((r) => headColumn(r.text, r.token));
  const after = lines.map((line, k) => headColumn(line, rows[k]?.token ?? ''));
  rows.forEach((r, k) => {
    assertRowUnchangedOrPadded(r, lines[k], fixed !== input);
  });
  assertSharedHeadColumnsPreserved(before, after);
  const near = Math.max(...before) - Math.min(...before) <= 3;
  const allMovable = rows.every((r) => !r.fixed);
  if (near && allMovable) assert.equal(new Set(after).size, 1);
  if (fixed === input) return;
  assert.ok(near);
  assert.equal(new Set(after).size, 1);
  if (allMovable) assert.ok(lines.some((line, k) => line.includes(`] ${rows[k]?.token ?? ''}`)));
}

it('parses generated arrow rows and aligns them idempotently without changing labels', async () => {
  await fc.assert(
    fc.property(fc.array(arrowRowArbitrary(), { minLength: 2, maxLength: 6 }), (rows) => {
      assertArrowAlignmentProperty(rows);
    }),
    propertyOptions,
  );
  assert.equal(propertyOptions.numRuns, 100);
});

// An arrow starts at its shaft: `──→` at its first `─`, `--->` at its first `-`.
function referenceArrowOffsets(line: string): number[] {
  return [...line.matchAll(/─+→|─{2,}>|-{2,}>|→/gu)].map((match) => match.index);
}

it('matches nonempty boxes and complete arrow tokens in generated rows', async () => {
  const token = fc.constantFrom('->', '─>', '─→', '──>', '-->', '→');
  const piece = fc.oneof(
    token,
    token.map((arrow) => `[漢${arrow}]`),
    fc.tuple(fc.constantFrom('─', '──', '-', '--'), token).map(([shaft, arrow]) => shaft + arrow),
    fc.constantFrom('[]', '[', ']', '[[x]', '[unclosed', '🧭', '─', '-'),
  );
  await fc.assert(
    fc.property(fc.array(piece, { minLength: 1, maxLength: 16 }), (pieces) => {
      const line = pieces.join('');
      const arrows = referenceArrowOffsets(line);
      assert.equal(flowArrowIndex(line), arrows[0] ?? -1);
      assert.equal(hasExactlyOneArrow(line), arrows.length === 1);
      const labels = [...line.matchAll(/\[[^\]]+\]/g)];
      assert.deepEqual(
        [...boxes(line)],
        labels.map((m) => ({ start: m.index, end: m.index + m[0].length })),
      );
    }),
    propertyOptions,
  );
});

it('requires two nonempty boxes to classify an arrowless box row', () => {
  for (const line of ['[single]', '[] [single]', '[[nested]', '[unfinished']) {
    assert.deepEqual(parse(line), []);
    assert.deepEqual(
      parse(`\`\`\`
${line}
\`\`\``),
      [],
    );
  }
});

// Enumerate all pairs of nonempty labels (including nested openings) and
// inspect only the intervening substring. Generated inputs are deliberately short.
function referenceAsciiFlow(text: string): boolean {
  const labels = [...text.matchAll(/(?=(\[[^\]]+\]))/g)];
  return labels.some((left) => {
    const end = left.index + (left[1]?.length ?? 0);
    return labels.some((right) => {
      const gap = text.slice(end, right.index);
      return gap.includes('-->') && !/[\n\r\u2028\u2029]/.test(gap);
    });
  });
}

it('classifies generated ASCII flows beside a Mermaid fence', async () => {
  const label = fc.constantFrom('a', 'some text', '漢字', 'x[y', 'a\nb');
  const box = fc.oneof(
    { weight: 6, arbitrary: label.map((text) => `[${text}]`) },
    { weight: 1, arbitrary: label.map((text) => `[${text}`) },
    { weight: 1, arbitrary: fc.constant('[]') },
  );
  const arrow = fc.oneof(
    { weight: 3, arbitrary: fc.constant('-->') },
    { weight: 2, arbitrary: fc.constantFrom('->', '→', '──>', '─→', '─>', '-', '>') },
  );
  const gap = fc.oneof(
    { weight: 3, arbitrary: fc.constantFrom('', ' ', ' extra ') },
    { weight: 1, arbitrary: fc.constantFrom('\n', '\r', '\u2028', '\u2029') },
  );
  await fc.assert(
    fc.property(fc.tuple(box, gap, arrow, gap, box), ([left, before, token, after, right]) => {
      const row = left + before + token + after + right;
      const hasDiagramGlyph = token.includes('─') || token.includes('→');
      assert.equal(
        lint('```mermaid\n```\n' + row, { rules: ['L07'] }).issues.length,
        Number(hasDiagramGlyph || referenceAsciiFlow(row)),
        JSON.stringify(row),
      );
    }),
    { ...propertyOptions, numRuns: 1000 },
  );
});

it('preserves multiline labels and same-line arrow gaps in mermaid mix detection', () => {
  for (const [row, mixed] of [
    ['[a\nb] --> [c\nd]', true],
    ['[a] [nested --> [b]', true],
    ['[a]\n--> [b]', false],
    ['[a] -->\u2028[b]', false],
    ['[a]\r--> [b]', false],
    ['[a] -->\u2029[b]', false],
    ['[a] --> [b', false],
    ['[a] -> [b]', false],
    ['[a] → [b]', true],
    ['[] --> [b]', false],
    ['[a] --> []', false],
  ] as const) {
    const input = `\`\`\`mermaid
\`\`\`
${row}`;
    assert.equal(lint(input, { rules: ['L07'] }).issues.length, Number(mixed), row);
  }
});

it('bounds scanning for long unfinished labels', () => {
  for (const [fence, prefix, nodeCount] of [
    ['', '', 0],
    ['', '[a] --> [b]\n', 1],
    ['mermaid', '', 0],
  ] as const) {
    const input = (n: number) => `\`\`\`${fence}\n${prefix}${'['.repeat(n)}\n\`\`\``;
    const long = input(100_000);
    assert.equal(parse(long).length, nodeCount);
    assert.deepEqual(lint(long).issues, []);
    const fix = (text: string) => autofix(text, { processFenced: true });
    assert.equal(fix(long), long);
    for (const run of [parse, lint, fix])
      assertBoundedWork(25_000, input, { run, repeated: ['['] });
  }
});
