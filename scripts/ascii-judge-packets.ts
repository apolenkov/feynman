import { hash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import {
  type AsciiTask,
  parseAsciiFixture,
  parseSuppressionFixture,
  type SuppressionTask,
} from './ascii-call-plan.ts';
import { readComparisonFreeze, verifyComparisonFreeze } from './ascii-comparison-freeze.ts';
import { EXPECTED_COMPARISON_CALLS, parseUnseenFixture } from './ascii-comparison-plan.ts';
import { isRecord } from './ascii-judge-core.ts';
import { checkTaskAnswer } from './ascii-width.ts';
import { readAsciiFixture, readUnseenFixture } from './eval-fixtures.ts';

type Arm = 'baseline' | 'skill';
interface PreparedTask extends AsciiTask {
  readonly facts: readonly Readonly<{ id: string; text: string }>[];
  readonly questions: readonly Readonly<{ question: string; answer: string }>[];
}
interface Conditions {
  readonly taskId: string;
  readonly X: Arm;
  readonly Y: Arm;
  readonly widthViolationX: boolean;
  readonly widthViolationY: boolean;
}

const ORDER_HASH_HEX_LENGTH = 8;
const HEX_RADIX = 16;
const PRIVATE_FILE_MODE = 0o600;
const PRIVATE_DIR_MODE = 0o700;

export interface PrepareJudgePaths {
  readonly root: string;
  readonly freezePath: string;
  readonly resultsDir: string;
  readonly packetDir: string;
  readonly stateDir: string;
}

interface PacketDirs {
  readonly resultsDir: string;
  readonly packetDir: string;
}

const read = (file: string): unknown => JSON.parse(fs.readFileSync(file, 'utf8')) as unknown;
const write = (file: string, value: unknown): void => {
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, { mode: PRIVATE_FILE_MODE });
};
const sha256 = (value: string): string => hash('sha256', value, 'hex');
const safeId = (value: string): string => value.replaceAll(/[^A-Za-z0-9_-]/gu, '_');

export function deterministicOrder(seed: string, id: string): readonly [Arm, Arm] {
  const prefix = hash('sha256', `${seed}:${id}`, 'hex').slice(0, ORDER_HASH_HEX_LENGTH);
  return Number.parseInt(prefix, HEX_RADIX) % 2 === 0
    ? ['baseline', 'skill']
    : ['skill', 'baseline'];
}

export function verifyStoredFreeze(
  stateDir: string,
  root: string,
): Readonly<{ seed: string; sha256: string }> {
  const freezePath = path.join(stateDir, 'comparison-freeze.locked.json');
  const freeze = readComparisonFreeze(freezePath);
  verifyComparisonFreeze(root, freeze, undefined, { checkCodexCli: false });
  return {
    seed: freeze.answerOrderSeed,
    sha256: hash('sha256', fs.readFileSync(freezePath), 'hex'),
  };
}

function records(value: unknown, key: string): readonly Record<string, unknown>[] {
  if (!isRecord(value) || !Array.isArray(value[key]) || !value[key].every(isRecord)) {
    throw new Error(`Invalid fixture data at ${key}`);
  }
  return value[key];
}

const SKILL_MENTION_NOISE = /[^\p{L}\p{N}.\s]+/gu;

const SKILL_MENTIONS = [
  /(?<![\p{L}\p{N}])feynman(?:\s+\p{L}[\p{L}\p{N}]*){0,2}\s+skill(?![\p{L}\p{N}])/iu,
  /(?<![\p{L}\p{N}])skill\s+feynman(?![\p{L}\p{N}])/iu,
  /(?<![\p{L}\p{N}])навык\p{L}*\s+feynman(?![\p{L}\p{N}])/iu,
  /(?<![\p{L}\p{N}])feynman(?:\s+\p{L}[\p{L}\p{N}]*){0,2}\s+навык\p{L}*(?![\p{L}\p{N}])/iu,
  /skill\.md/iu,
] as const;

export function mentionsFeynmanSkill(answer: string): boolean {
  if (/\$\s*feynman(?![\p{L}\p{N}])/iu.test(answer)) return true;
  const plain = answer.replaceAll(SKILL_MENTION_NOISE, ' ').replaceAll(/\s+/gu, ' ');
  return SKILL_MENTIONS.some((pattern) => pattern.test(plain));
}

