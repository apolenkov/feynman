// tests/evals/evaluation/ascii-evaluation-runner.test.ts — ASCII evaluation runner: plan, artifact and setup
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import {
  parseAsciiEvaluationArguments,
  runAsciiEvaluation,
} from '../../../evals/runner/generation/evaluate-ascii.ts';
import { fixture, isRecord, readJsonRecord } from '../../helpers/evals/ascii-fixture.ts';
import {
  assertPendingAcceptance,
  EXPECTED_SAMPLE_PROBE,
  fakeTransport,
  run,
  SAMPLE_PROBE_ARGS,
  STANDARD_NATIVE_ACTIVATION,
} from '../../helpers/evals/ascii-transport.ts';

test('ASCII evaluation runner: parses the bounded plural transport-probe filters', () => {
  assert.deepEqual(parseAsciiEvaluationArguments(SAMPLE_PROBE_ARGS), EXPECTED_SAMPLE_PROBE);
});

test('ASCII evaluation runner: the default root is the repository that holds the task sets', async () => {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'feynman-default-root-'));
  const gitRoots = new Set<string | undefined>();
  try {
    // The missing auth file stops the run after the task sets are read and before any model call.
    await assert.rejects(
      runAsciiEvaluation({
        model: 'exact-model',
        outputDirectory: path.join(workspace, 'output'),
        development: true,
        authSource: path.join(workspace, 'missing-auth.json'),
        runCommand: (command, _args, options) => {
          if (command === 'git') gitRoots.add(options.cwd);
          return { status: 0, signal: null, stdout: '', stderr: '' };
        },
      }),
      /auth\.json is unavailable/u,
    );
    assert.deepEqual([...gitRoots], [path.resolve(import.meta.dirname, '..', '..', '..')]);
  } finally {
    fs.rmSync(workspace, { recursive: true, force: true });
  }
});

function assertFrozenTarballImmutable(
  frozenTarball: string,
  builtTarball: string,
  builtBytes: Buffer,
): void {
  const fd = fs.openSync(frozenTarball, 'r');
  try {
    assert.deepEqual(fs.readFileSync(fd), builtBytes);
    assert.equal(fs.fstatSync(fd).mode & 0o777, 0o400);
    fs.writeFileSync(builtTarball, 'later build bytes\n');
    assert.equal(fs.fstatSync(fd).size, builtBytes.length);
    const frozenBytes = Buffer.alloc(builtBytes.length);
    assert.equal(fs.readSync(fd, frozenBytes, { position: 0 }), frozenBytes.length);
    assert.deepEqual(frozenBytes, builtBytes);
  } finally {
    fs.closeSync(fd);
  }
}

test('ASCII evaluation runner: freezes the verified tarball bytes before extraction', async () => {
  const fx = fixture();
  const transport = fakeTransport(fx);
  const builtTarball = path.join(fx.root, 'dist', 'feynman-fixture.tgz');
  const builtBytes = fs.readFileSync(builtTarball);
  try {
    await run(fx, transport, { taskIds: ['A01'], arms: ['native'] });
    const frozenTarball = path.join(fx.output, 'candidate-package.tgz');
    assert.deepEqual(transport.extractedTarballs, [frozenTarball]);
    assertFrozenTarballImmutable(frozenTarball, builtTarball, builtBytes);
    const manifest = readJsonRecord(path.join(fx.output, 'manifest.json'));
    assert.equal(
      manifest.packageTarballHash,
      createHash('sha256').update(builtBytes).digest('hex'),
    );
  } finally {
    fx.dispose();
  }
});

test('ASCII evaluation runner: never sends evaluator gold and freezes explicit versus automatic native activation', async () => {
  const fx = fixture();
  const transport = fakeTransport(fx);
  try {
    await run(fx, transport, { taskIds: ['A01', 'A11'], arms: ['native'] });
    assert.equal(transport.execCalls(), 2);
    const [explicitPrompt, automaticPrompt] = transport.execPrompts;
    assert.equal(
      explicitPrompt?.startsWith('Use $feynman for this request.\n\nTransform A01.'),
      true,
    );
    assert.equal(automaticPrompt?.includes('$feynman'), false);
    const generatorText = [
      ...transport.execPrompts,
      fs.readFileSync(path.join(fx.output, 'generation-inputs.json'), 'utf8'),
    ].join('\n');
    assert.doesNotMatch(generatorText, /SECRET_(?:FACT|QUESTION|ANSWER)/);
    assert.match(generatorText, /Maximum diagram width: 80 display columns\./);
    const manifest = readJsonRecord(path.join(fx.output, 'manifest.json'));
    assert.equal(manifest.acceptanceComplete, false);
    assert.deepEqual(manifest.nativeActivation, STANDARD_NATIVE_ACTIVATION);
  } finally {
    fx.dispose();
  }
});

function assertFullGenerationPlanArtifacts(output: string): void {
  const inputs: unknown = JSON.parse(
    fs.readFileSync(path.join(output, 'generation-inputs.json'), 'utf8'),
  );
  assert.ok(Array.isArray(inputs));
  assert.equal(inputs.length, 67);
  assert.deepEqual(
    inputs
      .slice(0, 6)
      .map((entry) => (isRecord(entry) ? `${String(entry.taskId)}-${String(entry.arm)}` : '')),
    ['A01-hook', 'A01-baseline', 'A01-native', 'A02-baseline', 'A02-native', 'A02-hook'],
  );
  assert.equal(
    inputs.filter((entry) => isRecord(entry) && entry.suite === 'settings-matrix').length,
    9,
  );
  const manifest = readJsonRecord(path.join(output, 'manifest.json'));
  assert.equal(manifest.selectedModelCalls, 67);
  assert.equal(manifest.fullGenerationComplete, true);
  assert.equal(manifest.eligibleForReview, true);
  assertPendingAcceptance(manifest);
}

