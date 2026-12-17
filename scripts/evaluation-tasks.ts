import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { errorFromUnknown, errorMessage, finishCleanup } from './cleanup-error.ts';

export const USEFULNESS_PREAMBLE =
  'These facts completely define the fictional system for this task.';
export const COMMON_INSTRUCTION =
  'Answer the user using only the supplied facts. Do not call tools.';
export const EXPECTED_ATTEMPTS = 96;

const ORIGINAL_TASK_COUNT = 20;
const USEFULNESS_TASK_COUNT = 12;
const USEFULNESS_TASK_ID_OFFSET = 21;
const CODEX_HOME_MODE = 0o700;
const AUTH_FILE_MODE = 0o600;
const ATTEMPT_TIMEOUT_MS = 120_000;
const MAX_ATTEMPT_BYTES = 4_194_304;

export interface EvaluationTask {
  readonly id: number;
  readonly sourceTaskId: number | string;
  readonly suite: 'regression' | 'usefulness';
  readonly prompt: string;
}

interface UsefulnessFact {
  readonly id: string;
  readonly text: string;
}

export interface EvaluationCommandResult {
  readonly status: number | null;
  readonly signal: NodeJS.Signals | null;
  readonly stdout: string;
  readonly stderr: string;
  readonly error?: Error;
}

export type EvaluationCommandRunner = (
  command: string,
  args: readonly string[],
  options: Readonly<{
    cwd?: string;
    encoding: 'utf8';
    env?: Readonly<NodeJS.ProcessEnv>;
    timeout?: number;
    maxBuffer?: number;
  }>,
) => EvaluationCommandResult;

export interface EvaluationConditions {
  readonly baseline: string;
  readonly skill: string;
  readonly hook: string;
}

export interface AttemptRuntime {
  readonly model: string;
  readonly output: string;
  readonly temporaryRoot: string;
  readonly authSource: string;
  readonly environment: Readonly<NodeJS.ProcessEnv>;
  readonly network: Readonly<NodeJS.ProcessEnv>;
  readonly runner: EvaluationCommandRunner;
  readonly onProgress: (line: string) => void;
  readonly removeTemporaryHome: (home: string) => void;
}

export interface AttemptSpec {
  readonly task: EvaluationTask;
  readonly repetition: number;
  readonly condition: keyof EvaluationConditions;
  readonly instructions: string;
}

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export const sha256 = (text: string | Buffer): string =>
  createHash('sha256').update(text).digest('hex');

export function formatResultDiagnostic(
  result: EvaluationCommandResult,
  signalPrefix: string,
): string {
  return [
    result.error?.message ?? '',
    result.signal === null ? '' : `${signalPrefix}${result.signal}`,
    result.stderr,
    result.stdout,
  ]
    .filter((part) => part.length > 0)
    .join('\n');
}

export function parseOriginalTasks(text: string): readonly EvaluationTask[] {
  const parsed: unknown = JSON.parse(text);
  if (
    !record(parsed) ||
    !Array.isArray(parsed['evals']) ||
    parsed['evals'].length !== ORIGINAL_TASK_COUNT
  )
    throw new Error('Expected the frozen 20-task evaluation set');
  return parsed['evals'].map((task: unknown, index): EvaluationTask => {
    if (!record(task) || task['id'] !== index + 1 || typeof task['prompt'] !== 'string')
      throw new Error('Invalid evaluation task');
    return {
      id: task['id'],
      sourceTaskId: task['id'],
      suite: 'regression',
      prompt: task['prompt'],
    };
  });
}

function usefulnessPrompt(task: Record<string, unknown>, facts: readonly UsefulnessFact[]): string {
  const prompt = task['prompt'];
  const question = task['comprehensionQuestion'];
  if (typeof prompt !== 'string' || typeof question !== 'string')
    throw new Error('Invalid usefulness evaluation task');
  return `${USEFULNESS_PREAMBLE}\n\n${prompt}\n\n${facts.map(({ id, text }) => `${id}: ${text}`).join('\n')}\n\nComprehension question: ${question}`;
}

function parseUsefulnessTask(task: unknown, index: number): EvaluationTask {
  if (!record(task) || task['id'] !== `N${String(index + 1).padStart(2, '0')}`)
    throw new Error('Invalid usefulness evaluation task ID sequence');
  if (!Array.isArray(task['facts']) || task['facts'].length === 0)
    throw new Error('Invalid usefulness evaluation task facts');
  const facts = task['facts'].map((fact: unknown): UsefulnessFact => {
    if (!record(fact) || typeof fact['id'] !== 'string' || typeof fact['text'] !== 'string')
      throw new Error('Invalid usefulness evaluation fact');
    return { id: fact['id'], text: fact['text'] };
  });
  if (
    !Array.isArray(task['requiredFactIds']) ||
    !task['requiredFactIds'].every((id) => typeof id === 'string') ||
    typeof task['answerKey'] !== 'string'
  ) {
    throw new Error('Invalid usefulness evaluation grading data');
  }
  return {
    id: index + USEFULNESS_TASK_ID_OFFSET,
    sourceTaskId: task['id'],
    suite: 'usefulness',
    prompt: usefulnessPrompt(task, facts),
  };
}

export function parseUsefulnessTasks(text: string): readonly EvaluationTask[] {
  const parsed: unknown = JSON.parse(text);
  if (
    !record(parsed) ||
    !Array.isArray(parsed['tasks']) ||
    parsed['tasks'].length !== USEFULNESS_TASK_COUNT
  )
    throw new Error('Expected the frozen 12-task usefulness set');
  return parsed['tasks'].map(parseUsefulnessTask);
}