function resultRecord(directory: string, taskId: string, arm: Arm): Record<string, unknown> {
  const value = read(path.join(directory, `${taskId}-${arm}.json`));
  const answer = isRecord(value) ? value['answer'] : undefined;
  if (
    !isRecord(value) ||
    value['taskId'] !== taskId ||
    value['arm'] !== arm ||
    value['success'] !== true ||
    typeof answer !== 'string'
  )
    throw new Error(`Missing or unsuccessful generation record: ${taskId}-${arm}`);
  if (mentionsFeynmanSkill(answer))
    throw new Error(
      `Refusing blind judge packet for ${taskId}-${arm}: the answer mentions the Feynman skill`,
    );
  return value;
}

function validateRun(root: string, freezePath: string, resultsDir: string): string {
  const freeze = readComparisonFreeze(freezePath);
  verifyComparisonFreeze(root, freeze, undefined, { checkCodexCli: false });
  const manifest = read(path.join(resultsDir, 'manifest.json'));
  const freezeHash = hash('sha256', fs.readFileSync(freezePath), 'hex');
  if (
    !isRecord(manifest) ||
    manifest['comparison'] !== true ||
    manifest['mode'] !== 'final' ||
    manifest['model'] !== freeze.generatingModel ||
    manifest['reasoning'] !== freeze.reasoning ||
    manifest['comparisonFreezeHash'] !== freezeHash ||
    manifest['sourceHead'] !== freeze.source.head ||
    manifest['sourceTree'] !== freeze.source.tree ||
    manifest['sourceStatus'] !== '' ||
    manifest['generationComplete'] !== true ||
    manifest['fullGenerationComplete'] !== true ||
    manifest['attemptsRecorded'] !== EXPECTED_COMPARISON_CALLS ||
    manifest['selectedModelCalls'] !== EXPECTED_COMPARISON_CALLS ||
    manifest['selectedTaskIds'] !== 'all' ||
    manifest['selectedArms'] !== 'all'
  )
    throw new Error('Generation manifest is incomplete or differs from the frozen comparison');
  return freeze.answerOrderSeed;
}

function buildTaskPacket(
  task: PreparedTask,
  answers: Readonly<{ X: unknown; Y: unknown }>,
  widths: Readonly<{ widthViolationX: boolean; widthViolationY: boolean }>,
): Readonly<Record<string, unknown>> {
  const firstQuestion = task.questions[0];
  const isQuestionTask = firstQuestion?.question === task.prompt;
  return {
    protocol: 1,
    task: {
      id: task.id,
      prompt: task.prompt,
      source: task.source,
      maxColumns: task.maxColumns,
      facts: task.facts,
      answerKey: isQuestionTask ? firstQuestion : null,
      hiddenQuestions: isQuestionTask ? task.questions.slice(1) : task.questions,
      widthViolationX: widths.widthViolationX,
      widthViolationY: widths.widthViolationY,
    },
    answers,
  };
}

function makeTask(task: PreparedTask, dirs: PacketDirs, seed: string): Conditions {
  const [firstArm, secondArm] = deterministicOrder(seed, task.id);
  const first = resultRecord(dirs.resultsDir, task.id, firstArm);
  const second = resultRecord(dirs.resultsDir, task.id, secondArm);
  const widthViolationX = !checkTaskAnswer(task, String(first['answer'])).ok;
  const widthViolationY = !checkTaskAnswer(task, String(second['answer'])).ok;
  const packet = buildTaskPacket(
    task,
    { X: first['answer'], Y: second['answer'] },
    { widthViolationX, widthViolationY },
  );
  for (const judge of ['judge-1', 'judge-2']) {
    write(path.join(dirs.packetDir, judge, `${safeId(task.id)}.json`), packet);
  }
  return { taskId: task.id, X: firstArm, Y: secondArm, widthViolationX, widthViolationY };
}

function makeSuppression(task: SuppressionTask, fixture: unknown, dirs: PacketDirs): void {
  const id = Number(task.id.slice(1));
  const source = records(fixture, 'evals').find((entry) => entry['id'] === id);
  if (!source) throw new Error(`Missing suppression metadata for ${task.id}`);
  const record = resultRecord(dirs.resultsDir, task.id, 'skill');
  const packet = {
    protocol: 1,
    task: {
      id: task.id,
      prompt: task.prompt,
      answerKey: source['answer_key'] ?? null,
      requiredFacts: source['required_facts'] ?? [],
    },
    answer: record['answer'],
  };
  for (const judge of ['judge-1', 'judge-2']) {
    write(path.join(dirs.packetDir, judge, `${safeId(task.id)}.json`), packet);
  }
}

