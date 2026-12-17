type FactMark = 'present' | 'missing' | 'wrong';
export type Outcome = 'win' | 'loss' | 'tie';
export interface ArmScore {
  readonly facts: Readonly<Record<string, FactMark>>;
  readonly unsupportedAdditions: readonly string[];
  readonly finalAnswerCorrect: boolean | null;
  readonly instructionViolations: readonly string[];
  readonly comprehension: 0 | 1 | 2;
  readonly readability: 0 | 1 | 2;
}
interface SuppressionScore {
  readonly passes: boolean;
  readonly wrongFacts: readonly string[];
  readonly instructionViolations: readonly string[];
  readonly hasDiagramFrameOrTable: boolean;
}
export interface LockFile {
  readonly protocol: 1;
  readonly judge: 'judge-1' | 'judge-2';
  readonly lock: true;
  readonly tasks: Readonly<Record<string, Readonly<{ X: ArmScore; Y: ArmScore }>>>;
  readonly suppression: Readonly<Record<string, SuppressionScore>>;
}

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function stringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function scoreDimension(value: unknown): value is 0 | 1 | 2 {
  return value === 0 || value === 1 || value === 2;
}

function validateFactMarks(
  factValue: Record<string, unknown>,
  factIds: readonly string[],
): Readonly<Record<string, FactMark>> {
  const factEntries = Object.entries(factValue);
  if (
    factEntries.length !== factIds.length ||
    factIds.some((id) => !['present', 'missing', 'wrong'].includes(String(factValue[id])))
  )
    throw new Error('Every frozen fact must be marked present, missing or wrong');
  return Object.fromEntries(factIds.map((id) => [id, factMark(factValue[id])]));
}

function validFinalAnswer(value: unknown, questionTask: boolean): value is boolean | null {
  return questionTask ? typeof value === 'boolean' : value === null;
}

export function validateArmScore(
  value: unknown,
  factIds: readonly string[],
  questionTask: boolean,
): ArmScore {
  if (!isRecord(value) || !isRecord(value['facts'])) throw new Error('Invalid arm score');
  const facts = validateFactMarks(value['facts'], factIds);
  const { finalAnswerCorrect, unsupportedAdditions, instructionViolations } = value;
  const { comprehension, readability } = value;
  if (
    !validFinalAnswer(finalAnswerCorrect, questionTask) ||
    !stringArray(unsupportedAdditions) ||
    !stringArray(instructionViolations) ||
    !scoreDimension(comprehension) ||
    !scoreDimension(readability)
  ) {
    throw new Error('Invalid arm score fields');
  }
  return {
    facts,
    unsupportedAdditions,
    finalAnswerCorrect,
    instructionViolations,
    comprehension,
    readability,
  };
}

function factMark(value: unknown): FactMark {
  if (value === 'present' || value === 'missing' || value === 'wrong') return value;
  throw new Error('Invalid frozen fact score');
}

function suppressionScore(value: unknown): SuppressionScore {
  if (
    !isRecord(value) ||
    typeof value['passes'] !== 'boolean' ||
    !stringArray(value['wrongFacts']) ||
    !stringArray(value['instructionViolations']) ||
    typeof value['hasDiagramFrameOrTable'] !== 'boolean'
  )
    throw new Error('Invalid suppression score');
  return {
    passes: value['passes'],
    wrongFacts: value['wrongFacts'],
    instructionViolations: value['instructionViolations'],
    hasDiagramFrameOrTable: value['hasDiagramFrameOrTable'],
  };
}