function parseEvents(stdout: string): readonly unknown[] {
  if (stdout.trim().length === 0) return [];
  return stdout
    .trim()
    .split('\n')
    .filter((line) => line.length > 0)
    .map((line): unknown => JSON.parse(line));
}

function attemptArgs(model: string, home: string, spec: AttemptSpec): readonly string[] {
  const baseFlags = [
    'exec',
    '--ignore-user-config',
    '--ignore-rules',
    '--ephemeral',
    '--skip-git-repo-check',
  ];
  return [
    ...baseFlags,
    '--sandbox',
    'read-only',
    '--json',
    '-m',
    model,
    '-c',
    'model_reasoning_effort="medium"',
    '-c',
    `developer_instructions=${JSON.stringify(`${COMMON_INSTRUCTION}\n${spec.instructions}`)}`,
    '-C',
    home,
    spec.task.prompt,
  ];
}

function extractAttemptMetrics(stdout: string): Readonly<{
  answer: string;
  usedTools: boolean;
  completion: Readonly<Record<string, unknown>> | undefined;
}> {
  const events = parseEvents(stdout);
  const messages = events
    .filter(record)
    .filter((event) => event['type'] === 'item.completed')
    .map((event) => event['item'])
    .filter(record);
  const texts = messages
    .filter((item) => item['type'] === 'agent_message')
    .map((item) => item['text']);
  return {
    answer: texts.every((text) => typeof text === 'string') ? texts.join('\n') : '',
    usedTools: messages.some(
      (item) => !['agent_message', 'reasoning'].includes(String(item['type'])),
    ),
    completion: events.filter(record).find((event) => event['type'] === 'turn.completed'),
  };
}

function buildAttemptSummary(
  id: string,
  spec: AttemptSpec,
  outcome: Readonly<{ result: EvaluationCommandResult; elapsedMs: number }>,
): Readonly<{ summary: Record<string, unknown>; success: boolean }> {
  const { result, elapsedMs } = outcome;
  const { answer, usedTools, completion } = extractAttemptMetrics(result.stdout);
  const success =
    result.status === 0 && completion !== undefined && answer.trim().length > 0 && !usedTools;
  const summary: Record<string, unknown> = {
    id,
    taskId: spec.task.id,
    sourceTaskId: spec.task.sourceTaskId,
    suite: spec.task.suite,
    repetition: spec.repetition,
    condition: spec.condition,
    success,
    usedTools,
    status: result.status,
    signal: result.signal,
    error: result.error?.message ?? null,
    elapsedMs,
    promptHash: sha256(spec.task.prompt),
    answer,
    answerLength: Array.from(answer).length,
    usage: completion?.['usage'] ?? 'unavailable',
  };
  return { success, summary };
}

function prepareAttemptCodexHome(home: string, authSource: string): string {
  const codexHome = path.join(home, '.codex');
  fs.mkdirSync(codexHome, { mode: CODEX_HOME_MODE });
  const temporaryAuth = path.join(codexHome, 'auth.json');
  fs.copyFileSync(authSource, temporaryAuth);
  fs.chmodSync(temporaryAuth, AUTH_FILE_MODE);
  return codexHome;
}

function writeAttemptFiles(
  id: string,
  context: Readonly<{ runtime: AttemptRuntime; spec: AttemptSpec }>,
  outcome: Readonly<{ result: EvaluationCommandResult; elapsedMs: number }>,
): void {
  const { runtime, spec } = context;
  fs.writeFileSync(path.join(runtime.output, `${id}.events.jsonl`), outcome.result.stdout);
  fs.writeFileSync(path.join(runtime.output, `${id}.stderr.txt`), outcome.result.stderr);
  const { summary, success } = buildAttemptSummary(id, spec, outcome);
  fs.writeFileSync(
    path.join(runtime.output, `${id}.json`),
    `${JSON.stringify(summary, null, 2)}\n`,
  );
  runtime.onProgress(`${id}: ${success ? 'recorded' : 'FAILED'}`);
  if (!success) throw new Error(`Evaluation stopped after failed attempt ${id}; evidence retained`);
}

function executeAttemptInHome(
  id: string,
  home: string,
  context: Readonly<{ runtime: AttemptRuntime; spec: AttemptSpec }>,
): void {
  const { runtime, spec } = context;
  const codexHome = prepareAttemptCodexHome(home, runtime.authSource);
  const started = performance.now();
  const env = {
    PATH: runtime.environment['PATH'],
    HOME: home,
    CODEX_HOME: codexHome,
    NO_COLOR: '1',
    ...runtime.network,
  };
  const result = runtime.runner('codex', attemptArgs(runtime.model, home, spec), {
    encoding: 'utf8',
    env,
    timeout: ATTEMPT_TIMEOUT_MS,
    maxBuffer: MAX_ATTEMPT_BYTES,
  });
  writeAttemptFiles(id, context, { result, elapsedMs: Math.round(performance.now() - started) });
}

export function runEvaluationAttempt(runtime: AttemptRuntime, spec: AttemptSpec): void {
  const id = `${String(spec.task.id)}-${String(spec.repetition)}-${spec.condition}`;
  const home = fs.mkdtempSync(path.join(runtime.temporaryRoot, 'feynman-eval-'));
  let primaryError: Error | undefined;
  try {
    executeAttemptInHome(id, home, { runtime, spec });
  } catch (error) {
    primaryError = errorFromUnknown(error);
  }
  finishCleanup(
    primaryError,
    () => {
      runtime.removeTemporaryHome(home);
    },
    errorMessage,
    'temporary-home cleanup also failed',
    true,
  );
}