function parseMetadataFacts(
  rawFacts: readonly unknown[],
  taskId: string,
): readonly Readonly<{ id: string; text: string }>[] {
  return rawFacts.map((fact: unknown) => {
    if (!isRecord(fact) || typeof fact['id'] !== 'string' || typeof fact['text'] !== 'string')
      throw new Error(`Invalid frozen fact in ${taskId}`);
    return { id: fact['id'], text: fact['text'] };
  });
}

function parseMetadataQuestions(
  rawQuestions: readonly unknown[],
  taskId: string,
): readonly Readonly<{ question: string; answer: string }>[] {
  return rawQuestions.map((question: unknown) => {
    if (
      !isRecord(question) ||
      typeof question['question'] !== 'string' ||
      typeof question['answer'] !== 'string'
    )
      throw new Error(`Invalid frozen question in ${taskId}`);
    return { question: question['question'], answer: question['answer'] };
  });
}

function loadTaskSet(root: string): readonly PreparedTask[] {
  const unseenJson: unknown = JSON.parse(readUnseenFixture(root));
  const asciiJson: unknown = JSON.parse(readAsciiFixture(root));
  const unseen = parseUnseenFixture(JSON.stringify(unseenJson));
  const ascii = parseAsciiFixture(JSON.stringify(asciiJson));
  const metadata = new Map(
    [...records(unseenJson, 'tasks'), ...records(asciiJson, 'tasks')].map((task) => [
      String(task['id']),
      task,
    ]),
  );
  return [...unseen, ...ascii].map((task) => {
    const source = metadata.get(task.id);
    if (!source || !Array.isArray(source['facts']) || !Array.isArray(source['questions'])) {
      throw new Error(`Missing frozen judge metadata for ${task.id}`);
    }
    return {
      ...task,
      facts: parseMetadataFacts(source['facts'], task.id),
      questions: parseMetadataQuestions(source['questions'], task.id),
    };
  });
}

function assertSeparateDirectories(packetDir: string, stateDir: string): void {
  const inside = (parent: string, child: string): boolean => {
    const relative = path.relative(parent, child);
    return (
      relative === '' ||
      (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative))
    );
  };
  const packet = path.resolve(packetDir);
  const state = path.resolve(stateDir);
  if (inside(packet, state) || inside(state, packet)) {
    throw new Error('The private state and judge handout directories must be separate');
  }
}

function createJudgeDirectories(packetDir: string, stateDir: string): void {
  assertSeparateDirectories(packetDir, stateDir);
  if (fs.existsSync(packetDir) && fs.readdirSync(packetDir).length > 0) {
    throw new Error(`Refusing non-empty packet directory: ${packetDir}`);
  }
  if (fs.existsSync(stateDir) && fs.readdirSync(stateDir).length > 0) {
    throw new Error(`Refusing non-empty state directory: ${stateDir}`);
  }
  fs.mkdirSync(path.join(packetDir, 'judge-1'), { recursive: true, mode: PRIVATE_DIR_MODE });
  fs.mkdirSync(path.join(packetDir, 'judge-2'), { recursive: true, mode: PRIVATE_DIR_MODE });
  fs.mkdirSync(stateDir, { recursive: true, mode: PRIVATE_DIR_MODE });
}

function writeLockedJudgeState(
  paths: PrepareJudgePaths,
  seed: string,
  conditions: readonly Conditions[],
): void {
  const mapping = Object.fromEntries(conditions.map((entry) => [entry.taskId, entry]));
  const frozenBytes = fs.readFileSync(paths.freezePath);
  const freezeHash = hash('sha256', frozenBytes, 'hex');
  fs.writeFileSync(path.join(paths.stateDir, 'comparison-freeze.locked.json'), frozenBytes, {
    flag: 'wx',
    mode: PRIVATE_FILE_MODE,
  });
  write(path.join(paths.stateDir, 'conditions.locked.json'), {
    protocol: 1,
    seed,
    mapping,
    freezeHash,
    sha256: sha256(JSON.stringify(mapping)),
  });
}

export function prepareJudgePackets(paths: PrepareJudgePaths): void {
  const seed = validateRun(paths.root, paths.freezePath, paths.resultsDir);
  createJudgeDirectories(paths.packetDir, paths.stateDir);
  const dirs = { resultsDir: paths.resultsDir, packetDir: paths.packetDir };
  const conditions = loadTaskSet(paths.root).map((task) => makeTask(task, dirs, seed));
  const fixture = read(path.join(paths.root, 'evals/evals.json'));
  const suppressions = parseSuppressionFixture(JSON.stringify(fixture));
  for (const task of suppressions) makeSuppression(task, fixture, dirs);
  writeLockedJudgeState(paths, seed, conditions);
}
