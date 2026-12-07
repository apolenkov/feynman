#!/usr/bin/env node
/* eslint-disable max-lines -- Target-architecture moved task parsing out and keeps the outer
   schedule and cleanup of runEvaluation intact. Test: tests/evaluation-runner.test.ts. */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createHash } from 'node:crypto';
import { type SpawnSyncReturns, spawnSync } from 'node:child_process';
import { readRulesForIntensity } from '../lib/state/rules.ts';
import {
  parseOriginalTasks,
  parseUsefulnessTasks,
  USEFULNESS_PREAMBLE,
  record,
} from './evaluation-tasks.ts';
import { pathToFileURL } from 'node:url';

const COMMON = 'Answer the user using only the supplied facts. Do not call tools.';

/* eslint-disable feynman/no-local-mutation -- A newly created cryptographic digest builder consumes
   one artifact and exposes only the finalized digest. Test: tests/evaluation-runner.test.ts. */
const hash = (text: string | Buffer): string => createHash('sha256').update(text).digest('hex');
/* eslint-enable feynman/no-local-mutation */

function runnerHash(): string {
  const modules = [
    path.resolve(import.meta.dirname, '../lib/state/model.ts'),
    path.resolve(import.meta.dirname, '../lib/state/rules.ts'),
    import.meta.filename,
    path.resolve(import.meta.dirname, 'evaluation-tasks.ts'),
  ];
  const sourceHashes = modules.map((file) => hash(fs.readFileSync(file)));
  return hash(sourceHashes.join(''));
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

export interface EvaluationOptions {
  readonly model: string;
  readonly outputDirectory: string;
  readonly root?: string;
  readonly authSource?: string;
  readonly temporaryRoot?: string;
  readonly runCommand?: EvaluationCommandRunner;
  readonly now?: () => Date;
  readonly environment?: Readonly<NodeJS.ProcessEnv>;
  readonly onProgress?: (line: string) => void;
  readonly removeTemporaryHome?: (home: string) => void;
}

function textOutput(value: string | Buffer | null): string {
  return typeof value === 'string' ? value : (value?.toString() ?? '');
}

export function runEvaluationCommand(
  command: string,
  args: readonly string[],
  options: Parameters<EvaluationCommandRunner>[2],
): EvaluationCommandResult {
  const spawnOptions =
    options.env === undefined ? options : { ...options, env: { ...options.env } };
  const result: SpawnSyncReturns<string | Buffer> = spawnSync(command, args, spawnOptions);
  return {
    status: result.status,
    signal: result.signal,
    stdout: textOutput(result.stdout),
    stderr: textOutput(result.stderr),
    ...(result.error === undefined ? {} : { error: result.error }),
  };
}

function checkedGit(
  runner: EvaluationCommandRunner,
  root: string,
  args: readonly string[],
): string {
  const result = runner('git', args, { cwd: root, encoding: 'utf8' });
  if (result.status !== 0 || result.error !== undefined || result.signal !== null) {
    const diagnostic = [
      result.error?.message ?? '',
      result.signal === null ? '' : `signal ${result.signal}`,
      result.stderr,
      result.stdout,
    ]
      .filter((part) => part.length > 0)
      .join('\n');
    throw new Error(
      `Cannot identify source revision${diagnostic.length > 0 ? `:\n${diagnostic}` : ''}`,
    );
  }
  return result.stdout.trim();
}

function readConditions(root: string) {
  const skill = fs.readFileSync(path.join(root, 'plugins/feynman/skills/feynman/SKILL.md'), 'utf8');
  const hook = readRulesForIntensity(
    fs.readFileSync(path.join(root, 'rules/feynman-contract.md'), 'utf8'),
    'full',
  );
  if (hook.length === 0) throw new Error('Missing full-intensity Contract');
  return { baseline: '', skill, hook };
}

type Conditions = ReturnType<typeof readConditions>;

function parseEvents(stdout: string): readonly unknown[] {
  if (stdout.trim().length === 0) return [];
  return stdout
    .trim()
    .split('\n')
    .filter((line) => line.length > 0)
    .map((line): unknown => JSON.parse(line));
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/* eslint-disable-next-line max-lines-per-function -- Outer schedule and cleanup kept intact per
   target-architecture; the per-attempt operation is named runAttempt. Test:
   tests/evaluation-lifecycle.test.ts. */
export function runEvaluation(options: Readonly<EvaluationOptions>): void {
  const root = options.root ?? path.resolve(import.meta.dirname, '..');
  const output = path.resolve(options.outputDirectory);
  const runner = options.runCommand ?? runEvaluationCommand;
  const now = options.now ?? (() => new Date());
  const environment = options.environment ?? process.env;
  const temporaryRoot = options.temporaryRoot ?? os.tmpdir();
  const onProgress = options.onProgress ?? ((line: string) => process.stdout.write(`${line}\n`));
  const removeTemporaryHome =
    options.removeTemporaryHome ??
    ((home: string) => {
      fs.rmSync(home, { recursive: true, force: true });
    });
  const authSource =
    options.authSource ??
    path.join(environment['CODEX_HOME'] ?? path.join(os.homedir(), '.codex'), 'auth.json');
  fs.mkdirSync(output);
  const originalTasksText = fs.readFileSync(path.join(root, 'evals/evals.json'), 'utf8');
  const usefulnessTasksText = fs.readFileSync(path.join(root, 'evals/usefulness.json'), 'utf8');
  const tasks = [
    ...parseOriginalTasks(originalTasksText),
    ...parseUsefulnessTasks(usefulnessTasksText),
  ];
  const conditions = readConditions(root);
  const entries = [
    ['baseline', conditions.baseline],
    ['skill', conditions.skill],
    ['hook', conditions.hook],
  ] as const;
  const version = runner('codex', ['--version'], { encoding: 'utf8' });
  if (version.status !== 0 || version.error !== undefined || version.signal !== null) {
    const diagnostic = [
      version.error?.message ?? '',
      version.signal === null ? '' : `terminated by signal: ${version.signal}`,
      version.stderr,
      version.stdout,
    ]
      .filter((part) => part.length > 0)
      .join('\n');
    throw new Error(`Codex CLI is unavailable${diagnostic.length > 0 ? `:\n${diagnostic}` : ''}`);
  }
  const sourceHead = checkedGit(runner, root, ['rev-parse', 'HEAD']);
  const sourceStatus = checkedGit(runner, root, [
    'status',
    '--porcelain=v1',
    '--untracked-files=all',
  ]);
  if (sourceStatus.length > 0) throw new Error('Evaluation requires a clean source revision');
  const sourceDiff = checkedGit(runner, root, ['diff', 'HEAD', '--binary']);
  if (sourceDiff.length > 0) throw new Error('Evaluation requires a clean source revision');
  const manifest = {
    protocol: 2,
    model: options.model,
    reasoning: 'medium',
    sourceHead,
    sourceDiffHash: hash(sourceDiff),
    runnerHash: runnerHash(),
    originalTasksHash: hash(originalTasksText),
    usefulnessTasksHash: hash(usefulnessTasksText),
    usefulnessPromptTemplateHash: hash(
      `${USEFULNESS_PREAMBLE}\n\n{prompt}\n\n{facts}\n\nComprehension question: {comprehensionQuestion}`,
    ),
    codexVersion: version.stdout.trim(),
    startedAt: now().toISOString(),
    repetitions: 1,
    expectedAttempts: 96,
    delivery: 'Direct developer-instruction injection; does not establish skill discovery',
    instructions: Object.fromEntries(
      entries.map(([name, instruction]) => [name, hash(`${COMMON}\n${instruction}`)]),
    ),
  };
  fs.writeFileSync(path.join(output, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  fs.writeFileSync(path.join(output, 'original-tasks.json'), originalTasksText);
  fs.writeFileSync(path.join(output, 'usefulness-tasks.json'), usefulnessTasksText);
  fs.writeFileSync(
    path.join(output, 'instructions.json'),
    `${JSON.stringify(conditions, null, 2)}\n`,
  );
  const network = Object.fromEntries(
    Object.entries(environment).filter(([name]) =>
      /^(HTTPS?_PROXY|ALL_PROXY|NO_PROXY|https?_proxy|all_proxy|no_proxy|SSL_CERT_FILE|SSL_CERT_DIR|NODE_EXTRA_CA_CERTS)$/.test(
        name,
      ),
    ),
  );
  /* eslint-disable feynman/no-local-mutation -- The per-attempt catch slot preserves the original
     model-attempt failure when isolated-home cleanup also fails; raw attempt artifacts remain
     available. Test: tests/evaluation-runner.test.ts. */
  /* eslint-disable-next-line max-lines-per-function -- Named per-attempt operation inside
     runEvaluation, as target-architecture prescribes; it shares the run state it closes over. Test:
     tests/evaluation-runner.test.ts. */
  function runAttempt(
    task: (typeof tasks)[number],
    repetition: number,
    condition: keyof Conditions,
    instructions: string,
  ): void {
    const id = `${task.id}-${repetition}-${condition}`;
    const home = fs.mkdtempSync(path.join(temporaryRoot, 'feynman-eval-'));
    const codexHome = path.join(home, '.codex');
    fs.mkdirSync(codexHome, { mode: 0o700 });
    const started = performance.now();
    let primaryError: unknown;
    try {
      const temporaryAuth = path.join(codexHome, 'auth.json');
      fs.copyFileSync(authSource, temporaryAuth);
      fs.chmodSync(temporaryAuth, 0o600);
      const result = runner(
        'codex',
        [
          'exec',
          '--ignore-user-config',
          '--ignore-rules',
          '--ephemeral',
          '--skip-git-repo-check',
          '--sandbox',
          'read-only',
          '--json',
          '-m',
          options.model,
          '-c',
          'model_reasoning_effort="medium"',
          '-c',
          `developer_instructions=${JSON.stringify(`${COMMON}\n${instructions}`)}`,
          '-C',
          home,
          task.prompt,
        ],
        {
          encoding: 'utf8',
          env: {
            PATH: environment['PATH'],
            HOME: home,
            CODEX_HOME: codexHome,
            NO_COLOR: '1',
            ...network,
          },
          timeout: 120_000,
          maxBuffer: 4 * 1024 * 1024,
        },
      );
      fs.writeFileSync(path.join(output, `${id}.events.jsonl`), result.stdout);
      fs.writeFileSync(path.join(output, `${id}.stderr.txt`), result.stderr);
      const events = parseEvents(result.stdout);
      const messages = events
        .filter(record)
        .filter((event) => event['type'] === 'item.completed')
        .map((event) => event['item'])
        .filter(record);
      const texts = messages
        .filter((item) => item['type'] === 'agent_message')
        .map((item) => item['text']);
      const answer = texts.every((text) => typeof text === 'string') ? texts.join('\n') : '';
      const completion = events.filter(record).find((event) => event['type'] === 'turn.completed');
      const usedTools = messages.some(
        (item) => !['agent_message', 'reasoning'].includes(String(item['type'])),
      );
      const success =
        result.status === 0 && completion !== undefined && answer.trim().length > 0 && !usedTools;
      const summary = {
        id,
        taskId: task.id,
        sourceTaskId: task.sourceTaskId,
        suite: task.suite,
        repetition,
        condition,
        success,
        usedTools,
        status: result.status,
        signal: result.signal,
        error: result.error?.message ?? null,
        elapsedMs: Math.round(performance.now() - started),
        promptHash: hash(task.prompt),
        answer,
        answerLength: Array.from(answer).length,
        usage: completion?.['usage'] ?? 'unavailable',
      };
      fs.writeFileSync(path.join(output, `${id}.json`), `${JSON.stringify(summary, null, 2)}\n`);
      onProgress(`${id}: ${success ? 'recorded' : 'FAILED'}`);
      if (!success)
        throw new Error(`Evaluation stopped after failed attempt ${id}; evidence retained`);
    } catch (error) {
      primaryError = error;
      throw error;
    } finally {
      try {
        removeTemporaryHome(home);
      } catch (cleanupError) {
        if (primaryError === undefined) throw cleanupError;
        throw new AggregateError(
          [primaryError, cleanupError],
          `${errorMessage(primaryError)}; temporary-home cleanup also failed: ${errorMessage(cleanupError)}`,
          { cause: primaryError },
        );
      }
    }
  }
  /* eslint-enable feynman/no-local-mutation */
  for (const task of tasks) {
    const repetition = 1;
    const offset = (task.id + repetition) % entries.length;
    const ordered = [...entries.slice(offset), ...entries.slice(0, offset)];
    for (const [condition, instructions] of ordered) {
      runAttempt(task, repetition, condition, instructions);
    }
  }
  fs.writeFileSync(
    path.join(output, 'complete.json'),
    `${JSON.stringify({ completedAt: now().toISOString(), attempts: 96 })}\n`,
  );
}

/* eslint-disable feynman/no-local-mutation -- Outer CLI boundary reports failure after the
   evaluation runner has cleaned its isolated home. Test: tests/evaluation-runner.test.ts. */
export function evaluateMain(argv: readonly string[] = process.argv.slice(2)): void {
  const [model, outputDirectory, ...extra] = argv;
  try {
    if (model === undefined || outputDirectory === undefined || extra.length > 0)
      throw new Error('usage: node scripts/evaluate.ts <exact-model-id> <new-output-directory>');
    runEvaluation({ model, outputDirectory });
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : 'Evaluation failed'}\n`);
    process.exitCode = 1;
  }
}
/* eslint-enable feynman/no-local-mutation */

const invokedPath = process.argv[1];

if (invokedPath !== undefined && import.meta.url === pathToFileURL(invokedPath).href)
  evaluateMain();
/* eslint-enable max-lines */
