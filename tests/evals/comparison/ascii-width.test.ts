import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  checkFencedWidths,
  checkTaskAnswer,
  displayWidth,
  findFencedCodeBlocks,
  inspectFencedWidths,
} from '../../../evals/runner/judge/width.ts';

function block(line: string, fence = '```'): string {
  return `${fence}\n${line}\n${fence}`;
}

test('ASCII fenced-code display width: measures ASCII, wide Unicode, combining marks and emoji', () => {
  assert.equal(displayWidth('plain ascii'), 11);
  assert.equal(displayWidth('名前'), 4);
  assert.equal(displayWidth('e\u0301'), 1);
  assert.equal(displayWidth('🧪'), 2);
  assert.equal(displayWidth('A名B'), 4);
});

test('ASCII fenced-code display width: accepts a line exactly at the 60- and 80-column limits', () => {
  assert.equal(checkFencedWidths(block('x'.repeat(60)), 60).violations.length, 0);
  assert.equal(checkFencedWidths(block('x'.repeat(80)), 80).violations.length, 0);
  assert.equal(checkFencedWidths(block('名'.repeat(30)), 60).violations.length, 0);
  assert.equal(checkFencedWidths(block('名'.repeat(40)), 80).violations.length, 0);
});

test('ASCII fenced-code display width: reports lines over the 60- and 80-column limits', () => {
  const sixty = checkFencedWidths(block('x'.repeat(61)), 60);
  assert.equal(sixty.violations.length, 1);
  const sixtyViolation = sixty.violations[0];
  assert.ok(sixtyViolation);
  assert.equal(sixtyViolation.lineNumber, 2);
  assert.equal(sixtyViolation.width, 61);
  assert.equal(sixtyViolation.maxColumns, 60);

  const eighty = checkFencedWidths(block('名'.repeat(41)), 80);
  assert.equal(eighty.violations.length, 1);
  const eightyViolation = eighty.violations[0];
  assert.ok(eightyViolation);
  assert.equal(eightyViolation.width, 82);
  assert.match(eightyViolation.message, /maximum is 80/u);
});

test('ASCII fenced-code display width: checks every line in multiple blocks and ignores prose and fence lines', () => {
  const markdown = [
    'This prose line is much longer than ten columns and is not checked.',
    '```text',
    '12345678901',
    '```',
    'between blocks',
    '~~~~',
    'ok',
    '12345678901',
    '~~~~',
  ].join('\n');
  const result = checkFencedWidths(markdown, 10);
  assert.equal(result.violations.length, 2);
  assert.deepEqual(
    result.violations.map((violation) => violation.lineNumber),
    [3, 8],
  );
  assert.equal(result.ok, false);
  assert.equal(result.blocks.length, 2);
});

test('ASCII fenced-code display width: supports tilde fences, longer fences and unclosed blocks', () => {
  const blocks = findFencedCodeBlocks(
    ['````', '```', 'not a closer', '````', '~~~', 'still open'].join('\n'),
  );
  assert.equal(blocks.length, 2);
  const closed = blocks[0];
  assert.ok(closed);
  assert.equal(closed.lines.length, 2);
  assert.equal(closed.endLine, 4);
  const unclosed = blocks[1];
  assert.ok(unclosed);
  assert.equal(unclosed.endLine, null);
  assert.equal(unclosed.lines.length, 1);
  const content = unclosed.lines[0];
  assert.ok(content);
  assert.equal(content.text, 'still open');
});

test('ASCII fenced-code display width: checks fenced blocks nested in list items and block quotes', () => {
  const long = 'x'.repeat(100);
  const nestedList = ['- step', '', '    ```text', `    ${long}`, '    ```'].join('\n');
  assert.equal(checkFencedWidths(nestedList, 80).ok, false);

  const quoted = ['> ```text', `> ${long}`, '> ```'].join('\n');
  assert.equal(checkFencedWidths(quoted, 80).ok, false);

  const quotedList = ['> - step', '>', '>     ```text', `>     ${long}`, '>     ```'].join('\n');
  assert.equal(checkFencedWidths(quotedList, 80).ok, false);

  const atBudget = ['> ```text', `> ${'x'.repeat(80)}`, '> ```'].join('\n');
  assert.equal(checkFencedWidths(atBudget, 80).ok, true);
});

test('ASCII fenced-code display width: closes a fenced block when its blockquote ends', () => {
  const blocks = findFencedCodeBlocks(
    ['> ```text', '> inside', 'outside', 'plain', '```', 'later', '```'].join('\n'),
  );
  assert.deepEqual(
    blocks.map(({ startLine, endLine }) => [startLine, endLine]),
    [
      [1, 2],
      [5, 7],
    ],
  );
  const [quoted, plain] = blocks;
  assert.ok(quoted);
  assert.deepEqual(
    quoted.lines.map((line) => line.text),
    ['inside'],
  );
  assert.ok(plain);
  assert.deepEqual(
    plain.lines.map((line) => line.text),
    ['later'],
  );
});

test('ASCII fenced-code display width: ends a nested quoted fence when one quote level closes', () => {
  const blocks = findFencedCodeBlocks(
    ['> > ~~~text', '> > code', '> still quoted', '> > ~~~'].join('\n'),
  );
  assert.deepEqual(
    blocks.map(({ startLine, endLine }) => [startLine, endLine]),
    [
      [1, 2],
      [4, null],
    ],
  );
});

test('ASCII fenced-code display width: parses a long blockquote prefix in linear time (CodeQL js/redos)', () => {
  const hostile = '>' + '\t>'.repeat(40) + '\tx';
  const started = performance.now();
  const blocks = findFencedCodeBlocks(hostile);
  const elapsed = performance.now() - started;
  assert.deepEqual(blocks, []);
  assert.ok(elapsed < 50, `one hostile line took ${elapsed.toFixed(1)} ms`);
});

test('ASCII fenced-code display width: still reads quotes and four-space indentation before a fence', () => {
  const prefix = '>' + '\t>'.repeat(40) + '\t    ';
  const opening = `${prefix}\`\`\`text`;
  const closing = `${prefix}\`\`\``;
  const atBudget = [opening, `${prefix}${'x'.repeat(80)}`, closing].join('\n');
  const overBudget = [opening, `${prefix}${'x'.repeat(81)}`, closing].join('\n');
  assert.equal(checkFencedWidths(atBudget, 80).ok, true);
  assert.equal(checkFencedWidths(overBudget, 80).ok, false);
});

test('ASCII fenced-code display width: uses the associated task budget for an answer', () => {
  assert.equal(
    checkTaskAnswer({ id: 'U01', maxColumns: 60 }, block('x'.repeat(61))).violations.length,
    1,
  );
  assert.equal(
    checkTaskAnswer({ id: 'A01', maxColumns: 80 }, block('x'.repeat(80))).violations.length,
    0,
  );
  const inspection = inspectFencedWidths(block('名前'), 3);
  assert.equal(inspection.ok, false);
  assert.equal(inspection.violations.length, 1);
});
