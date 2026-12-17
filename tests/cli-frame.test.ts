// Console banners must be closed frames: equal terminal width on every row and
// no lint findings in a fenced block other than the economy advisories L11, L12
// and L15, which flag any frame of key: value rows.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';

import { renderFrame } from '../bin/cli/frame.ts';
import { visualWidth } from '../lib/lint/width.ts';
import { assertRecord, assertUnknownArray, parseJsonObject } from './helpers/assertions.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const CLI = path.join(ROOT, 'bin', 'feynman.ts');

function runCli(home: string, args: readonly string[]): string {
  const result = spawnSync(process.execPath, [CLI, ...args], {
    cwd: ROOT,
    encoding: 'utf8',
    env: { ...process.env, HOME: home, NO_COLOR: '1' },
  });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
}

function bannerLines(output: string): readonly string[] {
  const lines = output.split('\n');
  const start = lines.findIndex((line) => line.startsWith('┌'));
  const end = lines.findIndex((line) => line.startsWith('└'));
  assert.ok(start >= 0 && end > start, `no frame in output: ${output}`);
  return lines.slice(start, end + 1);
}

function assertClosed(lines: readonly string[]): void {
  const widths = new Set(lines.map((line) => visualWidth(line)));
  assert.equal(widths.size, 1, `frame rows differ in width: ${[...widths].join(', ')}`);
  const body = lines.slice(1, -1);
  assert.ok(body.length > 0);
  for (const row of body) assert.ok(row.startsWith('│') && row.endsWith('│'), row);
  assert.equal(lines[0]?.endsWith('┐'), true);
  assert.equal(lines.at(-1)?.endsWith('┘'), true);
}

// Frames of key/value rows always draw the economy advisories L11, L12 and L15
// (they recommend plain text). Every other rule, including box closure and
// frame width, must stay silent.
const ECONOMY_RULES = new Set(['L11', 'L12', 'L15']);

function lintFrame(dir: string, name: string, lines: readonly string[]): void {
  const file = path.join(dir, `${name}.md`);
  fs.writeFileSync(file, ['```', ...lines, '```', ''].join('\n'));
  const result = spawnSync(process.execPath, [CLI, 'lint', '--json', file], {
    cwd: ROOT,
    encoding: 'utf8',
    env: { ...process.env, HOME: dir, NO_COLOR: '1' },
  });
  assert.equal(result.status, 0, `${name}: ${result.stdout}${result.stderr}`);
  const report = parseJsonObject(result.stdout);
  const issues = report['issues'];
  assertUnknownArray(issues);
  const rules = issues.map((entry) => {
    assertRecord(entry);
    return entry['rule'];
  });
  assert.deepEqual(
    rules.filter((rule) => !ECONOMY_RULES.has(String(rule))),
    [],
    `${name}: geometry findings in ${result.stdout}`,
  );
}

describe('renderFrame', () => {
  it('closes every row at the width of the longest row', () => {
    const lines = renderFrame(
      't',
      ['a', 'a much longer row than the minimum width allows here!!'],
      10,
    );
    assertClosed(lines);
    assert.equal(
      visualWidth(lines[0]),
      2 + 2 + visualWidth('a much longer row than the minimum width allows here!!'),
    );
  });

  it('honours wide characters and ANSI sequences', () => {
    const lines = renderFrame('wide', ['日本語 text', '\x1b[32mgreen\x1b[0m'], 8);
    assertClosed(lines);
  });

  it('widens the frame for a long title and keeps the minimum width', () => {
    assertClosed(renderFrame('a very long title for a tiny frame', ['x'], 4));
    assert.equal(visualWidth(renderFrame('t', ['x'], 40)[0]), 42);
  });
});

describe('CLI banners', { concurrency: false }, () => {
  it('prints install, doctor and bootstrap banners as closed frames without geometry findings', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'feynman-frame-'));
    try {
      const home = path.join(dir, 'home');
      fs.mkdirSync(home);
      const banners = {
        install: runCli(home, ['install']),
        doctor: runCli(home, ['doctor']),
        bootstrap: runCli(home, ['bootstrap', '--out', path.join(dir, 'bundle')]),
      };
      for (const [name, output] of Object.entries(banners)) {
        const lines = bannerLines(output);
        assertClosed(lines);
        lintFrame(dir, name, lines);
      }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('examples list', () => {
  it('prints each entry as "  <title> — <question>" exactly once', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'feynman-examples-'));
    try {
      const output = runCli(dir, ['examples']);
      assert.doesNotMatch(output, /—\s+—/);
      const examples = path.join(ROOT, 'examples');
      for (const name of fs.readdirSync(examples).filter((entry) => entry.endsWith('.md'))) {
        const content = fs.readFileSync(path.join(examples, name), 'utf8');
        const title = /^#\s*(.+)$/m.exec(content)?.[1]?.trim() ?? name;
        const question = /^> (.*)$/m.exec(content)?.[1]?.trim() ?? '';
        const expected = question === '' ? `  ${title}` : `  ${title} — ${question}`;
        assert.ok(output.split('\n').includes(expected), `missing line: ${expected}`);
      }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
