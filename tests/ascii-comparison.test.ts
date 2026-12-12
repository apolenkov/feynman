import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  EXPECTED_MODEL_CALLS,
  NATIVE_INVOCATION_PREFIX,
  buildCallPlan,
  isRecord,
  parseAsciiFixture,
  parseSuppressionFixture,
} from '../scripts/ascii-call-plan.ts';
import {
  EXPECTED_COMPARISON_CALLS,
  UNSEEN_TASK_IDS,
  bindSkillRead,
  buildComparisonCallPlan,
  parseUnseenFixture,
  selectComparisonCalls,
  type UnseenFact,
} from '../scripts/ascii-comparison-plan.ts';
import { parseAsciiEvaluationArguments } from '../scripts/evaluate-ascii.ts';

interface FixtureTask {
  readonly id: string;
  readonly prompt: string;
  readonly source: string;
  readonly maxColumns: number;
  readonly facts: readonly Readonly<UnseenFact>[];
  readonly questions: readonly Readonly<{ question: string; answer: string }>[];
}

function asciiTask(index: number): FixtureTask {
  const id = `A${String(index + 1).padStart(2, '0')}`;
  return {
    id,
    prompt: `Transform ${id}.`,
    source: `Public source ${id}.`,
    maxColumns: index === 12 ? 60 : 80,
    facts: [{ id: 'F1', text: `Fact ${id}` }],
    questions: [{ question: `Question ${id}?`, answer: `Answer ${id}` }],
  };
}

function unseenTask(index: number): FixtureTask {
  const id = `U${String(index + 1).padStart(2, '0')}`;
  return {
    id,
    prompt: index < 6 ? `Transform ${id}.` : `Question ${id}?`,
    source: `Source ${id}.`,
    maxColumns: index < 2 ? 60 : 80,
    facts: [
      { id: 'F1', text: `Fact ${id}a` },
      { id: 'F2', text: `Fact ${id}b` },
    ],
    questions: [
      { question: `Question ${id}?`, answer: `Answer ${id}` },
      { question: `Hidden ${id}?`, answer: `Hidden answer ${id}` },
    ],
  };
}

function fixtureText(tasks: readonly FixtureTask[]): string {
  return JSON.stringify({ version: 1, tasks });
}

function isFixtureFact(value: unknown): value is Readonly<UnseenFact> {
  return (
    isRecord(value) &&
    typeof value['id'] === 'string' &&
    /^F[1-9][0-9]*$/u.test(value['id']) &&
    typeof value['text'] === 'string' &&
    value['text'].length > 0
  );
}

function isFixtureQuestion(
  value: unknown,
): value is Readonly<{ question: string; answer: string }> {
  return (
    isRecord(value) &&
    typeof value['question'] === 'string' &&
    value['question'].length > 0 &&
    typeof value['answer'] === 'string' &&
    value['answer'].length > 0
  );
}

function isUnknownArray(value: unknown): value is readonly unknown[] {
  return Array.isArray(value);
}

function isFixtureTask(value: unknown): value is FixtureTask {
  if (!isRecord(value)) return false;
  const facts = value['facts'];
  const questions = value['questions'];
  return (
    typeof value['id'] === 'string' &&
    typeof value['prompt'] === 'string' &&
    typeof value['source'] === 'string' &&
    typeof value['maxColumns'] === 'number' &&
    isUnknownArray(facts) &&
    facts.every(isFixtureFact) &&
    isUnknownArray(questions) &&
    questions.every(isFixtureQuestion)
  );
}

function firstTwelveTasks(value: unknown): readonly unknown[] {
  if (!isRecord(value)) throw new Error('Invalid real ASCII fixture');
  const tasks = value['tasks'];
  if (!isUnknownArray(tasks)) throw new Error('Invalid real ASCII fixture');
  return tasks.slice(0, 12);
}

function realAsciiTasksAsUnseen(): readonly FixtureTask[] {
  const fixturePath = path.join(import.meta.dirname, '..', 'evals', 'ascii-transformation.json');
  const parsed: unknown = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));
  return firstTwelveTasks(parsed).map((task, index) => {
    if (!isFixtureTask(task)) throw new Error('Invalid real ASCII fixture task');
    return { ...task, id: `U${String(index + 1).padStart(2, '0')}` };
  });
}

function suppressionText(): string {
  return JSON.stringify({
    evals: Array.from({ length: 20 }, (_, index) => ({
      id: index + 1,
      category: index >= 12 ? 'should-not-trigger' : 'ordinary',
      prompt: `Original prompt ${index + 1}`,
    })),
  });
}

function comparisonPlan() {
  return buildComparisonCallPlan(
    parseUnseenFixture(fixtureText(UNSEEN_TASK_IDS.map((_, index) => unseenTask(index)))),
    parseAsciiFixture(fixtureText(Array.from({ length: 14 }, (_, index) => asciiTask(index)))),
    parseSuppressionFixture(suppressionText()),
  );
}

