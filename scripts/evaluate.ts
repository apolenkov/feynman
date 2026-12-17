#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { readRulesForIntensity } from '../lib/state/rules.ts';
import {
  type AttemptRuntime,
  COMMON_INSTRUCTION,
  type EvaluationCommandResult,
  type EvaluationCommandRunner,
  type EvaluationConditions,
  type EvaluationTask,
  EXPECTED_ATTEMPTS,
  formatResultDiagnostic,
  parseOriginalTasks,
  parseUsefulnessTasks,
  runEvaluationAttempt,
  sha256,
  USEFULNESS_PREAMBLE,
} from './evaluation-tasks.ts';

export type { EvaluationCommandResult, EvaluationCommandRunner } from './evaluation-tasks.ts';

const NETWORK_ENV_PATTERN =
  /^(HTTPS?_PROXY|ALL_PROXY|NO_PROXY|https?_proxy|all_proxy|no_proxy|SSL_CERT_FILE|SSL_CERT_DIR|NODE_EXTRA_CA_CERTS)$/;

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

export function runEvaluationCommand(
  command: string,
  args: readonly string[],
  options: Parameters<EvaluationCommandRunner>[2],
): EvaluationCommandResult {
  const raw = spawnSync(
    command,
    args,
    options.env === undefined ? options : { ...options, env: { ...options.env } },
  );
  return {
    status: raw.status,
    signal: raw.signal,
    stdout: typeof raw.stdout === 'string' ? raw.stdout : '',
    stderr: typeof raw.stderr === 'string' ? raw.stderr : '',
    ...(raw.error === undefined ? {} : { error: raw.error }),
  };
}

function runnerHash(): string {
  const modules = [
    path.resolve(import.meta.dirname, '../lib/state/model.ts'),
    path.resolve(import.meta.dirname, '../lib/state/rules.ts'),
    path.resolve(import.meta.dirname, 'cleanup-error.ts'),
    import.meta.filename,
    path.resolve(import.meta.dirname, 'evaluation-tasks.ts'),
  ].toSorted();
  const sourceHashes = modules.map((file) => sha256(fs.readFileSync(file)));
  return sha256(sourceHashes.join(''));
}

function checkedGit(
  runner: EvaluationCommandRunner,
  root: string,
  args: readonly string[],
): string {
  const result = runner('git', args, { cwd: root, encoding: 'utf8' });
  if (result.status !== 0 || result.error !== undefined || result.signal !== null) {
    const diagnostic = formatResultDiagnostic(result, 'signal ');
    throw new Error(
      `Cannot identify source revision${diagnostic.length > 0 ? `:\n${diagnostic}` : ''}`,
    );
  }
  return result.stdout.trim();
}

function readConditions(root: string): EvaluationConditions {
  const skill = fs.readFileSync(path.join(root, 'plugins/feynman/skills/feynman/SKILL.md'), 'utf8');
  const hook = readRulesForIntensity(
    fs.readFileSync(path.join(root, 'rules/feynman-contract.md'), 'utf8'),
    'full',
  );
  if (hook.length === 0) throw new Error('Missing full-intensity Contract');
  return { baseline: '', skill, hook };
}

function readCodexVersion(runner: EvaluationCommandRunner): string {
  const version = runner('codex', ['--version'], { encoding: 'utf8' });
  if (version.status !== 0 || version.error !== undefined || version.signal !== null) {
    const diagnostic = formatResultDiagnostic(version, 'terminated by signal: ');
    throw new Error(`Codex CLI is unavailable${diagnostic.length > 0 ? `:\n${diagnostic}` : ''}`);
  }
  return version.stdout.trim();
}

function verifyCleanSource(
  runner: EvaluationCommandRunner,
  root: string,
): Readonly<{ sourceHead: string; sourceDiff: string }> {
  const sourceHead = checkedGit(runner, root, ['rev-parse', 'HEAD']);
  const sourceStatus = checkedGit(runner, root, [
    'status',
    '--porcelain=v1',
    '--untracked-files=all',
  ]);
  if (sourceStatus.length > 0) throw new Error('Evaluation requires a clean source revision');
  const sourceDiff = checkedGit(runner, root, ['diff', 'HEAD', '--binary']);
  if (sourceDiff.length > 0) throw new Error('Evaluation requires a clean source revision');
  return { sourceHead, sourceDiff };
}

interface InitialEvidenceSpec {
  readonly model: string;
  readonly sourceHead: string;
  readonly sourceDiff: string;
  readonly codexVersion: string;
  readonly startedAt: string;
  readonly originalTasksText: string;
  readonly usefulnessTasksText: string;
  readonly conditions: EvaluationConditions;
  readonly entries: readonly (readonly [keyof EvaluationConditions, string])[];
}

