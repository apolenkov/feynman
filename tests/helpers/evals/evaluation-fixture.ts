import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  type EvaluationCommandResult,
  type EvaluationCommandRunner,
  runEvaluation,
} from '../../../evals/runner/evaluate.ts';

interface EvaluationFixture {
  readonly root: string;
  readonly output: string;
  readonly temporaryRoot: string;
  readonly authSource: string;
  readonly dispose: () => void;
}

export function createFixtureWorkspace(prefix: string): Readonly<{
  base: string;
  root: string;
  output: string;
  temporaryRoot: string;
  authSource: string;
  dispose: () => void;
}> {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  const root = path.join(base, 'repo');
  const output = path.join(base, 'output');
  const temporaryRoot = path.join(base, 'temporary');
  const authSource = path.join(base, 'auth.json');
  fs.mkdirSync(temporaryRoot, { recursive: true });
  return {
    base,
    root,
    output,
    temporaryRoot,
    authSource,
    dispose: () => {
      fs.rmSync(base, { recursive: true, force: true });
    },
  };
}

export function fixture(
  tasks: unknown = validTasks(),
  usefulnessTasks: unknown = validUsefulnessTasks(),
): EvaluationFixture {
  const workspace = createFixtureWorkspace('feynman-evaluate-test-');
  const { root, authSource } = workspace;
  fs.mkdirSync(path.join(root, 'evals'), { recursive: true });
  fs.mkdirSync(path.join(root, 'plugins/feynman/skills/feynman'), { recursive: true });
  fs.mkdirSync(path.join(root, 'rules'), { recursive: true });
  fs.writeFileSync(path.join(root, 'evals/evals.json'), `${JSON.stringify(tasks)}\n`);
  fs.writeFileSync(
    path.join(root, 'evals/usefulness.json'),
    `${JSON.stringify(usefulnessTasks)}\n`,
  );
  fs.writeFileSync(path.join(root, 'plugins/feynman/skills/feynman/SKILL.md'), 'skill');
  fs.writeFileSync(
    path.join(root, 'rules/feynman-contract.md'),
    '<intensity name="full">hook</intensity>',
  );
  fs.writeFileSync(authSource, '{"synthetic":true}\n', { mode: 0o600 });
  return workspace;
}

export function validUsefulnessTasks(): Readonly<{ tasks: readonly Record<string, unknown>[] }> {
  return {
    tasks: Array.from({ length: 12 }, (_, index) => ({
      id: `N${String(index + 1).padStart(2, '0')}`,
      shapeCategory: 'test-shape',
      prompt: `new prompt ${String(index + 1)}`,
      facts: [{ id: 'F1', text: `new fact ${String(index + 1)}` }],
      requiredFactIds: ['F1'],
      comprehensionQuestion: `new question ${String(index + 1)}`,
      answerKey: `SECRET answer ${String(index + 1)}`,
    })),
  };
}

export function validTasks(): Readonly<{ evals: readonly { id: number; prompt: string }[] }> {
  return {
    evals: Array.from({ length: 20 }, (_, index) => ({
      id: index + 1,
      prompt: `prompt ${String(index + 1)}`,
    })),
  };
}

export const ok = (stdout = ''): EvaluationCommandResult => ({
  status: 0,
  signal: null,
  stdout,
  stderr: '',
});
export const events = (): string =>
  [
    JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: 'answer' } }),
    JSON.stringify({ type: 'turn.completed', usage: { input_tokens: 1, output_tokens: 1 } }),
  ].join('\n');

export function runnerForExec(
  exec: () => EvaluationCommandResult,
  calls: string[][] = [],
): EvaluationCommandRunner {
  return (command, args) => {
    calls.push([command, ...args]);
    if (command === 'git') return ok(args[0] === 'rev-parse' ? 'abc123\n' : '');
    if (args[0] === '--version') return ok('codex-test 1\n');
    return exec();
  };
}

export interface RunOptions {
  readonly onProgress?: (line: string) => void;
  readonly removeTemporaryHome?: (home: string) => void;
}

export function run(
  fx: EvaluationFixture,
  runner: EvaluationCommandRunner,
  options?: ((line: string) => void) | RunOptions,
): void {
  const normalized: RunOptions =
    typeof options === 'function' ? { onProgress: options } : (options ?? {});
  runEvaluation({
    model: 'exact-model',
    root: fx.root,
    outputDirectory: fx.output,
    temporaryRoot: fx.temporaryRoot,
    authSource: fx.authSource,
    runCommand: runner,
    now: () => new Date('2026-09-05T00:00:00.000Z'),
    environment: { PATH: '/synthetic' },
    onProgress: normalized.onProgress ?? (() => undefined),
    ...(normalized.removeTemporaryHome === undefined
      ? {}
      : { removeTemporaryHome: normalized.removeTemporaryHome }),
  });
}
