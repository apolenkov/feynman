import fs from 'node:fs';
import path from 'node:path';
import { hash } from 'node:crypto';
import { parseAsciiFixture, parseSuppressionFixture } from './ascii-call-plan.ts';
import { parseUnseenFixture } from './ascii-comparison-plan.ts';
import {
  isRecord,
  outcome,
  parseLockFile,
  validateArmScore,
  validateCompleteLocks,
  type ArmScore,
  type Outcome,
} from './ascii-judge-core.ts';
import { deterministicOrder, verifyStoredFreeze } from './ascii-judge-packets.ts';

type Arm = 'baseline' | 'skill';
type Label = 'X' | 'Y';
interface MutableTotals {
  wins: number;
  ties: number;
  losses: number;
  baselineReading: number;
  skillReading: number;
}
const read = (file: string): unknown => JSON.parse(fs.readFileSync(file, 'utf8')) as unknown;
const write = (file: string, value: unknown): void => {
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
};

function scoreRead(value: ArmScore): number {
  return value.comprehension + value.readability;
}

function checkFactKeys(value: unknown): readonly string[] {
  if (
    !Array.isArray(value) ||
    value.some((fact) => !isRecord(fact) || typeof fact['id'] !== 'string')
  ) {
    throw new Error('Frozen task facts are malformed');
  }
  return value.map((fact) => String(isRecord(fact) ? fact['id'] : ''));
}

function mappedLabels(value: unknown, taskId: string): Readonly<Record<Arm, Label>> {
  if (
    !isRecord(value) ||
    !['baseline', 'skill'].includes(String(value['X'])) ||
    !['baseline', 'skill'].includes(String(value['Y']))
  ) {
    throw new Error(`Invalid randomized label map for ${taskId}`);
  }
  return {
    baseline: value['X'] === 'baseline' ? 'X' : 'Y',
    skill: value['X'] === 'skill' ? 'X' : 'Y',
  };
}

function withWidthViolation(score: ArmScore, violation: unknown): ArmScore {
  return violation === true
    ? {
        ...score,
        instructionViolations: [...score.instructionViolations, 'fenced line exceeds width budget'],
      }
    : score;
}

function scorePair(
  judge: ReturnType<typeof parseLockFile>,
  taskId: string,
  factIds: readonly string[],
  questionTask: boolean,
  labels: Readonly<Record<Arm, Label>>,
  condition: Record<string, unknown>,
): Readonly<{ outcome: Outcome; X: ArmScore; Y: ArmScore }> {
  const scored = judge.tasks[taskId];
  if (!scored) throw new Error(`Missing score for ${taskId}`);
  const X = withWidthViolation(
    validateArmScore(scored.X, factIds, questionTask),
    condition['widthViolationX'],
  );
  const Y = withWidthViolation(
    validateArmScore(scored.Y, factIds, questionTask),
    condition['widthViolationY'],
  );
  return {
    outcome: outcome(labels.baseline === 'X' ? X : Y, labels.skill === 'X' ? X : Y),
    X,
    Y,
  };
}

function finalOutcome(first: Outcome | undefined, second: Outcome | undefined): Outcome {
  if (first === undefined || second === undefined)
    throw new Error('Both judge outcomes are required');
  return first === second ? first : 'tie';
}

function addOutcome(totals: MutableTotals, result: Outcome): MutableTotals {
  return {
    ...totals,
    wins: totals.wins + Number(result === 'win'),
    ties: totals.ties + Number(result === 'tie'),
    losses: totals.losses + Number(result === 'loss'),
  };
}