describe('unseen comparison fixture', () => {
  it('parses the ordered U01-U12 schema and keeps facts/questions off prompts', () => {
    const tasks = parseUnseenFixture(
      fixtureText(UNSEEN_TASK_IDS.map((_, index) => unseenTask(index))),
    );
    assert.deepEqual(
      tasks.map((task) => task.id),
      [...UNSEEN_TASK_IDS],
    );
    const first = tasks[0];
    assert.ok(first);
    assert.equal(first.maxColumns, 60);
    assert.deepEqual(first.facts, [
      { id: 'F1', text: 'Fact U01a' },
      { id: 'F2', text: 'Fact U01b' },
    ]);
    const hidden = first.questions[1];
    assert.ok(hidden);
    assert.equal(hidden.answer, 'Hidden answer U01');
    assert.doesNotMatch(JSON.stringify(tasks), /Hidden answer/u);
  });

  it('accepts the real ASCII fixture schema re-identified as U01-U12', () => {
    const tasks = parseUnseenFixture(fixtureText(realAsciiTasksAsUnseen()));
    assert.equal(tasks.length, 12);
    assert.deepEqual(
      tasks.map((task) => task.id),
      [...UNSEEN_TASK_IDS],
    );
    const first = tasks[0];
    assert.ok(first);
    assert.deepEqual(
      first.facts.map((fact) => fact.id),
      ['F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7'],
    );
  });

  it('rejects string facts with the task ID', () => {
    const tasks = UNSEEN_TASK_IDS.map((_, index) => unseenTask(index));
    const [first, ...rest] = tasks;
    assert.ok(first);
    const invalid = [{ ...first, facts: ['x'] }, ...rest];
    assert.throws(() => parseUnseenFixture(JSON.stringify({ version: 1, tasks: invalid })), /U01/u);
  });

  it('rejects wrong counts, out-of-order/duplicate IDs and incomplete fields', () => {
    const valid = UNSEEN_TASK_IDS.map((_, index) => unseenTask(index));
    assert.throws(() => parseUnseenFixture(fixtureText(valid.slice(0, 11))), /exactly 12/u);

    const duplicate = valid.map((task) => ({ ...task }));
    const second = duplicate[1];
    assert.ok(second);
    duplicate[1] = { ...second, id: 'U01' };
    assert.throws(() => parseUnseenFixture(fixtureText(duplicate)), /U02/u);

    const missingFact = valid.map((task) => ({ ...task, facts: [...task.facts] }));
    const third = missingFact[2];
    assert.ok(third);
    missingFact[2] = { ...third, facts: [] };
    assert.throws(() => parseUnseenFixture(fixtureText(missingFact)), /U03/u);

    const duplicateFact = valid.map((task) => ({ ...task, facts: [...task.facts] }));
    const fifth = duplicateFact[4];
    assert.ok(fifth);
    const fifthFact = fifth.facts[0];
    assert.ok(fifthFact);
    duplicateFact[4] = { ...fifth, facts: [fifthFact, fifthFact] };
    assert.throws(() => parseUnseenFixture(fixtureText(duplicateFact)), /U05/u);

    const missingAnswer = valid.map((task) => ({
      ...task,
      questions: task.questions.map((question) => ({ ...question })),
    }));
    const fourth = missingAnswer[3];
    assert.ok(fourth);
    missingAnswer[3] = {
      ...fourth,
      questions: [{ question: 'only a question', answer: '' }],
    };
    assert.throws(() => parseUnseenFixture(fixtureText(missingAnswer)), /U04/u);

    assert.throws(
      () => parseUnseenFixture(JSON.stringify({ version: 2, tasks: valid })),
      /version 1/u,
    );
  });

  it('keeps the existing 14-task ASCII fixture parser unchanged', () => {
    const tasks = parseAsciiFixture(
      fixtureText(Array.from({ length: 14 }, (_, index) => asciiTask(index))),
    );
    assert.equal(tasks.length, 14);
    const first = tasks[0];
    assert.ok(first);
    assert.equal(first.id, 'A01');
    const a13 = tasks[12];
    assert.ok(a13);
    assert.equal(a13.maxColumns, 60);
    const a14 = tasks[13];
    assert.ok(a14);
    assert.equal(a14.maxColumns, 80);
  });
});

