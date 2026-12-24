import assert from 'node:assert/strict';
import { test } from 'node:test';

import { lint } from '../../../../lib/lint/index.ts';
import { isWide, visualWidth } from '../../../../lib/lint/width.ts';

const codePoint = (character: string): string =>
  (character.codePointAt(0) ?? 0).toString(16).toUpperCase();
const fenced = (content: string): string => `\`\`\`\n${content}\n\`\`\``;

// One or more characters from each distinct range the old table skipped.
const wide = [
  ['\u231b', 'HOURGLASS (the linter status marker)'],
  ['\u231a', 'WATCH'],
  ['\u23e9', 'BLACK RIGHT-POINTING DOUBLE TRIANGLE'],
  ['\u2614', 'UMBRELLA WITH RAIN DROPS'],
  ['\u2705', 'WHITE HEAVY CHECK MARK'],
  ['\u274c', 'CROSS MARK'],
  ['\u2b50', 'WHITE MEDIUM STAR'],
  ['\u{1f680}', 'ROCKET (Transport and Map Symbols)'],
  ['\u{1fa80}', 'YO-YO (Symbols and Pictographs Extended-A)'],
] as const;

for (const [character, name] of wide) {
  test(`visualWidth: East_Asian_Width=W/F symbols outside the CJK blocks: counts U+${codePoint(character)} ${name} as two columns`, () => {
    assert.equal(isWide(character.codePointAt(0) ?? 0), true);
    assert.equal(visualWidth(character), 2);
    assert.equal(visualWidth(`a${character}b`), 4);
  });
}

test('visualWidth: East_Asian_Width=W/F symbols outside the CJK blocks: keeps ASCII, Cyrillic, box drawing and arrows at one column', () => {
  for (const character of [
    'a',
    'Z',
    ' ',
    'ж',
    'Я',
    '┌',
    '─',
    '┐',
    '│',
    '└',
    '┘',
    '├',
    '←',
    '→',
    '✓',
    '◐',
  ]) {
    assert.equal(visualWidth(character), 1, `U+${codePoint(character)}`);
  }
});

test('visualWidth: East_Asian_Width=W/F symbols outside the CJK blocks: keeps the ambiguous-width box drawing and arrows narrow in a sentence', () => {
  assert.equal(visualWidth('┌─┐ ← привет'), 12);
});

test('visualWidth: East_Asian_Width=W/F symbols outside the CJK blocks: still counts the previously covered CJK and emoji ranges as two columns', () => {
  for (const character of ['漢', 'か', '한', '\u{1f600}', '\u{1f9e0}', '\uff21']) {
    assert.equal(visualWidth(character), 2, `U+${codePoint(character)}`);
  }
});

test('L01 and L08 with a wide status marker inside a frame: accepts a frame whose row is aligned by display width around the hourglass', () => {
  // Top border is 9 columns; the row is 1+1+2+1+2+1+1 = 9 once the hourglass takes two.
  const input = fenced('┌───────┐\n│ \u231b ok │\n└───────┘');
  const result = lint(input, { rules: ['L01', 'L08'] });
  assert.deepEqual(
    result.issues.map(({ rule }) => rule),
    [],
  );
});

test('L01 and L08 with a wide status marker inside a frame: still reports a frame that is one column short after the hourglass is counted', () => {
  const input = fenced('┌───────┐\n│ \u231b ok│\n└───────┘');
  const result = lint(input, { rules: ['L01', 'L08'] });
  assert.ok(result.issues.length > 0);
});

test('visualWidth: variation selectors: counts an emoji with the emoji-presentation selector U+FE0F as two columns', () => {
  for (const character of ['\u2705', '\u231b', '\u2b50', '\u{1f680}']) {
    assert.equal(visualWidth(`${character}\ufe0f`), 2);
  }
});

test('visualWidth: variation selectors: widens a narrow base followed by U+FE0F to two columns', () => {
  for (const character of ['\u26a0', '\u2764', '\u2714', '\u2600', '\u27a1']) {
    assert.equal(visualWidth(`${character}\ufe0f`), 2);
    assert.equal(visualWidth(`${character}\ufe0f\ufe0f`), 2);
  }
  assert.equal(visualWidth('\ufe0f'), 0);
});

test('visualWidth: variation selectors: keeps a level frame with a narrow emoji base free of L08 and L09', () => {
  const frame = ['┌────────┐', '│ \u26a0\ufe0f ok  │', '└────────┘'].join('\n');
  const codes = lint(fenced(frame)).issues.map((issue) => issue.rule);
  assert.equal(codes.includes('L08'), false);
  assert.equal(codes.includes('L09'), false);
});

test('visualWidth: variation selectors: counts a keycap emoji as two columns', () => {
  for (const keycap of ['1\ufe0f\u20e3', '#\ufe0f\u20e3', '*\ufe0f\u20e3']) {
    assert.equal(visualWidth(keycap), 2);
  }
});

test('visualWidth: variation selectors: counts the text-presentation selector U+FE0E as zero columns', () => {
  assert.equal(visualWidth('\u2192\ufe0e'), 1);
});

test('isWide: the Unicode 17 wide-range table: covers the first and the last added range', () => {
  for (const code of [0x231a, 0x231b, 0x1faef, 0x1faf8]) assert.equal(isWide(code), true);
  for (const code of [0x2319, 0x231c, 0x1faf9]) assert.equal(isWide(code), false);
});