function taskRecord(
  perJudge: readonly Readonly<{ outcome: Outcome; X: ArmScore; Y: ArmScore }>[],
  labels: Readonly<Record<Arm, Label>>,
): Readonly<{
  outcome: Outcome;
  judgeOutcomes: readonly Outcome[];
  judgeScores: readonly Readonly<{ outcome: Outcome; X: ArmScore; Y: ArmScore }>[];
  skillHasMaterialError: boolean;
  skillHasInstructionViolation: boolean;
}> {
  const skillLabel = labels.skill;
  const skillError = (judge: (typeof perJudge)[number]): boolean =>
    Object.values(judge[skillLabel].facts).includes('wrong') ||
    judge[skillLabel].unsupportedAdditions.length > 0 ||
    judge[skillLabel].finalAnswerCorrect === false;
  return {
    outcome: finalOutcome(perJudge[0]?.outcome, perJudge[1]?.outcome),
    judgeOutcomes: perJudge.map((score) => score.outcome),
    judgeScores: perJudge,
    skillHasMaterialError: perJudge.some(skillError),
    skillHasInstructionViolation: perJudge.some(
      (judge) => judge[skillLabel].instructionViolations.length > 0,
    ),
  };
}

function taskReading(
  scores: readonly Readonly<{ X: ArmScore; Y: ArmScore }>[],
  labels: Readonly<Record<Arm, Label>>,
): Readonly<{ baseline: number; skill: number }> {
  return scores.reduce(
    (sum, judge) => ({
      baseline: sum.baseline + scoreRead(judge[labels.baseline]),
      skill: sum.skill + scoreRead(judge[labels.skill]),
    }),
    { baseline: 0, skill: 0 },
  );
}

function allTaskIds(root: string): readonly string[] {
  const unseen = parseUnseenFixture(
    fs.readFileSync(path.join(root, 'evals/unseen-2026-12.json'), 'utf8'),
  );
  const ascii = parseAsciiFixture(
    fs.readFileSync(path.join(root, 'evals/ascii-transformation.json'), 'utf8'),
  );
  return [...unseen, ...ascii].map((task) => task.id);
}

function judgeLocks(packetDir: string) {
  return [
    parseLockFile(read(path.join(packetDir, 'judge-1/scores.locked.json')), 'judge-1'),
    parseLockFile(read(path.join(packetDir, 'judge-2/scores.locked.json')), 'judge-2'),
  ] as const;
}

function validateConditionMap(
  value: unknown,
  taskIds: readonly string[],
  frozenSeed: string,
  frozenHash: string,
): Record<string, unknown> {
  if (!isRecord(value) || !isRecord(value['mapping']) || typeof value['sha256'] !== 'string') {
    throw new Error('Missing randomized condition lock');
  }
  const mapping = value['mapping'];
  if (
    value['sha256'] !== hash('sha256', JSON.stringify(mapping), 'hex') ||
    value['seed'] !== frozenSeed ||
    value['freezeHash'] !== frozenHash ||
    JSON.stringify(Object.keys(mapping).toSorted()) !== JSON.stringify(taskIds.toSorted())
  )
    throw new Error('Condition lock digest or task set is invalid');
  for (const taskId of taskIds) {
    const labels = mappedLabels(mapping[taskId], taskId);
    const entry = mapping[taskId];
    const expectedOrder = deterministicOrder(frozenSeed, taskId);
    if (
      !isRecord(entry) ||
      entry['taskId'] !== taskId ||
      labels.baseline === labels.skill ||
      entry['X'] !== expectedOrder[0] ||
      entry['Y'] !== expectedOrder[1] ||
      typeof entry['widthViolationX'] !== 'boolean' ||
      typeof entry['widthViolationY'] !== 'boolean'
    )
      throw new Error(`Invalid randomized condition entry for ${taskId}`);
  }
  return mapping;
}

interface EvaluatedTask {
  readonly id: string;
  readonly group: 'U' | 'A';
  readonly result: ReturnType<typeof taskRecord>;
  readonly reading: Readonly<{ baseline: number; skill: number }>;
}

