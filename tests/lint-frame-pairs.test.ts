// L08 and L09 check the same closed frames, paired by the column of ┌ and └.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { lint } from '../lib/lint/index.ts';

describe('L08 frame pairs', () => {
  it('ignores frame characters named in prose', () => {
    const md = [
      '- A `┌─…─┐` frame wastes characters on borders',
      '  unless it holds a tree (`├──`/`└──`) or a table with three `│` marks on one row.',
    ].join('\n');
    assert.deepEqual(lint(md, { rules: ['L08', 'L09'] }).issues, []);
  });

  it('leaves an unclosed frame to L01', () => {
    const md = '```\n┌─ Status ─┐\n│  wider row  │\n```';
    const rules = lint(md, { rules: ['L01', 'L08', 'L09'] }).issues.map((i) => i.rule);
    assert.ok(rules.includes('L01'));
    assert.deepEqual(
      rules.filter((rule) => rule !== 'L01'),
      [],
    );
  });

  it('checks a row after a nested frame against the outer frame', () => {
    const md = [
      '```',
      '┌──────────────┐',
      '│ outer        │',
      '│ ┌────┐       │',
      '│ │ in │       │',
      '│ └────┘       │',
      '│ wide row past it │',
      '└──────────────┘',
      '```',
    ].join('\n');
    const l08 = lint(md, { rules: ['L08'] }).issues;
    assert.deepEqual(
      l08.map((i) => [i.line, i.message]),
      [[7, 'Frame row width 20 differs from frame header width 16 (line 2)']],
    );
  });
});