function buildManifestPayload(spec: InitialEvidenceSpec): Readonly<Record<string, unknown>> {
  return {
    protocol: 2,
    model: spec.model,
    reasoning: 'medium',
    sourceHead: spec.sourceHead,
    sourceDiffHash: sha256(spec.sourceDiff),
    runnerHash: runnerHash(),
    originalTasksHash: sha256(spec.originalTasksText),
    usefulnessTasksHash: sha256(spec.usefulnessTasksText),
    usefulnessPromptTemplateHash: sha256(
      `${USEFULNESS_PREAMBLE}\n\n{prompt}\n\n{facts}\n\nComprehension question: {comprehensionQuestion}`,
    ),
    codexVersion: spec.codexVersion,
    startedAt: spec.startedAt,
    repetitions: 1,
    expectedAttempts: EXPECTED_ATTEMPTS,
    delivery: 'Direct developer-instruction injection; does not establish skill discovery',
    instructions: Object.fromEntries(
      spec.entries.map(([name, instruction]) => [
        name,
        sha256(`${COMMON_INSTRUCTION}\n${instruction}`),
      ]),
    ),
  };
}

function writeInitialEvidence(output: string, spec: InitialEvidenceSpec): void {
  const manifest = buildManifestPayload(spec);
  fs.writeFileSync(path.join(output, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  fs.writeFileSync(path.join(output, 'original-tasks.json'), spec.originalTasksText);
  fs.writeFileSync(path.join(output, 'usefulness-tasks.json'), spec.usefulnessTasksText);
  fs.writeFileSync(
    path.join(output, 'instructions.json'),
    `${JSON.stringify(spec.conditions, null, 2)}\n`,
  );
}

function resolveRuntime(options: Readonly<EvaluationOptions>, output: string): AttemptRuntime {
  const environment = options.environment ?? process.env;
  const fallbackAuth = path.join(
    environment['CODEX_HOME'] ?? path.join(os.homedir(), '.codex'),
    'auth.json',
  );
  const network = Object.fromEntries(
    Object.entries(environment).filter(([name]) => NETWORK_ENV_PATTERN.test(name)),
  );
  return {
    model: options.model,
    output,
    temporaryRoot: options.temporaryRoot ?? os.tmpdir(),
    authSource: options.authSource ?? fallbackAuth,
    environment,
    network,
    runner: options.runCommand ?? runEvaluationCommand,
    onProgress: options.onProgress ?? ((line: string) => process.stdout.write(`${line}\n`)),
    removeTemporaryHome:
      options.removeTemporaryHome ??
      ((home: string) => {
        fs.rmSync(home, { recursive: true, force: true });
      }),
  };
}

function runConditionMatrix(
  runtime: AttemptRuntime,
  tasks: readonly EvaluationTask[],
  entries: readonly (readonly [keyof EvaluationConditions, string])[],
): void {
  for (const task of tasks) {
    const offset = (task.id + 1) % entries.length;
    for (const [condition, instructions] of [
      ...entries.slice(offset),
      ...entries.slice(0, offset),
    ]) {
      runEvaluationAttempt(runtime, { task, repetition: 1, condition, instructions });
    }
  }
}

function loadEvaluationInputs(root: string) {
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
  return { originalTasksText, usefulnessTasksText, tasks, conditions, entries };
}

export function runEvaluation(options: Readonly<EvaluationOptions>): void {
  const root = options.root ?? path.resolve(import.meta.dirname, '..');
  const output = path.resolve(options.outputDirectory);
  const now = options.now ?? (() => new Date());
  const runtime = resolveRuntime(options, output);
  fs.mkdirSync(output);
  const inputs = loadEvaluationInputs(root);
  const codexVersion = readCodexVersion(runtime.runner);
  const { sourceHead, sourceDiff } = verifyCleanSource(runtime.runner, root);
  writeInitialEvidence(output, {
    model: options.model,
    sourceHead,
    sourceDiff,
    codexVersion,
    startedAt: now().toISOString(),
    ...inputs,
  });
  runConditionMatrix(runtime, inputs.tasks, inputs.entries);
  fs.writeFileSync(
    path.join(output, 'complete.json'),
    `${JSON.stringify({ completedAt: now().toISOString(), attempts: EXPECTED_ATTEMPTS })}\n`,
  );
}

function evaluateMain(argv: readonly string[] = process.argv.slice(2)): void {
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

const invokedPath = process.argv[1];

if (invokedPath !== undefined && import.meta.url === pathToFileURL(invokedPath).href)
  evaluateMain();
