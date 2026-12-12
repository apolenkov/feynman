export type FactMark = 'present' | 'missing' | 'wrong';
export type Outcome = 'win' | 'loss' | 'tie';
export interface ArmScore {
  readonly facts: Readonly<Record<string, FactMark>>;
  readonly unsupportedAdditions: readonly string[];
  readonly finalAnswerCorrect: boolean | null;
  readonly instructionViolations: readonly string[];
  readonly comprehension: 0 | 1 | 2;
  readonly readability: 0 | 1 | 2;
}
export interface SuppressionScore {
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

export function validateArmScore(
  value: unknown,
  factIds: readonly string[],
  questionTask: boolean,
): ArmScore {
  if (!isRecord(value) || !isRecord(value['facts'])) throw new Error('Invalid arm score');
  const factValue = value['facts'];
  const factEntries = Object.entries(factValue);
  if (
    factEntries.length !== factIds.length ||
    factIds.some((id) => !['present', 'missing', 'wrong'].includes(String(factValue[id])))
  )
    throw new Error('Every frozen fact must be marked present, missing or wrong');
  const facts = Object.fromEntries(factIds.map((id) => [id, factMark(factValue[id])]));
  const finalAnswerCorrect = value['finalAnswerCorrect'];
  const validAnswerKey = questionTask
    ? typeof finalAnswerCorrect === 'boolean'
    : finalAnswerCorrect === null;
  if (
    !stringArray(value['unsupportedAdditions']) ||
    !stringArray(value['instructionViolations']) ||
    !validAnswerKey ||
    !scoreDimension(value['comprehension']) ||
    !scoreDimension(value['readability'])
  )
    throw new Error('Invalid arm score fields');
  const unsupportedAdditions = value['unsupportedAdditions'];
  const instructionViolations = value['instructionViolations'];
  const comprehension = value['comprehension'];
  const readability = value['readability'];
  if (typeof finalAnswerCorrect !== 'boolean' && finalAnswerCorrect !== null)
    throw new Error('Invalid answer-key score');
  if (
    !stringArray(unsupportedAdditions) ||
    !stringArray(instructionViolations) ||
    !scoreDimension(comprehension) ||
    !scoreDimension(readability)
  )
    throw new Error('Invalid score fields');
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

export function outcome(baseline: ArmScore, skill: ArmScore): Outcome {
  const baselineViolation = baseline.instructionViolations.length > 0;
  const skillViolation = skill.instructionViolations.length > 0;
  if (baselineViolation !== skillViolation) return skillViolation ? 'loss' : 'win';
  if (baselineViolation && skillViolation) return 'tie';
  const factDifference = factScore(skill) - factScore(baseline);
  if (factDifference !== 0) {
    const winner = factDifference > 0 ? skill : baseline;
    const loser = factDifference > 0 ? baseline : skill;
    if (readingScore(winner) < readingScore(loser)) return 'tie';
    return factDifference > 0 ? 'win' : 'loss';
  }
  if (readingScore(skill) === readingScore(baseline)) return 'tie';
  return readingScore(skill) > readingScore(baseline) ? 'win' : 'loss';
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
  U: ReportTotals,
  A: ReportTotals,
  records: readonly ReportTaskRecord[],
  suppression: Readonly<Record<string, { passes: boolean; hasInstructionViolation: boolean }>>,
): Readonly<Record<string, boolean>> {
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