describe('paired comparison schedule', () => {
  it('builds exactly 60 calls with the prescribed suites and rotated arms', () => {
    const plan = comparisonPlan();
    assert.equal(plan.length, EXPECTED_COMPARISON_CALLS);
    assert.equal(plan.filter((call) => call.suite === 'unseen-2026-12').length, 24);
    assert.equal(plan.filter((call) => call.suite === 'ascii-transformation').length, 28);
    assert.equal(plan.filter((call) => call.suite === 'original-suppression').length, 8);
    assert.deepEqual([...new Set(plan.map((call) => call.arm))].sort(), ['baseline', 'skill']);
    assert.equal(
      plan.filter((call) => call.suite === 'original-suppression' && call.arm !== 'skill').length,
      0,
    );

    assert.deepEqual(
      plan.slice(0, 4).map((call) => call.id),
      ['U01-baseline', 'U01-skill', 'U02-skill', 'U02-baseline'],
    );
    assert.deepEqual(
      plan.slice(24, 28).map((call) => call.id),
      ['A01-baseline', 'A01-skill', 'A02-skill', 'A02-baseline'],
    );
    assert.deepEqual(
      plan.slice(52).map((call) => call.id),
      Array.from({ length: 8 }, (_, index) => `R${index + 13}-skill`),
    );
  });

  it('uses the ordinary baseline prompt and the native activation line only for skill', () => {
    const plan = comparisonPlan();
    const baseline = plan.find((call) => call.id === 'U01-baseline');
    const skill = plan.find((call) => call.id === 'U01-skill');
    const suppression = plan.find((call) => call.id === 'R13-skill');
    assert.ok(baseline);
    assert.ok(skill);
    assert.ok(suppression);
    assert.equal(baseline.nativeActivation, null);
    assert.equal(baseline.prompt.startsWith(NATIVE_INVOCATION_PREFIX), false);
    assert.equal(skill.nativeActivation, 'explicit');
    assert.equal(skill.prompt, `${NATIVE_INVOCATION_PREFIX}\n\n${baseline.prompt}`);
    assert.equal(suppression.prompt, `${NATIVE_INVOCATION_PREFIX}\n\nOriginal prompt 13`);
    assert.equal(suppression.maxColumns, null);
  });

  it('binds the actual nested cache path only to skill calls, including suppression', () => {
    const plan = comparisonPlan();
    const file = '.codex/plugins/cache/feynman/feynman/2.1.1/skills/feynman/SKILL.md';
    const calls = bindSkillRead(plan, file);
    assert.equal(calls.filter((c) => c.prompt.includes('cat ' + file)).length, 34);
    for (const [i, call] of calls.entries()) {
      if (call.arm === 'baseline') assert.equal(call, plan[i]);
      else assert.ok(call.prompt.startsWith(NATIVE_INVOCATION_PREFIX));
    }
    assert.throws(() => bindSkillRead(plan, '.codex/../SKILL.md'), /Invalid comparison/u);
  });

  it('selects only baseline and skill for the comparison', () => {
    const plan = comparisonPlan();
    const selected = selectComparisonCalls(plan, ['U01', 'R13'], ['skill']);
    assert.deepEqual(
      selected.map((call) => call.id),
      ['U01-skill', 'R13-skill'],
    );
    assert.throws(() => selectComparisonCalls(plan, [], ['hook']), /baseline and skill/u);
  });

  it('parses the comparison flag and refuses non-comparison arms', () => {
    assert.deepEqual(
      parseAsciiEvaluationArguments(['gpt', 'out', '--development', '--comparison']),
      {
        model: 'gpt',
        outputDirectory: 'out',
        development: true,
        taskIds: [],
        arms: [],
        comparison: true,
      },
    );
    assert.equal(
      parseAsciiEvaluationArguments(['gpt', 'out', '--development', '--mode', 'comparison'])
        .comparison,
      true,
    );
    assert.throws(
      () =>
        parseAsciiEvaluationArguments([
          'gpt',
          'out',
          '--development',
          '--comparison',
          '--arms',
          'native',
        ]),
      /baseline and skill/u,
    );
    assert.throws(
      () => parseAsciiEvaluationArguments(['gpt', 'out', '--development', '--arms', 'skill']),
      /comparison mode/u,
    );
  });

  it('preserves the old 67-call default plan and its exact argument shape', () => {
    const ascii = parseAsciiFixture(
      fixtureText(Array.from({ length: 14 }, (_, index) => asciiTask(index))),
    );
    const suppressions = parseSuppressionFixture(suppressionText());
    const plan = buildCallPlan(ascii, suppressions);
    assert.equal(plan.length, EXPECTED_MODEL_CALLS);
    assert.deepEqual(
      plan.slice(0, 6).map((call) => `${call.taskId}-${call.arm}`),
      ['A01-hook', 'A01-baseline', 'A01-native', 'A02-baseline', 'A02-native', 'A02-hook'],
    );
    assert.deepEqual(
      parseAsciiEvaluationArguments([
        'gpt-5.6-luna',
        'eval/probe',
        '--development',
        '--tasks',
        'A01',
        '--arms',
        'native,hook',
      ]),
      {
        model: 'gpt-5.6-luna',
        outputDirectory: 'eval/probe',
        development: true,
        taskIds: ['A01'],
        arms: ['native', 'hook'],
      },
    );
  });
});
