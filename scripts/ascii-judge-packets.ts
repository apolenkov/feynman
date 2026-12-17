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
import { parseUnseenFixture } from './ascii-comparison-plan.ts';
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

const read = (file: string): unknown => JSON.parse(fs.readFileSync(file, 'utf8')) as unknown;
const write = (file: string, value: unknown): void => {
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
};
const sha256 = (value: string): string => hash('sha256', value, 'hex');
const safeId = (value: string): string => value.replaceAll(/[^A-Za-z0-9_-]/gu, '_');

export function deterministicOrder(seed: string, id: string): readonly [Arm, Arm] {
  return Number.parseInt(hash('sha256', `${seed}:${id}`, 'hex').slice(0, 8), 16) % 2 === 0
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
    manifest['attemptsRecorded'] !== 60 ||
    manifest['selectedModelCalls'] !== 60 ||
    manifest['selectedTaskIds'] !== 'all' ||
    manifest['selectedArms'] !== 'all'
  )
    throw new Error('Generation manifest is incomplete or differs from the frozen comparison');
  return freeze.answerOrderSeed;
}

function makeTask(
  task: PreparedTask,
  resultsDir: string,
  packetDir: string,
  seed: string,
): Conditions {
  const order = deterministicOrder(seed, task.id);
  const [firstArm, secondArm] = order;
  const first = resultRecord(resultsDir, task.id, firstArm);
  const second = resultRecord(resultsDir, task.id, secondArm);
  const firstWidth = checkTaskAnswer(task, String(first['answer']));
  const secondWidth = checkTaskAnswer(task, String(second['answer']));
  const firstQuestion = task.questions[0];
  const isQuestionTask = firstQuestion?.question === task.prompt;
  const packet = {
    protocol: 1,
    task: {
      id: task.id,
      prompt: task.prompt,
      source: task.source,
      maxColumns: task.maxColumns,
      facts: task.facts,
      answerKey: isQuestionTask ? firstQuestion : null,
      hiddenQuestions: isQuestionTask ? task.questions.slice(1) : task.questions,
      widthViolationX: !firstWidth.ok,
      widthViolationY: !secondWidth.ok,
    },
    answers: { X: first['answer'], Y: second['answer'] },
  };
  for (const judge of ['judge-1', 'judge-2']) {
    write(path.join(packetDir, judge, `${safeId(task.id)}.json`), packet);
  }
  return {
    taskId: task.id,
    X: firstArm,
    Y: secondArm,
    widthViolationX: !firstWidth.ok,
    widthViolationY: !secondWidth.ok,
  };
}

function makeSuppression(
  task: SuppressionTask,
  fixture: unknown,
  resultsDir: string,
  packetDir: string,
): void {
  const id = Number(task.id.slice(1));
  const source = records(fixture, 'evals').find((entry) => entry['id'] === id);
  if (!source) throw new Error(`Missing suppression metadata for ${task.id}`);
  const record = resultRecord(resultsDir, task.id, 'skill');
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
    write(path.join(packetDir, judge, `${safeId(task.id)}.json`), packet);
  }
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
    const facts = source['facts'].map((fact: unknown) => {
      if (!isRecord(fact) || typeof fact['id'] !== 'string' || typeof fact['text'] !== 'string')
        throw new Error(`Invalid frozen fact in ${task.id}`);
      return { id: fact['id'], text: fact['text'] };
    });
    const questions = source['questions'].map((question: unknown) => {
      if (
        !isRecord(question) ||
        typeof question['question'] !== 'string' ||
        typeof question['answer'] !== 'string'
      )
        throw new Error(`Invalid frozen question in ${task.id}`);
      return { question: question['question'], answer: question['answer'] };
    });
    return { ...task, facts, questions };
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

export function prepareJudgePackets(
  root: string,
  freezePath: string,
  resultsDir: string,
  packetDir: string,
  stateDir: string,
): void {
  const seed = validateRun(root, freezePath, resultsDir);
  assertSeparateDirectories(packetDir, stateDir);
  if (fs.existsSync(packetDir) && fs.readdirSync(packetDir).length > 0) {
    throw new Error(`Refusing non-empty packet directory: ${packetDir}`);
  }
  if (fs.existsSync(stateDir) && fs.readdirSync(stateDir).length > 0) {
    throw new Error(`Refusing non-empty state directory: ${stateDir}`);
  }
  fs.mkdirSync(path.join(packetDir, 'judge-1'), { recursive: true, mode: 0o700 });
  fs.mkdirSync(path.join(packetDir, 'judge-2'), { recursive: true, mode: 0o700 });
  fs.mkdirSync(stateDir, { recursive: true, mode: 0o700 });
  const conditions = loadTaskSet(root).map((task) => makeTask(task, resultsDir, packetDir, seed));
  const fixture = read(path.join(root, 'evals/evals.json'));
  const suppressions = parseSuppressionFixture(JSON.stringify(fixture));
  for (const task of suppressions) makeSuppression(task, fixture, resultsDir, packetDir);
  const mapping = Object.fromEntries(conditions.map((entry) => [entry.taskId, entry]));
  const frozenBytes = fs.readFileSync(freezePath);
  const freezeHash = hash('sha256', frozenBytes, 'hex');
  fs.writeFileSync(path.join(stateDir, 'comparison-freeze.locked.json'), frozenBytes, {
    flag: 'wx',
    mode: 0o600,
  });
  write(path.join(stateDir, 'conditions.locked.json'), {
    protocol: 1,
    seed,
    mapping,
    freezeHash,
    sha256: sha256(JSON.stringify(mapping)),
  });
}
