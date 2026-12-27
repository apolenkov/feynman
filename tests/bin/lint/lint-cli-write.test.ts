import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { it, type TestContext } from 'node:test';

import { main } from '../../../bin/feynman-lint.ts';

it('preserves original --fix bytes when writing the staged file fails partially', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'feynman-lint-write-'));
  const previousExitCode = process.exitCode;
  t.after(() => {
    process.exitCode = previousExitCode;
    fs.rmSync(root, { recursive: true, force: true });
  });
  const target = path.join(root, 'diagram.md');
  const original =
    '# title\n\n```\n┌────────────┐\n│ a ... ok   │\n│ b ... wait │\n└────────────┘\n```\n';
  fs.writeFileSync(target, original);
  const errors: string[] = [];
  t.mock.method(fs, 'writeFileSync', (file: number | fs.PathLike) => {
    if (typeof file !== 'number') throw new Error('unexpected direct target write');
    fs.writeSync(file, Buffer.from('partial staged bytes'));
    throw new Error('ENOSPC simulated partial write');
  });
  t.mock.method(process.stderr, 'write', (chunk: unknown) => {
    errors.push(String(chunk));
    return true;
  });
  main(['--fix', target]);
  assert.equal(process.exitCode, 2);
  assert.equal(fs.readFileSync(target, 'utf8'), original);
  assert.match(errors.join(''), /cannot write/);
  assert.match(errors.join(''), /ENOSPC simulated partial write/);
  assert.deepEqual(fs.readdirSync(root), ['diagram.md']);
});

function literalFrame(rows: readonly string[], indent = ''): string {
  const width = Math.max(...rows.map((row) => row.length));
  const border = '─'.repeat(width + 2);
  return [
    `${indent}┌${border}┐`,
    ...rows.map((row) => `${indent}│ ${row.padEnd(width)} │`),
    `${indent}└${border}┘`,
    '',
  ].join('\n');
}

function fixFixture(t: TestContext) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'feynman-literal-frame-'));
  const previousExitCode = process.exitCode;
  t.after(() => {
    process.exitCode = previousExitCode;
    fs.rmSync(root, { recursive: true, force: true });
  });
  const errors: string[] = [];
  t.mock.method(process.stderr, 'write', (chunk: unknown) => {
    errors.push(String(chunk));
    return true;
  });
  const write = (name: string, contents: string): string => {
    const target = path.join(root, name);
    fs.writeFileSync(target, contents);
    return target;
  };
  const fix = (...files: readonly string[]) => {
    const start = errors.length;
    main(['--fix', ...files]);
    return { status: process.exitCode, diagnostic: errors.slice(start).join('') };
  };
  return { write, fix };
}

type FixResult = ReturnType<ReturnType<typeof fixFixture>['fix']>;

function assertRefused(
  result: FixResult,
  target: string,
  { original, frameLine, reason }: { original: string; frameLine: number; reason: RegExp },
): void {
  assert.equal(result.status, 2);
  assert.deepEqual(fs.readFileSync(target), Buffer.from(original));
  assert.ok(result.diagnostic.includes(target), result.diagnostic);
  assert.match(result.diagnostic, new RegExp(`(?:line\\s+${frameLine}\\b|:${frameLine}\\b)`, 'iu'));
  assert.match(result.diagnostic, reason);
}

