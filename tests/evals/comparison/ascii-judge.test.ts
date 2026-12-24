import assert from 'node:assert/strict';
import test from 'node:test';

import { outcome } from '../../../evals/runner/judge/core.ts';
import { deterministicOrder, mentionsFeynmanSkill } from '../../../evals/runner/judge/packets.ts';

const score = (
  options: Partial<{
    readonly facts: Readonly<Record<string, 'present' | 'missing' | 'wrong'>>;
    readonly unsupportedAdditions: readonly string[];
    readonly finalAnswerCorrect: boolean | null;
    readonly instructionViolations: readonly string[];
    readonly comprehension: 0 | 1 | 2;
    readonly readability: 0 | 1 | 2;
  }> = {},
) => ({
  facts: { F1: 'present' as const },
  unsupportedAdditions: [],
  finalAnswerCorrect: null,
  instructionViolations: [],
  comprehension: 1 as const,
  readability: 1 as const,
  ...options,
});

test('seeded answer order is repeatable and varies by task', () => {
  assert.deepEqual(
    deterministicOrder('frozen-seed', 'U01'),
    deterministicOrder('frozen-seed', 'U01'),
  );
  assert.notDeepEqual(
    deterministicOrder('frozen-seed', 'U01'),
    deterministicOrder('frozen-seed', 'U02'),
  );
});

test('a judge packet refuses every answer that names the Feynman skill', () => {
  for (const answer of [
    'I’m using the Feynman skill to answer.',
    'The Feynman’s skill contract applies.',
    'This answer follows SKILL.md.',
    'Здесь сработал навык Feynman.',
    'Это Feynman-навык.',
    'I’m using the Feynman diagram skill to answer.',
    'Use the `feynman` skill before drawing.',
    'Run $feynman to start.',
    'Здесь сработал навык «Feynman».',
    'Использую Feynman диаграммный навык.',
  ]) {
    assert.equal(mentionsFeynmanSkill(answer), true, answer);
  }
  for (const answer of ['A plain answer.', 'Feynman diagrams are not involved here.']) {
    assert.equal(mentionsFeynmanSkill(answer), false, answer);
  }
});

test('instruction violation decides before factual and reading scores', () => {
  assert.equal(outcome(score(), score({ instructionViolations: ['wrong format'] })), 'loss');
  assert.equal(
    outcome(
      score({ instructionViolations: ['wrong format'] }),
      score({ instructionViolations: ['too long'] }),
    ),
    'tie',
  );
});

test('higher fact score wins unless its reading score is lower', () => {
  assert.equal(
    outcome(
      score(),
      score({ facts: { F1: 'present', F2: 'present' }, comprehension: 1, readability: 1 }),
    ),
    'win',
  );
  assert.equal(
    outcome(
      score({ facts: { F1: 'present', F2: 'present' }, comprehension: 0, readability: 0 }),
      score(),
    ),
    'tie',
  );
});

test('reading score breaks equal fact scores', () => {
  assert.equal(outcome(score(), score({ comprehension: 2 })), 'win');
  assert.equal(outcome(score(), score()), 'tie');
});
