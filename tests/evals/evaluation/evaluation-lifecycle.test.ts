import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { it } from 'node:test';
import { pathToFileURL } from 'node:url';

import type * as EvaluateModule from '../../../evals/runner/evaluate.ts';
import { isRecord, parseJsonObject } from '../../helpers/assertions.ts';
import { events, fixture, ok, run, runnerForExec } from '../../helpers/evals/evaluation-fixture.ts';
import { assertManifestBytes } from '../../helpers/evals/evaluation-manifest.ts';

const preflight = [
  ['codex', '--version'],
  ['git', 'rev-parse', 'HEAD'],
  ['git', 'status', '--porcelain=v1', '--untracked-files=all'],
  ['git', 'diff', 'HEAD', '--binary'],
];

const orders = [
  ['hook', '', 'skill'],
  ['', 'skill', 'hook'],
  ['skill', 'hook', ''],
] as const;

function copiedRunner(value: unknown): value is Pick<typeof EvaluateModule, 'runEvaluation'> {
  return isRecord(value) && typeof value.runEvaluation === 'function';
}

function copyEvaluator(copyRoot: string, variant: string): void {
  const sourceRoot = path.resolve(import.meta.dirname, '..', '..', '..');
  const modules = [
    'evals/runner/evaluate.ts',
    'scripts/lib/cleanup-error.ts',
    'evals/runner/evaluation-tasks.ts',
    'lib/state/model.ts',
    'lib/state/rules.ts',
  ];
  for (const module of modules) {
    const destination = path.join(copyRoot, module);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.copyFileSync(path.join(sourceRoot, module), destination);
  }
  if (variant === 'changed') {
    const taskFile = path.join(copyRoot, 'evals/runner/evaluation-tasks.ts');
    const taskSource = fs.readFileSync(taskFile, 'utf8');
    fs.writeFileSync(
      taskFile,
      taskSource.replace('prompt: task.prompt,', "prompt: 'changed: ' + task.prompt,"),
    );
  }
}

async function runCopiedEvaluatorVariant(
  fx: ReturnType<typeof fixture>,
  variant: string,
): Promise<{ output: string; summary: Record<string, unknown> }> {
  const copyRoot = path.join(fx.root, `runner-${variant}`);
  copyEvaluator(copyRoot, variant);
  const output = `${fx.output}-${variant}`;
  const imported: unknown = await import(
    pathToFileURL(path.join(copyRoot, 'evals/runner/evaluate.ts')).href
  );
  assert.ok(copiedRunner(imported));
  assert.throws(() => {
    imported.runEvaluation({
      model: 'exact-model',
      root: fx.root,
      outputDirectory: output,
      temporaryRoot: fx.temporaryRoot,
      authSource: fx.authSource,
      runCommand: runnerForExec(() => ({ ...ok(events()), status: 1 })),
      now: () => new Date('2026-09-05T00:00:00.000Z'),
      environment: { PATH: '/synthetic' },
      onProgress: () => undefined,
    });
  }, /Evaluation stopped after failed attempt 1-1-hook/);
  return {
    output,
    summary: parseJsonObject(fs.readFileSync(path.join(output, '1-1-hook.json'), 'utf8')),
  };
}

it('hashes extracted prompt builder changes in fake evaluation runs', async (t) => {
  const fx = fixture();
  t.after(fx.dispose);
  const original = await runCopiedEvaluatorVariant(fx, 'original');
  const changed = await runCopiedEvaluatorVariant(fx, 'changed');
  const manifests = [original.output, changed.output].map(
    (output) =>
      parseJsonObject(fs.readFileSync(path.join(output, 'manifest.json'), 'utf8')).runnerHash,
  );
  assert.notEqual(original.summary.promptHash, changed.summary.promptHash);
  assert.notEqual(manifests[0], manifests[1]);
});

function expectedExec(home: string, instructions: string, prompt: string): string[] {
  return [
    'codex',
    'exec',
    '--ignore-user-config',
    '--ignore-rules',
    '--ephemeral',
    '--skip-git-repo-check',
    '--sandbox',
    'read-only',
    '--json',
    '-m',
    'exact-model',
    '-c',
    'model_reasoning_effort="medium"',
    '-c',
    `developer_instructions=${JSON.stringify('Answer the user using only the supplied facts. Do not call tools.\n' + instructions)}`,
    '-C',
    home,
    prompt,
  ];
}

