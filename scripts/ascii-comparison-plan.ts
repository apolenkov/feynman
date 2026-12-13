import {
  NATIVE_INVOCATION_PREFIX,
  type Arm,
  type AsciiTask,
  type GenerationCall,
  type SuppressionTask,
  armPrompt,
  generationPrompt,
  isRecord,
  rotated,
  selectCalls,
} from './ascii-call-plan.ts';

/**
 * The paired comparison has a deliberately small, fixed schedule: both arms
 * on U01-U12 and A01-A14, and only the skill arm on R13-R20.
 */
export const EXPECTED_COMPARISON_CALLS = 60;

export const UNSEEN_TASK_IDS = Object.freeze(
  Array.from({ length: 12 }, (_, index) => `U${String(index + 1).padStart(2, '0')}`),
);

/** The paired comparison exposes only these two user-facing arm names. */
export type ComparisonArm = 'baseline' | 'skill';

export const COMPARISON_ARMS: readonly ComparisonArm[] = Object.freeze(['baseline', 'skill']);

/** Bind the verified plugin location before hashing and sending comparison inputs. */
export function bindSkillRead(calls: readonly GenerationCall[], file: string): GenerationCall[] {
  if (!/^\.codex\/(?:[\w.-]+\/)+SKILL\.md$/u.test(file) || file.split('/').includes('..'))
    throw new Error('Invalid comparison skill location');
  const activation =
    NATIVE_INVOCATION_PREFIX +
    '\nFirst run exactly this command to read the full skill: cat ' +
    file +
    '\nApply it silently. Return only the requested answer.';
  return calls.map((call) =>
    call.arm === 'skill'
      ? { ...call, prompt: call.prompt.replace(NATIVE_INVOCATION_PREFIX, activation) }
      : call,
  );
}

/** One frozen fact record from the unseen fixture. */
export interface UnseenFact {
  readonly id: string;
  readonly text: string;
}

/**
 * The comparison parser keeps the generation fields enumerable and the gold
 * facts/questions non-enumerable so evaluator gold can never leak into a
 * generation prompt.
 */
