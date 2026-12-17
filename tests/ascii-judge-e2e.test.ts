import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

import {
  COMPARISON_FREEZE_INPUTS,
  COMPARISON_GENERATING_MODEL,
  COMPARISON_JUDGE_MODELS,
  createComparisonFreeze,
  writeComparisonFreeze,
} from '../scripts/ascii-comparison-freeze.ts';
import { REASONING } from '../scripts/ascii-evidence.ts';

const root = mkdtempSync(path.join(os.tmpdir(), 'feynman-judge-e2e-'));
const repoRoot = path.join(root, 'repo');
const isolatedHome = path.join(root, 'git-home');
const stubBin = path.join(root, 'bin');
const gitConfig = path.join(isolatedHome, 'config');
const results = path.join(root, 'results');
const packets = path.join(root, 'packets');
const state = path.join(root, 'private-state');
const freezePath = path.join(root, 'freeze.json');
const fullPrompt = 'Convert all supplied prose into a clear ASCII diagram.';
const judgeCli = path.resolve(import.meta.dirname, '../scripts/ascii-judge.ts');

after(() => {
  rmSync(root, { recursive: true, force: true });
});

function fixtureGitEnvironment(preserveCoverage = false): NodeJS.ProcessEnv {
  return {
    ...Object.fromEntries(
      Object.entries(process.env).filter(
        ([name]) => !name.startsWith('GIT_') && (preserveCoverage || name !== 'NODE_V8_COVERAGE'),
      ),
    ),
    HOME: isolatedHome,
    GIT_CONFIG_GLOBAL: gitConfig,
    GIT_CONFIG_NOSYSTEM: '1',
  };
}

function createGitFixture(args: readonly string[]): string {
  return execFileSync('git', [...args], {
    cwd: repoRoot,
    encoding: 'utf8',
    env: fixtureGitEnvironment(),
  }).trim();
}

function unseenQuestions(id: string, prompt: string, questionTask: boolean) {
  const hidden = {
    question: `Synthetic hidden question ${id}?`,
    answer: `Synthetic hidden answer ${id}.`,
  };
  if (questionTask) return [{ question: prompt, answer: `Synthetic key ${id}.` }, hidden];
  return [
    hidden,
    { question: `Second synthetic hidden question ${id}?`, answer: `Second hidden answer ${id}.` },
  ];
}

function unseenTasks() {
  return Array.from({ length: 12 }, (_, index) => {
    const id = `U${String(index + 1).padStart(2, '0')}`;
    const questionTask = index >= 6;
    const prompt = questionTask ? `Synthetic question ${id}?` : fullPrompt;
    return {
      id,
      prompt,
      source: `Synthetic source text for ${id}.`,
      maxColumns: index === 2 || index === 6 ? 60 : 80,
      facts: [
        { id: 'F1', text: `Synthetic fact one for ${id}.` },
        { id: 'F2', text: `Synthetic fact two for ${id}.` },
      ],
      questions: unseenQuestions(id, prompt, questionTask),
    };
  });
}

function asciiTasks() {
  return Array.from({ length: 14 }, (_, index) => {
    const id = `A${String(index + 1).padStart(2, '0')}`;
    return {
      id,
      prompt: fullPrompt,
      source: `Synthetic regression source ${id}.`,
      maxColumns: index === 12 ? 60 : 80,
      facts: [{ id: 'F1', text: `Synthetic regression fact ${id}.` }],
      questions: [
        { question: `Synthetic regression check ${id}?`, answer: `Synthetic key ${id}.` },
      ],
    };
  });
}

function sourceFiles(): Readonly<Record<string, string>> {
  const unseen = unseenTasks();
  const ascii = asciiTasks();
  const suppressions = Array.from({ length: 20 }, (_, index) => ({
    id: index + 1,
    category: index < 12 ? 'other' : 'should-not-trigger',
    prompt: `Synthetic suppression prompt R${String(index + 1)}?`,
    answer_key: `Synthetic suppression key R${String(index + 1)}.`,
    required_facts: [`Synthetic suppression fact R${String(index + 1)}.`],
  }));
  return {
    'evals/unseen-tasks/U01-U04.json': JSON.stringify(unseen.slice(0, 4)),
    'evals/unseen-tasks/U05-U08.json': JSON.stringify(unseen.slice(4, 8)),
    'evals/unseen-tasks/U09-U12.json': JSON.stringify(unseen.slice(8)),
    'evals/ascii-transformation/A01-A07.json': JSON.stringify(ascii.slice(0, 7)),
    'evals/ascii-transformation/A08-A14.json': JSON.stringify(ascii.slice(7)),
    'evals/evals.json': JSON.stringify({ evals: suppressions }),
  };
}