function buildExpectedEvaluationCalls(homes: readonly string[]): string[][] {
  const prompts = [
    ...Array.from({ length: 20 }, (_, index) => `prompt ${String(index + 1)}`),
    ...Array.from({ length: 12 }, (_, index) => {
      const id = index + 1;
      return `These facts completely define the fictional system for this task.\n\nnew prompt ${String(id)}\n\nF1: new fact ${String(id)}\n\nComprehension question: new question ${String(id)}`;
    }),
  ];
  return [
    ...preflight,
    ...prompts.flatMap((prompt, index) => {
      const order = orders[index % 3];
      assert.ok(order);
      return order.map((instruction, offset) => {
        const home = homes[index * 3 + offset];
        assert.ok(home !== undefined);
        return expectedExec(home, instruction, prompt);
      });
    }),
  ];
}

it('uses the fixed three-condition rotation and records the byte-exact evaluation manifest', (t) => {
  const fx = fixture();
  t.after(fx.dispose);
  const calls: string[][] = [];
  const homes: string[] = [];
  const fake = runnerForExec(() => ok(events()), calls);
  run(fx, (command, args, options) => {
    if (command === 'codex' && args[0] === 'exec') {
      const home = options.env?.HOME;
      assert.ok(home !== undefined);
      assert.equal(path.dirname(home), fx.temporaryRoot);
      assert.equal(options.env?.CODEX_HOME, path.join(home, '.codex'));
      homes.push(home);
    }
    return fake(command, args, options);
  });
  assert.equal(new Set(homes).size, 96);
  assert.deepEqual(calls, buildExpectedEvaluationCalls(homes));
  assertManifestBytes(fx.output, 'evaluation-manifest', 'evaluate');
  assert.deepEqual(fs.readdirSync(fx.temporaryRoot), []);
  assert.equal(
    fs.readFileSync(path.join(fx.output, 'complete.json'), 'utf8'),
    '{"completedAt":"2026-09-05T00:00:00.000Z","attempts":96}\n',
  );
});

function assertInterruptedAttemptEvidence(
  fx: ReturnType<typeof fixture>,
  expected: Readonly<{ stdout: string; stderr: string; secondHome: string }>,
): void {
  assertManifestBytes(fx.output, 'evaluation-manifest', 'evaluate');
  const evidence = (name: string): string => fs.readFileSync(path.join(fx.output, name), 'utf8');
  assert.equal(evidence('1-1-baseline.stderr.txt'), expected.stderr);
  assert.equal(evidence('1-1-baseline.events.jsonl'), expected.stdout);
  assert.partialDeepStrictEqual(JSON.parse(evidence('1-1-baseline.json')), {
    success: false,
    status: null,
    signal: 'SIGTERM',
  });
  assert.equal(fs.existsSync(path.join(fx.output, 'complete.json')), false);
  assert.deepEqual(fs.readdirSync(fx.temporaryRoot), [path.basename(expected.secondHome)]);
}

function assertCleanupAggregateError(error: unknown, primary: string, cleanup: Error): boolean {
  assert.ok(error instanceof AggregateError && error.cause instanceof Error);
  assert.equal(error.cause.message, primary);
  assert.deepEqual(error.errors, [error.cause, cleanup]);
  assert.equal(error.message, `${primary}; temporary-home cleanup also failed: removal denied`);
  return true;
}

function prepareInterruptedSecondAttempt(
  fx: ReturnType<typeof fixture>,
  spec: Readonly<{ stdout: string; stderr: string; cleanup: Error }>,
) {
  const calls: string[][] = [];
  const homes: string[] = [];
  const fake = runnerForExec(
    () =>
      homes.length === 0
        ? ok(spec.stdout)
        : { status: null, signal: 'SIGTERM', stdout: spec.stdout, stderr: spec.stderr },
    calls,
  );
  const execute = (): void => {
    run(fx, fake, {
      removeTemporaryHome: (home) => {
        homes.push(home);
        if (homes.length === 2) throw spec.cleanup;
        fs.rmSync(home, { recursive: true });
      },
    });
  };
  return { calls, homes, execute };
}

it('preserves the interrupted second attempt, its stderr and its cleanup error', (t) => {
  const fx = fixture();
  t.after(fx.dispose);
  const cleanup = new Error('removal denied');
  const stdout = events();
  const stderr = 'model interrupted\n';
  const primary = 'Evaluation stopped after failed attempt 1-1-baseline; evidence retained';
  const { calls, homes, execute } = prepareInterruptedSecondAttempt(fx, {
    stdout,
    stderr,
    cleanup,
  });
  assert.throws(execute, (error: unknown) => assertCleanupAggregateError(error, primary, cleanup));
  const [first, second] = homes;
  assert.ok(first !== undefined && second !== undefined);
  assert.deepEqual(calls, [
    ...preflight,
    expectedExec(first, 'hook', 'prompt 1'),
    expectedExec(second, '', 'prompt 1'),
  ]);
  assertInterruptedAttemptEvidence(fx, { stdout, stderr, secondHome: second });
});
