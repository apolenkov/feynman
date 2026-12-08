// L08 and L09 check the same closed frames, paired by the column of ┌ and └.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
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

describe('L01 corner pairing', () => {
  it('uses the lower box closer once and locates the unclosed upper box', () => {
    const diagram = ['```', '┌───┐', '│ A │', '┌───┐', '│ B │', '└───┘', '```'].join('\n');
    const issues = lint(diagram, { rules: ['L01'] }).issues;
    assert.deepEqual(
      issues.map(({ line, column }) => [line, column]),
      [
        [2, 1],
        [2, 5],
      ],
    );
  });

  it('reports a second closing border and a later open border in public source order', () => {
    const diagram = ['```', '┌─┐', '└─┘', '└─┘', '┌─┐', '```'].join('\n');
    const issues = lint(diagram, { rules: ['L01'] }).issues;
    assert.deepEqual(
      issues.map(({ line, column }) => [line, column]),
      [
        [4, 1],
        [4, 3],
        [5, 1],
        [5, 3],
      ],
    );
  });
});