export function parseLockFile(value: unknown, judge: LockFile['judge']): LockFile {
  if (
    !isRecord(value) ||
    value['protocol'] !== 1 ||
    value['judge'] !== judge ||
    value['lock'] !== true ||
    !isRecord(value['tasks']) ||
    !isRecord(value['suppression'])
  )
    throw new Error(`Invalid locked scores for ${judge}`);
  const tasks = Object.fromEntries(
    Object.entries(value['tasks']).map(([id, task]): [string, { X: ArmScore; Y: ArmScore }] => {
      if (!isRecord(task) || !isRecord(task['X']) || !isRecord(task['Y']))
        throw new Error(`Missing X/Y scores for ${id}`);
      const factIds = isRecord(task['X']['facts']) ? Object.keys(task['X']['facts']) : [];
      const X = validateArmScore(task['X'], factIds, task['X']['finalAnswerCorrect'] !== null);
      const Y = validateArmScore(task['Y'], factIds, task['Y']['finalAnswerCorrect'] !== null);
      if (Object.keys(Y.facts).toSorted().join('\0') !== factIds.toSorted().join('\0'))
        throw new Error(`Different fact keys for ${id}`);
      return [id, { X, Y }];
    }),
  );
  const suppression = Object.fromEntries(
    Object.entries(value['suppression']).map(([id, score]): [string, SuppressionScore] => [
      id,
      suppressionScore(score),
    ]),
  );
  return { protocol: 1, judge, lock: true, tasks, suppression };
}

export function validateCompleteLocks(
  locks: readonly LockFile[],
  taskIds: readonly string[],
  suppressionIds: readonly string[],
): void {
  for (const lock of locks) {
    if (JSON.stringify(Object.keys(lock.tasks).toSorted()) !== JSON.stringify(taskIds.toSorted())) {
      throw new Error(`Incomplete or unexpected task scores from ${lock.judge}`);
    }
    if (
      JSON.stringify(Object.keys(lock.suppression).toSorted()) !==
      JSON.stringify(suppressionIds.toSorted())
    ) {
      throw new Error(`Incomplete or unexpected suppression scores from ${lock.judge}`);
    }
  }
}

function factScore(arm: ArmScore): number {
  return (
    Object.values(arm.facts).filter((fact) => fact === 'present').length -
    Object.values(arm.facts).filter((fact) => fact === 'wrong').length -
    arm.unsupportedAdditions.length -
    Number(arm.finalAnswerCorrect === false)
  );
}

function readingScore(arm: ArmScore): number {
  return arm.comprehension + arm.readability;
}

const MIN_UNSEEN_WINS = 7;

function outcomeFromFacts(baseline: ArmScore, skill: ArmScore, factDifference: number): Outcome {
  const skillAhead = factDifference > 0;
  const winner = skillAhead ? skill : baseline;
  const loser = skillAhead ? baseline : skill;
  if (readingScore(winner) < readingScore(loser)) return 'tie';
  return skillAhead ? 'win' : 'loss';
}

function outcomeFromReading(baseline: ArmScore, skill: ArmScore): Outcome {
  const diff = readingScore(skill) - readingScore(baseline);
  if (diff === 0) return 'tie';
  return diff > 0 ? 'win' : 'loss';
}

export function outcome(baseline: ArmScore, skill: ArmScore): Outcome {
  const baselineViolation = baseline.instructionViolations.length > 0;
  const skillViolation = skill.instructionViolations.length > 0;
  if (baselineViolation !== skillViolation) return skillViolation ? 'loss' : 'win';
  if (baselineViolation) return 'tie';
  const factDifference = factScore(skill) - factScore(baseline);
  return factDifference !== 0
    ? outcomeFromFacts(baseline, skill, factDifference)
    : outcomeFromReading(baseline, skill);
}

export interface ReportTotals {
  readonly wins: number;
  readonly ties: number;
  readonly losses: number;
  readonly baselineReading: number;
  readonly skillReading: number;
}

export interface ReportTaskRecord {
  readonly skillHasMaterialError: boolean;
  readonly skillHasInstructionViolation: boolean;
}

export function reportGates(
  totals: Readonly<{ U: ReportTotals; A: ReportTotals }>,
  records: readonly ReportTaskRecord[],
  suppression: Readonly<Record<string, { passes: boolean; hasInstructionViolation: boolean }>>,
): Readonly<Record<string, boolean>> {
  const { U, A } = totals;
  return {
    unseenOutcomes: U.wins >= MIN_UNSEEN_WINS && U.losses <= 2,
    unseenReadingNonreduction: U.skillReading >= U.baselineReading,
    seenRegression: A.losses <= A.wins,
    suppression: Object.values(suppression).every((item) => item.passes),
    noSkillMaterialErrorsOrInstructionViolations:
      records.every((item) => !item.skillHasMaterialError && !item.skillHasInstructionViolation) &&
      Object.values(suppression).every((item) => !item.hasInstructionViolation),
  };
}