function writeFrozenProjectFiles(): void {
  mkdirSync(repoRoot);
  mkdirSync(isolatedHome);
  mkdirSync(stubBin);
  writeFileSync(gitConfig, '');
  const codexStub = path.join(stubBin, 'codex');
  writeFileSync(codexStub, '#!/bin/sh\nprintf "codex-cli synthetic-test\n"\n');
  chmodSync(codexStub, 0o755);
  const files = sourceFiles();
  for (const file of COMPARISON_FREEZE_INPUTS) {
    const target = path.join(repoRoot, file);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, files[file] ?? `Synthetic frozen input ${file}.\n`);
  }
}

function setupFrozenProject(): void {
  writeFrozenProjectFiles();
  createGitFixture(['init', '-b', 'main']);
  createGitFixture(['config', 'user.name', 'Synthetic Test']);
  createGitFixture(['config', 'user.email', 'synthetic@example.invalid']);
  createGitFixture(['add', '.']);
  createGitFixture(['commit', '-m', 'synthetic comparison fixture']);
  const freeze = createComparisonFreeze(repoRoot, {
    generatingModel: COMPARISON_GENERATING_MODEL,
    judgeModels: COMPARISON_JUDGE_MODELS,
    answerOrderSeed: 'synthetic-order-seed',
    codexCliVersion: 'codex-cli synthetic-test',
    command: (command, args, cwd) =>
      command === 'codex'
        ? 'codex-cli synthetic-test'
        : execFileSync(command, [...args], {
            cwd,
            encoding: 'utf8',
            env: fixtureGitEnvironment(),
          }).trim(),
  });
  writeComparisonFreeze(freezePath, freeze);
}

function successfulRecord(taskId: string, arm: string): Readonly<Record<string, unknown>> {
  return { taskId, arm, success: true, answer: `Synthetic response for ${taskId}.` };
}

function score(
  facts: Readonly<Record<string, string>>,
  reading: number,
  finalAnswerCorrect: boolean | null,
) {
  return {
    facts,
    unsupportedAdditions: [],
    finalAnswerCorrect,
    instructionViolations: [],
    comprehension: reading,
    readability: reading,
  };
}

type ConditionMapping = Readonly<
  Record<string, { X: 'baseline' | 'skill'; Y: 'baseline' | 'skill' }>
>;

function baselineFactState(fact: string, skillWins: boolean): string {
  return skillWins && fact === 'F1' ? 'missing' : 'present';
}

function pickConditionScore(
  arm: 'baseline' | 'skill',
  pair: Readonly<{ baseline: ReturnType<typeof score>; skill: ReturnType<typeof score> }>,
) {
  return arm === 'baseline' ? pair.baseline : pair.skill;
}

function scoreEntryForTask(id: string, mapping: ConditionMapping) {
  const isUnseen = id.startsWith('U');
  const num = Number(id.slice(1));
  const skillWins = isUnseen && num <= 7;
  const finalAnswer = isUnseen && num >= 7 ? true : null;
  const facts = isUnseen ? ['F1', 'F2'] : ['F1'];
  const pair = {
    baseline: score(
      Object.fromEntries(facts.map((fact) => [fact, baselineFactState(fact, skillWins)])),
      1,
      finalAnswer,
    ),
    skill: score(
      Object.fromEntries(facts.map((fact) => [fact, 'present'])),
      skillWins ? 2 : 1,
      finalAnswer,
    ),
  };
  const condition = mapping[id];
  assert.ok(condition, `missing condition mapping for ${id}`);
  return { X: pickConditionScore(condition.X, pair), Y: pickConditionScore(condition.Y, pair) };
}

function scoresFor(judge: string, ids: readonly string[], mapping: ConditionMapping) {
  return {
    protocol: 1,
    judge,
    lock: true,
    tasks: Object.fromEntries(ids.map((id) => [id, scoreEntryForTask(id, mapping)])),
    suppression: Object.fromEntries(
      Array.from({ length: 8 }, (_, index) => [
        `R${String(index + 13)}`,
        { passes: true, wrongFacts: [], instructionViolations: [], hasDiagramFrameOrTable: false },
      ]),
    ),
  };
}

