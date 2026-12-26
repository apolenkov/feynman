import assert from 'node:assert/strict';
import { test } from 'node:test';

import { autofix } from '../../../lib/lint/autofix.ts';
import { lint } from '../../../lib/lint/index.ts';
import { parse } from '../../../lib/lint/parser.ts';
import { advanceFence, fenceOpening } from '../../../lib/lint/syntax/fences.ts';

const BROKEN = ['┌───┐', '│ a  │', '└───┘'];
const OPTIONS = { processFenced: true, convertL11: true, convertL15: true };

function tagged(open: string, prefix: string, close: string): string {
  return [open, ...BROKEN.map((line) => prefix + line), close, ''].join('\n');
}

function assertProtected(open: string, prefix: string): void {
  const block = tagged(open, prefix, prefix + '~~~');
  const plain = tagged('~~~', '', '~~~');
  const state = fenceOpening(open);
  assert.ok(state);
  assert.equal(advanceFence(state, prefix + '~~~').state.ticks, 0);
  assert.deepEqual(
    parse(block + plain).map((node) => node.startLine),
    [7],
  );
  assert.equal(autofix(block + plain, OPTIONS), block + autofix(plain, OPTIONS));
}

test('a quote inside a list can omit the space after its marker', () => {
  assertProtected('- > ~~~text', '  >');
  assertProtected('12. > > ~~~', '    >>');
  assertProtected('> - > ~~~text', '>   >');
});

test('tabs indent list continuations to the next four-column tab stop', () => {
  assertProtected('-\t~~~text', '\t');
  assertProtected('1.\t~~~text', '    ');
  assertProtected('-\t> ~~~text', '\t>');
  const state = fenceOpening('-\t~~~text');
  assert.ok(state);
  assert.equal(advanceFence(state, '').endedContainer, false);
  assert.equal(advanceFence(state, '   a').endedContainer, true);
  assert.equal(advanceFence(state, '    a').endedContainer, false);
  const start = '-\t~~~text\n';
  const plain = tagged('   ~~~', '', '~~~');
  assert.notEqual(autofix(plain, OPTIONS), plain);
  assert.equal(autofix(start + plain, OPTIONS), start + autofix(plain, OPTIONS));
});

test('a top-level quote ends the list even when quote depth is unchanged', () => {
  const open = '- > ~~~text';
  const state = fenceOpening(open);
  assert.ok(state);
  assert.equal(advanceFence(state, '  > a').endedContainer, false);
  assert.equal(advanceFence(state, '> a').endedContainer, true);
  const quote = BROKEN.map((line) => '> ' + line).join('\n');
  assert.ok(parse(quote).length > 0);
  assert.deepEqual(
    parse(open + '\n' + quote).map((node) => node.startLine),
    [2],
  );
});

test('tagged tilde and container fences keep every byte even inside a list or block quote', () => {
  for (const [open, prefix, close] of [
    ['~~~text', '', '~~~'],
    ['> ```text', '> ', '> ```'],
    ['> > ~~~text', '> > ', '> > ~~~'],
    ['- ```text', '  ', '  ```'],
    ['> - ~~~text', '>   ', '>   ~~~'],
  ] as const) {
    const text = tagged(open, prefix, close);
    assert.equal(autofix(text, OPTIONS), text, open);
    assert.deepEqual(lint(text).issues, [], open);
  }
});

test('tilde fences match their own closer and still fix ordinary untagged diagrams', () => {
  const code = ['~~~~text', '~~~', '```', ...BROKEN, '~~~~', ''].join('\n');
  assert.equal(autofix(code, OPTIONS), code);
  const plain = tagged('~~~', '', '~~~');
  assert.notEqual(autofix(plain, OPTIONS), plain);
  assert.ok(lint(plain).issues.length > 0);
});

test('leaving an unclosed container fence does not swallow a later real diagram', () => {
  for (const start of ['> ```text\n> a\n', '- ~~~text\n  a\n']) {
    const plain = tagged('```', '', '```');
    const text = `${start}\n${plain}`;
    assert.equal(autofix(text, OPTIONS), `${start}\n${autofix(plain, OPTIONS)}`);
    assert.ok(lint(text).issues.length > 0);
  }
});

test('a tilde Mermaid block is recognized by the full-text mix rule', () => {
  const text = '~~~mermaid\ngraph TD\n~~~\n\n[A] --> [B]\n';
  assert.ok(lint(text, { rules: ['L07'] }).issues.some((issue) => issue.rule === 'L07'));
});
