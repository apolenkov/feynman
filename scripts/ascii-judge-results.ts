import { hash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { parseAsciiFixture, parseSuppressionFixture } from './ascii-call-plan.ts';
import { parseUnseenFixture } from './ascii-comparison-plan.ts';
import {
  type ArmScore,
  isRecord,
  type Outcome,
  outcome,
  parseLockFile,
  reportGates,
  type ReportTotals,
  validateArmScore,
  validateCompleteLocks,
} from './ascii-judge-core.ts';
import { deterministicOrder, verifyStoredFreeze } from './ascii-judge-packets.ts';
import { ASCII_FIXTURE_DIR, renderFixture, UNSEEN_FIXTURE_DIR } from './eval-fixtures.ts';

type Arm = 'baseline' | 'skill';
type Label = 'X' | 'Y';
const read = (file: string): unknown => JSON.parse(fs.readFileSync(file, 'utf8')) as unknown;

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

interface PairMeta {
  readonly taskId: string;
  readonly factIds: readonly string[];
  readonly questionTask: boolean;
}

interface PairCondition {
  readonly labels: Readonly<Record<Arm, Label>>;
  readonly condition: Record<string, unknown>;
}

function scorePair(
  judge: ReturnType<typeof parseLockFile>,
  meta: PairMeta,
  context: PairCondition,
): Readonly<{ outcome: Outcome; X: ArmScore; Y: ArmScore }> {
  const scored = judge.tasks[meta.taskId];
  if (!scored) throw new Error(`Missing score for ${meta.taskId}`);
  const X = withWidthViolation(
    validateArmScore(scored.X, meta.factIds, meta.questionTask),
    context.condition['widthViolationX'],
  );
  const Y = withWidthViolation(
    validateArmScore(scored.Y, meta.factIds, meta.questionTask),
    context.condition['widthViolationY'],
  );
  return {
    outcome: outcome(context.labels.baseline === 'X' ? X : Y, context.labels.skill === 'X' ? X : Y),
    X,
    Y,
  };
}

function finalOutcome(first: Outcome | undefined, second: Outcome | undefined): Outcome {
  if (first === undefined || second === undefined)
    throw new Error('Both judge outcomes are required');
  return first === second ? first : 'tie';
}

function addOutcome(totals: ReportTotals, result: Outcome): ReportTotals {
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
  const unseen = parseUnseenFixture(renderFixture(root, UNSEEN_FIXTURE_DIR));
  const ascii = parseAsciiFixture(renderFixture(root, ASCII_FIXTURE_DIR));
  return [...unseen, ...ascii].map((task) => task.id);
}

function judgeLocks(packetDir: string) {
  return [
    parseLockFile(read(path.join(packetDir, 'judge-1/scores.locked.json')), 'judge-1'),
    parseLockFile(read(path.join(packetDir, 'judge-2/scores.locked.json')), 'judge-2'),
  ] as const;
}

function validateConditionEntry(entry: unknown, taskId: string, frozenSeed: string): void {
  const labels = mappedLabels(entry, taskId);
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

function validateConditionMap(
  value: unknown,
  taskIds: readonly string[],
  frozen: Readonly<{ seed: string; sha256: string }>,
): Record<string, unknown> {
  if (!isRecord(value) || !isRecord(value['mapping']) || typeof value['sha256'] !== 'string') {
    throw new Error('Missing randomized condition lock');
  }
  const mapping = value['mapping'];
  if (
    value['sha256'] !== hash('sha256', JSON.stringify(mapping), 'hex') ||
    value['seed'] !== frozen.seed ||
    value['freezeHash'] !== frozen.sha256 ||
    JSON.stringify(Object.keys(mapping).toSorted()) !== JSON.stringify(taskIds.toSorted())
  )
    throw new Error('Condition lock digest or task set is invalid');
  for (const taskId of taskIds) validateConditionEntry(mapping[taskId], taskId, frozen.seed);
  return mapping;
}

interface EvaluatedTask {
  readonly id: string;
  readonly group: 'U' | 'A';
  readonly result: ReturnType<typeof taskRecord>;
  readonly reading: Readonly<{ baseline: number; skill: number }>;
}

function readFrozenTask(root: string, taskId: string): Record<string, unknown> {
  const fixturePath = taskId.startsWith('U') ? UNSEEN_FIXTURE_DIR : ASCII_FIXTURE_DIR;
  const fixture: unknown = JSON.parse(renderFixture(root, fixturePath));
  if (!isRecord(fixture) || !Array.isArray(fixture['tasks']))
    throw new Error(`Invalid task fixture ${fixturePath}`);
  const task = fixture['tasks'].filter(isRecord).find((entry) => entry['id'] === taskId);
  if (!task) throw new Error(`Unknown task ${taskId}`);
  return task;
}

function scoreTask(
  root: string,
  taskId: string,
  context: Readonly<{ locks: ReturnType<typeof judgeLocks>; mapping: Record<string, unknown> }>,
): EvaluatedTask {
  const task = readFrozenTask(root, taskId);
  const condition = context.mapping[taskId];
  if (!isRecord(condition)) throw new Error(`Missing condition entry ${taskId}`);
  const labels = mappedLabels(condition, taskId);
  const factIds = checkFactKeys(task['facts']);
  if (!Array.isArray(task['questions'])) throw new Error(`Missing frozen questions for ${taskId}`);
  const firstQuestion: unknown = task['questions'][0];
  const questionTask = isRecord(firstQuestion) && firstQuestion['question'] === task['prompt'];
  const judgeResults = context.locks.map((lock) =>
    scorePair(lock, { taskId, factIds, questionTask }, { labels, condition }),
  );
  return {
    id: taskId,
    group: taskId.startsWith('U') ? 'U' : 'A',
    result: taskRecord(judgeResults, labels),
    reading: taskReading(judgeResults, labels),
  };
}

function totalsFor(group: 'U' | 'A', tasks: readonly EvaluatedTask[]): ReportTotals {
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

function suppressionResults(
  locks: ReturnType<typeof judgeLocks>,
  suppression: readonly { readonly id: string }[],
): Readonly<Record<string, { passes: boolean; hasInstructionViolation: boolean }>> {
  return Object.fromEntries(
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
}

function scoreFileHashes(packetDir: string): Readonly<{ judge1: string; judge2: string }> {
  const hashFile = (judge: string): string =>
    hash('sha256', fs.readFileSync(path.join(packetDir, judge, 'scores.locked.json')), 'hex');
  return { judge1: hashFile('judge-1'), judge2: hashFile('judge-2') };
}

const REPORT_FILE_MODE = 0o600;

function writeJudgeReport(stateDir: string, report: Readonly<Record<string, unknown>>): void {
  fs.writeFileSync(path.join(stateDir, 'report.json'), `${JSON.stringify(report, null, 2)}\n`, {
    flag: 'wx',
    mode: REPORT_FILE_MODE,
  });
}

export function finishJudgeScores(packetDir: string, stateDir: string, root: string): void {
  const conditionFile = read(path.join(stateDir, 'conditions.locked.json'));
  const freeze = verifyStoredFreeze(stateDir, root);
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
  const mapping = validateConditionMap(conditionFile, taskIds, freeze);
  const evaluated = taskIds.map((taskId) => scoreTask(root, taskId, { locks, mapping }));
  const taskOutcomes = Object.fromEntries(evaluated.map((task) => [task.id, task.result]));
  const totals = { U: totalsFor('U', evaluated), A: totalsFor('A', evaluated) };
  const suppressionByTask = suppressionResults(locks, suppression);
  const gates = reportGates(totals, Object.values(taskOutcomes), suppressionByTask);
  writeJudgeReport(stateDir, {
    protocol: 1,
    taskOutcomes,
    suppression: suppressionByTask,
    totals,
    gates,
    pass: Object.values(gates).every(Boolean),
    scoreFiles: scoreFileHashes(packetDir),
  });
}