function runJudge(...args: string[]): void {
  execFileSync(process.execPath, [judgeCli, ...args], {
    cwd: repoRoot,
    stdio: 'pipe',
    env: {
      ...fixtureGitEnvironment(true),
      PATH: `${stubBin}${path.delimiter}${process.env['PATH'] ?? ''}`,
    },
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readRecord(file: string): Record<string, unknown> {
  const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'));
  assert.ok(isRecord(parsed));
  return parsed;
}

function readConditionMap(
  value: unknown,
): Record<string, { X: 'baseline' | 'skill'; Y: 'baseline' | 'skill' }> {
  assert.ok(isRecord(value));
  return Object.fromEntries(
    Object.entries(value).map(([id, condition]) => {
      assert.ok(isRecord(condition));
      assert.ok(condition['X'] === 'baseline' || condition['X'] === 'skill');
      assert.ok(condition['Y'] === 'baseline' || condition['Y'] === 'skill');
      return [id, { X: condition['X'], Y: condition['Y'] }];
    }),
  );
}

function syntheticManifestPayload() {
  return {
    comparison: true,
    mode: 'final',
    model: COMPARISON_GENERATING_MODEL,
    reasoning: REASONING,
    comparisonFreezeHash: createHash('sha256').update(readFileSync(freezePath)).digest('hex'),
    sourceHead: createGitFixture(['rev-parse', 'HEAD']),
    sourceTree: createGitFixture(['rev-parse', 'HEAD^{tree}']),
    sourceStatus: '',
    generationComplete: true,
    fullGenerationComplete: true,
    attemptsRecorded: 60,
    selectedModelCalls: 60,
    selectedTaskIds: 'all',
    selectedArms: 'all',
  };
}

function writeSyntheticResults(): void {
  const calls = [
    ...unseenTasks().flatMap((task) => [`${task.id}-baseline`, `${task.id}-skill`]),
    ...asciiTasks().flatMap((task) => [`${task.id}-baseline`, `${task.id}-skill`]),
    ...Array.from({ length: 8 }, (_, index) => `R${String(index + 13)}-skill`),
  ];
  mkdirSync(results);
  for (const call of calls) {
    const [taskId, arm] = call.split('-');
    if (taskId === undefined || arm === undefined)
      throw new Error(`Invalid synthetic call ${call}`);
    writeFileSync(
      path.join(results, `${call}.json`),
      JSON.stringify(successfulRecord(taskId, arm)),
    );
  }
  writeFileSync(path.join(results, 'manifest.json'), JSON.stringify(syntheticManifestPayload()));
}

function assertPrepareGuardsAndPackets(): void {
  assert.throws(() => {
    runJudge('prepare', repoRoot, freezePath, results, packets, path.join(packets, 'private'));
  });
  const contaminatedRecord = path.join(results, 'U01-skill.json');
  const pristineRecord = readFileSync(contaminatedRecord, 'utf8');
  writeFileSync(
    contaminatedRecord,
    JSON.stringify({
      ...successfulRecord('U01', 'skill'),
      answer: 'I’m using the Feynman skill to answer.',
    }),
  );
  assert.throws(() => {
    runJudge(
      'prepare',
      repoRoot,
      freezePath,
      results,
      path.join(root, 'contaminated-packets'),
      path.join(root, 'contaminated-state'),
    );
  }, /mentions the Feynman skill/u);
  writeFileSync(contaminatedRecord, pristineRecord);
  runJudge('prepare', repoRoot, freezePath, results, packets, state);
}

function assertPreparedPackets(): void {
  const uQuestion = readRecord(path.join(packets, 'judge-1', 'U07.json'));
  const uTask = uQuestion['task'];
  assert.ok(
    isRecord(uTask) && isRecord(uTask['answerKey']) && Array.isArray(uTask['hiddenQuestions']),
  );
  assert.equal(uTask['answerKey']['question'], 'Synthetic question U07?');
  assert.equal(uTask['hiddenQuestions'].length, 1);
  const serialized = JSON.stringify(uQuestion);
  assert.equal(serialized.includes('synthetic-order-seed'), false);
  assert.equal(serialized.includes('baseline'), false);
  assert.equal(serialized.includes('skill'), false);
  const conversionTask = readRecord(path.join(packets, 'judge-1', 'A13.json'))['task'];
  assert.ok(isRecord(conversionTask) && Array.isArray(conversionTask['hiddenQuestions']));
  assert.equal(conversionTask['answerKey'], null);
  assert.equal(conversionTask['hiddenQuestions'].length, 1);
  assert.equal(existsSync(path.join(packets, 'conditions.locked.json')), false);
  assert.equal(existsSync(path.join(packets, 'comparison-freeze.locked.json')), false);
}

function assertFinishRejectedWithoutReport(): void {
  assert.throws(() => {
    runJudge('finish', packets, state, repoRoot);
  });
  assert.equal(existsSync(path.join(state, 'report.json')), false);
}

function assertFinishTamperGuards(): void {
  const conditionPath = path.join(state, 'conditions.locked.json');
  const originalConditions = readFileSync(conditionPath, 'utf8');
  const frozenReadme = readFileSync(path.join(repoRoot, 'README.md'), 'utf8');
  writeFileSync(path.join(repoRoot, 'README.md'), `${frozenReadme}edited after freeze\n`);
  assertFinishRejectedWithoutReport();
  writeFileSync(path.join(repoRoot, 'README.md'), frozenReadme);

  const wrongSeed: unknown = JSON.parse(originalConditions);
  assert.ok(isRecord(wrongSeed));
  wrongSeed['seed'] = 'different-seed';
  writeFileSync(conditionPath, JSON.stringify(wrongSeed));
  assertFinishRejectedWithoutReport();

  const tampered: unknown = JSON.parse(originalConditions);
  assert.ok(isRecord(tampered) && isRecord(tampered['mapping']));
  const first = tampered['mapping']['U01'];
  assert.ok(isRecord(first));
  first['X'] = first['X'] === 'baseline' ? 'skill' : 'baseline';
  writeFileSync(conditionPath, JSON.stringify(tampered));
  assertFinishRejectedWithoutReport();
  writeFileSync(conditionPath, originalConditions);
}

function assertFinalReport(report: Record<string, unknown>): void {
  assert.equal(report['pass'], true, JSON.stringify(report));
  assert.ok(
    isRecord(report['totals']) &&
      isRecord(report['totals']['U']) &&
      isRecord(report['totals']['A']),
  );
  assert.deepEqual(report['totals']['U'], {
    wins: 7,
    ties: 5,
    losses: 0,
    baselineReading: 48,
    skillReading: 76,
  });
  assert.deepEqual(report['totals']['A'], {
    wins: 0,
    ties: 14,
    losses: 0,
    baselineReading: 56,
    skillReading: 56,
  });
  assert.ok(isRecord(report['suppression']));
  assert.equal(
    Object.values(report['suppression']).filter((item) => isRecord(item) && item['passes'] === true)
      .length,
    8,
  );
  assert.ok(isRecord(report['scoreFiles']));
  assert.match(String(report['scoreFiles']['judge1']), /^[a-f0-9]{64}$/u);
}

test('synthetic frozen run prepares two blind packets and enforces both judge locks', () => {
  setupFrozenProject();
  writeSyntheticResults();
  assertPrepareGuardsAndPackets();
  assertPreparedPackets();
  const ids = [...unseenTasks().map((task) => task.id), ...asciiTasks().map((task) => task.id)];
  const mapping = readConditionMap(
    readRecord(path.join(state, 'conditions.locked.json'))['mapping'],
  );
  mkdirSync(path.join(packets, 'judge-1'), { recursive: true });
  mkdirSync(path.join(packets, 'judge-2'), { recursive: true });
  writeFileSync(
    path.join(packets, 'judge-1', 'scores.locked.json'),
    JSON.stringify(scoresFor('judge-1', ids, mapping)),
  );
  assertFinishRejectedWithoutReport();
  writeFileSync(
    path.join(packets, 'judge-2', 'scores.locked.json'),
    JSON.stringify(scoresFor('judge-2', ids, mapping)),
  );
  assertFinishTamperGuards();
  runJudge('finish', packets, state, repoRoot);
  assertFinalReport(readRecord(path.join(state, 'report.json')));
  assert.throws(() => {
    runJudge('finish', packets, state, repoRoot);
  });
});