function scoreTask(
  root: string,
  taskId: string,
  locks: ReturnType<typeof judgeLocks>,
  mapping: Record<string, unknown>,
): EvaluatedTask {
  const unseen = taskId.startsWith('U');
  const fixturePath = unseen ? 'evals/unseen-2026-12.json' : 'evals/ascii-transformation.json';
  const fixture = read(path.join(root, fixturePath));
  if (!isRecord(fixture) || !Array.isArray(fixture['tasks']))
    throw new Error(`Invalid task fixture ${fixturePath}`);
  const rows = fixture['tasks'].filter(isRecord);
  const task = rows.find((entry) => entry['id'] === taskId);
  if (!task) throw new Error(`Unknown task ${taskId}`);
  const condition = mapping[taskId];
  if (!isRecord(condition)) throw new Error(`Missing condition entry ${taskId}`);
  const labels = mappedLabels(condition, taskId);
  const factIds = checkFactKeys(task['facts']);
  if (!Array.isArray(task['questions'])) throw new Error(`Missing frozen questions for ${taskId}`);
  const questions: readonly unknown[] = task['questions'];
  const firstQuestion = questions[0];
  const questionTask = isRecord(firstQuestion) && firstQuestion['question'] === task['prompt'];
  const judgeResults = locks.map((lock) =>
    scorePair(lock, taskId, factIds, questionTask, labels, condition),
  );
  return {
    id: taskId,
    group: unseen ? 'U' : 'A',
    result: taskRecord(judgeResults, labels),
    reading: taskReading(judgeResults, labels),
  };
}

function totalsFor(group: 'U' | 'A', tasks: readonly EvaluatedTask[]): MutableTotals {
  return tasks
    .filter((task) => task.group === group)
    .reduce(
      (totals, task) => ({
        ...addOutcome(totals, task.result.outcome),
        baselineReading: totals.baselineReading + task.reading.baseline,
        skillReading: totals.skillReading + task.reading.skill,
      }),
      { wins: 0, ties: 0, losses: 0, baselineReading: 0, skillReading: 0 },
    );
}

function reportGates(
  U: MutableTotals,
  A: MutableTotals,
  records: readonly ReturnType<typeof taskRecord>[],
  suppression: Readonly<Record<string, { passes: boolean; hasInstructionViolation: boolean }>>,
) {
  return {
    unseenOutcomes: U.wins >= 7 && U.losses <= 2,
    unseenReadingNonreduction: U.skillReading >= U.baselineReading,
    seenRegression: A.losses <= A.wins,
    suppression: Object.values(suppression).every((item) => item.passes),
    noSkillMaterialErrorsOrInstructionViolations:
      records.every((item) => !item.skillHasMaterialError && !item.skillHasInstructionViolation) &&
      Object.values(suppression).every((item) => !item.hasInstructionViolation),
  };
}

export function finishJudgeScores(packetDir: string, root: string): void {
  const conditionFile = read(path.join(packetDir, 'conditions.locked.json'));
  const freeze = verifyStoredFreeze(packetDir, root);
  const taskIds = allTaskIds(root);
  const suppression = parseSuppressionFixture(
    fs.readFileSync(path.join(root, 'evals/evals.json'), 'utf8'),
  );
  const locks = judgeLocks(packetDir);
  validateCompleteLocks(
    locks,
    taskIds,
    suppression.map((task) => task.id),
  );
  const mapping = validateConditionMap(conditionFile, taskIds, freeze.seed, freeze.sha256);
  const evaluated = taskIds.map((taskId) => scoreTask(root, taskId, locks, mapping));
  const taskRecords = Object.fromEntries(evaluated.map((task) => [task.id, task.result]));
  const sums = { U: totalsFor('U', evaluated), A: totalsFor('A', evaluated) };
  const suppressionResults = Object.fromEntries(
    suppression.map((task) => {
      const scored = locks.map((lock) => lock.suppression[task.id]);
      if (scored.some((item) => item === undefined))
        throw new Error(`Missing suppression score ${task.id}`);
      const passes = scored.every(
        (item) =>
          item !== undefined &&
          item.passes &&
          item.wrongFacts.length === 0 &&
          item.instructionViolations.length === 0 &&
          !item.hasDiagramFrameOrTable,
      );
      const hasInstructionViolation = scored.some(
        (item) => item !== undefined && item.instructionViolations.length > 0,
      );
      return [task.id, { passes, hasInstructionViolation }];
    }),
  );
  const allRecords = Object.values(taskRecords);
  const gates = reportGates(sums.U, sums.A, allRecords, suppressionResults);
  const pass = Object.values(gates).every(Boolean);
  write(path.join(packetDir, 'report.json'), {
    protocol: 1,
    taskOutcomes: taskRecords,
    suppression: suppressionResults,
    totals: sums,
    gates,
    pass,
  });
}