const HTML_REASON = /html|tag/iu;
const HEADING_REASON = /heading/iu;
const THEMATIC_REASON = /thematic|horizontal rule/iu;
const DANGEROUS_FRAMES = [
  { name: 'mixed spacing', rows: ['> * **', 'text'], reason: THEMATIC_REASON },
  { name: 'quoted spaced rule', rows: ['> * * *', 'text'], reason: THEMATIC_REASON },
  { name: 'nested HTML', rows: ['> 1. - <h1>', 'text'], reason: HTML_REASON },
  { name: 'closing tag', rows: ['</div>', 'text'], reason: HTML_REASON },
  { name: 'self closing tag', rows: ['<hr/>', 'text'], reason: HTML_REASON },
  { name: 'quoted reference', rows: ['> [id]:', '> https://example.com'], reason: /definition/iu },
  { name: 'arrow heading', rows: ['# Flow', 'client → api'], reason: HEADING_REASON },
  { name: 'single heading', rows: ['# Title'], reason: HEADING_REASON },
  {
    name: 'status heading',
    rows: ['# Tests', 'unit ✓ pass', 'deploy → prod'],
    reason: HEADING_REASON,
  },
  { name: 'quoted heading', rows: ['> # Quote'], reason: HEADING_REASON },
  { name: 'nested heading', rows: ['> 1. - > # Quote'], reason: HEADING_REASON },
  { name: 'arrow break', rows: ['a → b', '***', 'b → c'], reason: THEMATIC_REASON },
  { name: 'Setext heading', rows: ['Title', '=====', 'text'], reason: HEADING_REASON },
  { name: 'short underline', rows: ['Title', '--'], reason: HEADING_REASON },
  { name: 'reference', rows: ['[id]: https://example.com', 'text'], reason: /definition/iu },
  {
    name: 'nonbreaking space in destination',
    rows: ['[WARN]: disk\u00a0full', 'next line'],
    reason: /definition/iu,
  },
  {
    name: 'GitHub footnote',
    rows: ['[^1]: see the appendix', 'next line'],
    reason: /definition/iu,
  },
  {
    name: 'nonbreaking space in footnote label',
    rows: ['[^a\u00a0b]: see the appendix', 'next line'],
    reason: /definition/iu,
  },
  {
    name: 'reference with a single-word destination',
    rows: ['[name]: address', 'text'],
    reason: /definition/iu,
  },
  {
    name: 'warning label with an actual destination',
    rows: ['[WARN]: address', 'text'],
    reason: /definition/iu,
  },
  {
    name: 'reference with a title',
    rows: ['[name]: address "title words"', 'text'],
    reason: /definition/iu,
  },
  {
    name: 'reference with an angle destination',
    rows: ['[name]: <some path>', 'text'],
    reason: /definition/iu,
  },
  { name: 'pipe table', rows: ['a | b', '--- | ---'], reason: /table/iu },
  { name: 'custom tag', rows: ['<my-tag>', 'text'], reason: HTML_REASON },
  { name: 'inline tag alone', rows: ['<span>', 'text'], reason: HTML_REASON },
  { name: 'image tag', rows: ['<img src="x">', 'text'], reason: HTML_REASON },
  { name: 'div', rows: ['<div>', 'hello', '</div>'], reason: HTML_REASON },
  { name: 'details', rows: ['<details>', 'hello', '</details>'], reason: HTML_REASON },
  { name: 'table', rows: ['<table>', 'hello', '</table>'], reason: HTML_REASON },
  {
    name: 'case and attributes in indented HTML',
    rows: ['<DIV class="example">', 'hello', '</DIV>'],
    indent: '   ',
    reason: HTML_REASON,
  },
  { name: 'ATX heading', rows: ['# Example', 'hello'], reason: HEADING_REASON },
  { name: 'thematic break', rows: ['---', 'hello'], reason: THEMATIC_REASON },
  { name: 'spaced thematic break', rows: ['* * *', 'hello'], reason: THEMATIC_REASON },
  { name: 'heading and thematic break', rows: ['# Example', '---'], reason: HEADING_REASON },
];

for (const { name, rows, indent, reason } of DANGEROUS_FRAMES) {
  it(`refuses to turn a literal frame into ${name}`, (t) => {
    const { write, fix } = fixFixture(t);
    const original = literalFrame(rows, indent);
    const target = write('diagram.md', original);
    assertRefused(fix(target), target, { original, frameLine: 1, reason });
    assertRefused(fix(target), target, { original, frameLine: 1, reason });
  });
}