export interface UnseenTask extends AsciiTask {
  readonly facts: readonly Readonly<UnseenFact>[];
  readonly questions: readonly Readonly<{ question: string; answer: string }>[];
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

function isQuestion(value: unknown): value is Readonly<{ question: string; answer: string }> {
  return (
    isRecord(value) && isNonEmptyString(value['question']) && isNonEmptyString(value['answer'])
  );
}

const FACT_ID = /^F[1-9][0-9]*$/u;

function isUnseenFact(value: unknown): value is Readonly<UnseenFact> {
  return (
    isRecord(value) &&
    typeof value['id'] === 'string' &&
    FACT_ID.test(value['id']) &&
    isNonEmptyString(value['text'])
  );
}

function validatedFacts(value: unknown): readonly Readonly<UnseenFact>[] | null {
  if (!Array.isArray(value) || value.length === 0) return null;
  const facts: readonly unknown[] = value;
  const knownFacts = facts.filter(isUnseenFact);
  if (knownFacts.length !== facts.length) return null;
  const ids = new Set(knownFacts.map((fact) => fact.id));
  if (ids.size !== knownFacts.length) return null;
  return Object.freeze(knownFacts.map((fact) => Object.freeze({ id: fact.id, text: fact.text })));
}

function validatedQuestions(
  value: unknown,
): readonly Readonly<{ question: string; answer: string }>[] | null {
  if (!Array.isArray(value) || value.length === 0) return null;
  const questions: readonly unknown[] = value;
  const knownQuestions = questions.filter(isQuestion);
  if (knownQuestions.length !== questions.length) return null;
  return Object.freeze(
    knownQuestions.map((question) => ({
      question: question.question,
      answer: question.answer,
    })),
  );
}

function validatedUnseenTask(value: unknown, expectedId: string): UnseenTask {
  if (!isRecord(value) || value['id'] !== expectedId) {
    throw new Error(`Invalid unseen comparison task ${expectedId}`);
  }
  const prompt = value['prompt'];
  const source = value['source'];
  const maxColumns = value['maxColumns'];
  if (
    !isNonEmptyString(prompt) ||
    !isNonEmptyString(source) ||
    typeof maxColumns !== 'number' ||
    !Number.isSafeInteger(maxColumns) ||
    maxColumns <= 0
  ) {
    throw new Error(`Invalid unseen comparison task ${expectedId}`);
  }
  const facts = validatedFacts(value['facts']);
  const questions = validatedQuestions(value['questions']);
  if (facts === null || questions === null) {
    throw new Error(`Invalid unseen comparison task ${expectedId}`);
  }
  const task: UnseenTask = {
    id: expectedId,
    prompt,
    source,
    maxColumns,
    facts,
    questions,
  };
  Object.defineProperties(task, {
    facts: { value: facts, enumerable: false },
    questions: { value: questions, enumerable: false },
  });
  return task;
}

/**
 * Reads the rendered `evals/unseen-tasks/` task set. IDs must be the exact ordered U01-U12 set,
 * and every task must carry prompt, source, maxColumns, fact records and
 * question records.
 */
export function parseUnseenFixture(text: string): readonly UnseenTask[] {
  const parsed: unknown = JSON.parse(text);
  if (!isRecord(parsed) || parsed['version'] !== 1 || !Array.isArray(parsed['tasks'])) {
    throw new Error('Invalid evals/unseen-tasks task set: expected version 1 and tasks');
  }
  const tasks: readonly unknown[] = parsed['tasks'];
  if (tasks.length !== UNSEEN_TASK_IDS.length) {
    throw new Error('Invalid evals/unseen-tasks task set: expected exactly 12 tasks');
  }
  return tasks.map((value: unknown, index): UnseenTask => {
    const expectedId = UNSEEN_TASK_IDS[index];
    if (expectedId === undefined) throw new Error('Invalid evals/unseen-tasks task set');
    return validatedUnseenTask(value, expectedId);
  });
}

function pairedAsciiCalls(
  tasks: readonly AsciiTask[],
  suite: 'unseen-2026-12' | 'ascii-transformation',
  offset: number,
): readonly GenerationCall[] {
  return tasks.flatMap((task, index) =>
    rotated(COMPARISON_ARMS, index + offset).map((arm): GenerationCall => {
      const prompt = generationPrompt(task);
      return {
        id: `${task.id}-${arm}`,
        taskId: task.id,
        suite,
        arm,
        prompt: armPrompt(arm, prompt, arm === 'skill' ? 'explicit' : null),
        maxColumns: task.maxColumns,
        setting: null,
        nativeActivation: arm === 'skill' ? 'explicit' : null,
      };
    }),
  );
}

function suppressionSkillCalls(
  suppressionTasks: readonly SuppressionTask[],
): readonly GenerationCall[] {
  return suppressionTasks.map((task): GenerationCall => ({
    id: `${task.id}-skill`,
    taskId: task.id,
    suite: 'original-suppression',
    arm: 'skill',
    prompt: armPrompt('skill', task.prompt, 'explicit'),
    maxColumns: null,
    setting: null,
    nativeActivation: 'explicit',
  }));
}

export function buildComparisonCallPlan(
  unseenTasks: readonly AsciiTask[],
  asciiTasks: readonly AsciiTask[],
  suppressionTasks: readonly SuppressionTask[],
): readonly GenerationCall[] {
  const plan = [
    ...pairedAsciiCalls(unseenTasks, 'unseen-2026-12', 0),
    ...pairedAsciiCalls(asciiTasks, 'ascii-transformation', unseenTasks.length),
    ...suppressionSkillCalls(suppressionTasks),
  ];
  if (plan.length !== EXPECTED_COMPARISON_CALLS) {
    throw new Error(
      `Internal error: expected ${EXPECTED_COMPARISON_CALLS} comparison calls, got ${plan.length}`,
    );
  }
  return plan;
}

export function selectComparisonCalls(
  plan: readonly GenerationCall[],
  taskIds: readonly string[],
  arms: readonly Arm[],
): readonly GenerationCall[] {
  const invalid = arms.filter((arm) => arm !== 'baseline' && arm !== 'skill');
  if (invalid.length > 0) {
    throw new Error(`Comparison mode supports only baseline and skill arms: ${invalid.join(', ')}`);
  }
  return selectCalls(plan, taskIds, arms);
}