test('ASCII evaluation runner: executes the frozen 67-call plan once with rotated main and suppression arms', async () => {
  const fx = fixture();
  const transport = fakeTransport(fx);
  try {
    await run(fx, transport, { development: false, taskIds: [], arms: [] });
    assert.equal(transport.execCalls(), 67);
    assertFullGenerationPlanArtifacts(fx.output);
  } finally {
    fx.dispose();
  }
});

test('ASCII evaluation runner: rejects a dirty source in final mode before build or model execution', async () => {
  const fx = fixture();
  const transport = fakeTransport(fx, { dirty: true });
  try {
    await assert.rejects(
      run(fx, transport, { development: false, taskIds: [], arms: [] }),
      /requires a clean source revision/,
    );
    assert.equal(transport.execCalls(), 0);
    assert.equal(fs.existsSync(fx.output), false);
    assert.deepEqual(fs.readdirSync(fx.temporaryRoot), []);
  } finally {
    fx.dispose();
  }
});

test('ASCII evaluation runner: retains native setup failure evidence and removes the isolated home', async () => {
  const fx = fixture();
  const transport = fakeTransport(fx, { pluginFailure: true });
  try {
    await assert.rejects(
      run(fx, transport, { taskIds: ['A01'], arms: ['native'] }),
      /native-plugin-add failed/,
    );
    assert.equal(transport.execCalls(), 0);
    assert.match(
      fs.readFileSync(path.join(fx.output, 'native-plugin-add.stderr.txt'), 'utf8'),
      /synthetic plugin failure/,
    );
    assert.equal(fs.readdirSync(fx.temporaryRoot).length, 0);
    const finalText = fs.readFileSync(path.join(fx.output, 'filesystem-final.json'), 'utf8');
    assert.match(finalText, /"exists": false/);
  } finally {
    fx.dispose();
  }
});

test('ASCII evaluation runner: preserves an auth setup failure when early home cleanup also fails', async (t) => {
  const fx = fixture();
  const transport = fakeTransport(fx);
  const copyFailure = new Error('PRIMARY_AUTH_COPY_FAILURE');
  const copyMock = t.mock.method(fs, 'copyFileSync', () => {
    throw copyFailure;
  });
  try {
    await assert.rejects(
      run(fx, transport, {
        taskIds: ['A01'],
        arms: ['baseline'],
        removeTemporaryHome: () => {
          throw new Error('SECONDARY_EARLY_CLEANUP_FAILURE');
        },
      }),
      (error: unknown) => {
        assert.ok(error instanceof Error);
        assert.match(error.message, /PRIMARY_AUTH_COPY_FAILURE/);
        assert.match(error.message, /SECONDARY_EARLY_CLEANUP_FAILURE/);
        assert.equal(error.cause, copyFailure);
        return true;
      },
    );
    assert.equal(transport.execCalls(), 0);
  } finally {
    copyMock.mock.restore();
    fx.dispose();
  }
});

function assertRecursiveCleanupFailure(error: unknown, primaryFailure: Error): boolean {
  assert.ok(error instanceof Error);
  assert.match(error.message, /PRIMARY_LATER_HOME_CREATION_FAILURE/);
  assert.match(error.message, /SECONDARY_NATIVE_CLEANUP_FAILURE/);
  assert.match(error.message, /SECONDARY_BASELINE_CLEANUP_FAILURE/);
  assert.ok(error.cause instanceof Error);
  assert.ok(error.cause.cause instanceof Error);
  assert.equal(error.cause.cause, primaryFailure);
  return true;
}

test('ASCII evaluation runner: attempts every earlier home cleanup and preserves all recursive creation errors', async (t) => {
  const fx = fixture();
  t.after(fx.dispose);
  const transport = fakeTransport(fx);
  const originalCopyFileSync = fs.copyFileSync.bind(fs);
  const primaryFailure = new Error('PRIMARY_LATER_HOME_CREATION_FAILURE');
  const cleanupAttempts: string[] = [];
  t.mock.method(fs, 'copyFileSync', (src: fs.PathLike, dest: fs.PathLike, mode?: number) => {
    if (String(dest).includes(`${path.sep}feynman-ascii-native-`)) throw primaryFailure;
    originalCopyFileSync(src, dest, mode);
  });
  await assert.rejects(
    run(fx, transport, {
      taskIds: ['A01'],
      arms: ['baseline', 'native'],
      removeTemporaryHome: (home) => {
        cleanupAttempts.push(home);
        throw new Error(
          `SECONDARY_${home.includes('native') ? 'NATIVE' : 'BASELINE'}_CLEANUP_FAILURE`,
        );
      },
    }),
    (error: unknown) => assertRecursiveCleanupFailure(error, primaryFailure),
  );
  assert.equal(transport.execCalls(), 0);
  assert.equal(cleanupAttempts.length, 2);
  assert.match(cleanupAttempts[0] ?? '', /feynman-ascii-native-/);
  assert.match(cleanupAttempts[1] ?? '', /feynman-ascii-baseline-/);
});