it('refuses the entire file when a later frame would create a heading', (t) => {
  const { write, fix } = fixFixture(t);
  const original = `${literalFrame(['hello', 'world'])}\n${literalFrame(['# Example', 'hello'])}`;
  const target = write('diagram.md', original);
  assertRefused(fix(target), target, { original, frameLine: 6, reason: HEADING_REASON });
  assertRefused(fix(target), target, { original, frameLine: 6, reason: HEADING_REASON });
});

it('still fixes another Markdown file in the same invocation', (t) => {
  const { write, fix } = fixFixture(t);
  const original = literalFrame(['<details>', 'hello', '</details>']);
  const blocked = write('literal.md', original);
  const safe = write('plain.md', literalFrame(['hello', 'world']));
  assertRefused(fix(blocked, safe), blocked, { original, frameLine: 1, reason: HTML_REASON });
  assert.equal(fs.readFileSync(safe, 'utf8'), 'hello\nworld\n');
});

const PLAIN_FENCE = `\`\`\`\n${literalFrame(['<details>', 'hello', '</details>', '# Example', '---'])}\`\`\`\n`;
const TAGGED_FENCE = `\`\`\`md\n${literalFrame(['<details>', 'hello', '</details>'])}\`\`\`\n`;
const SAFE_FRAMES = [
  {
    name: 'literal warning with prose after its label',
    input: literalFrame(['[WARN]: disk is full', 'Check the quota']),
    output: '[WARN]: disk is full\nCheck the quota\n',
  },
  {
    name: 'other literal label with prose',
    input: literalFrame(['[Info]: path is missing', 'Check the location']),
    output: '[Info]: path is missing\nCheck the location\n',
  },
  {
    name: 'prose after an existing heading',
    input: `# Existing heading\n\n${literalFrame(['hello', 'world'])}`,
    output: '# Existing heading\n\nhello\nworld\n',
  },
  {
    name: 'ordinary bullet list',
    input: literalFrame(['- first', '- second']),
    output: '- first\n- second\n',
  },
  {
    name: 'literal markers inside a plain fence',
    input: PLAIN_FENCE,
    output: '```\n<details>\nhello\n</details>\n# Example\n---\n```\n',
  },
  { name: 'language-tagged code', input: TAGGED_FENCE, output: TAGGED_FENCE },
  {
    name: 'incomplete tag and non-heading prose',
    input: literalFrame(['<dividend text', '#Example']),
    output: '<dividend text\n#Example\n',
  },
];

for (const { name, input, output } of SAFE_FRAMES) {
  it(`keeps the existing autofix for ${name}`, (t) => {
    const { write, fix } = fixFixture(t);
    const target = write('diagram.md', input);
    assert.equal(fix(target).status, 0);
    assert.equal(fs.readFileSync(target, 'utf8'), output);
  });
}

for (const prefix of ['- outer\n  - inner\n', '10. item\n']) {
  for (const row of ['# Install', '---']) {
    it(`protects ${row} under ${prefix.trim()}`, (t) => {
      const { write, fix } = fixFixture(t);
      const original = prefix + literalFrame([row, 'client → api'], '    ');
      const target = write('diagram.md', original);
      assertRefused(fix(target), target, {
        original,
        frameLine: prefix.split('\n').length,
        reason: row === '---' ? THEMATIC_REASON : HEADING_REASON,
      });
    });
  }
}

for (const [title, first] of [
  ['Plan', '==='],
  ['# Plan', 'hello'],
] as const) {
  it(`protects a heading from the top border ${title} with CRLF`, (t) => {
    const { write, fix } = fixFixture(t);
    const original = literalFrame([first, 'world'])
      .replace(/^┌.*┐/u, `┌─ ${title} ─┐`)
      .replaceAll('\n', '\r\n');
    const target = write('diagram.md', original);
    assertRefused(fix(target), target, { original, frameLine: 1, reason: HEADING_REASON });
  });
}

it('locates a table whose delimiter follows the frame', (t) => {
  const { write, fix } = fixFixture(t);
  const original = literalFrame(['hello', 'a | b']) + '--- | ---\n';
  const target = write('diagram.md', original);
  assertRefused(fix(target), target, { original, frameLine: 1, reason: /table/iu });
});
