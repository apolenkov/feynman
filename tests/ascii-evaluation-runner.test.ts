// tests/ascii-evaluation-runner.test.ts — ASCII evaluation runner: plan, artifact and setup
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

import { parseAsciiEvaluationArguments } from '../scripts/evaluate-ascii.ts';
import { fixture, isRecord } from './helpers/ascii-fixture.ts';
import { fakeTransport, run } from './helpers/ascii-transport.ts';

describe('ASCII evaluation runner', () => {
  it('parses the bounded plural transport-probe filters', () => {
    assert.deepEqual(
      parseAsciiEvaluationArguments([
        'gpt-5.6-luna',
        'eval/probe',
        '--development',
        '--tasks',
        'A01',
        '--arms',
        'native,hook',
      ]),
      {
        model: 'gpt-5.6-luna',
        outputDirectory: 'eval/probe',
        development: true,
        taskIds: ['A01'],
        arms: ['native', 'hook'],
      },
    );
  });

  it('freezes the verified tarball bytes before extraction', async () => {
    const fx = fixture();
    const transport = fakeTransport(fx);
    const builtTarball = path.join(fx.root, 'dist', 'feynman-fixture.tgz');
    const builtBytes = fs.readFileSync(builtTarball);
    try {
      await run(fx, transport, { taskIds: ['A01'], arms: ['native'] });
      const frozenTarball = path.join(fx.output, 'candidate-package.tgz');
      assert.deepEqual(transport.extractedTarballs, [frozenTarball]);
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
      const manifest: unknown = JSON.parse(
        fs.readFileSync(path.join(fx.output, 'manifest.json'), 'utf8'),
      );
      assert.ok(isRecord(manifest));
      assert.equal(
        manifest['packageTarballHash'],
        createHash('sha256').update(builtBytes).digest('hex'),
      );
    } finally {
      fx.dispose();
    }
  });

  it('never sends evaluator gold and freezes explicit versus automatic native activation', async () => {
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
      const manifest: unknown = JSON.parse(
        fs.readFileSync(path.join(fx.output, 'manifest.json'), 'utf8'),
      );
      assert.ok(typeof manifest === 'object' && manifest !== null && !Array.isArray(manifest));
      assert.equal('acceptanceComplete' in manifest && manifest.acceptanceComplete, false);
      assert.deepEqual('nativeActivation' in manifest ? manifest.nativeActivation : null, {
        explicitMainTaskIds: Array.from(
          { length: 10 },
          (_, index) => `A${String(index + 1).padStart(2, '0')}`,
        ),
        automaticMainTaskIds: ['A11', 'A12', 'A13', 'A14'],
        suppression: 'explicit',
      });
    } finally {
      fx.dispose();
    }
  });

  it('executes the frozen 67-call plan once with rotated main and suppression arms', async () => {
    const fx = fixture();
    const transport = fakeTransport(fx);
    try {
      await run(fx, transport, {
        development: false,
        taskIds: [],
        arms: [],
      });
      assert.equal(transport.execCalls(), 67);
      const inputs: unknown = JSON.parse(
        fs.readFileSync(path.join(fx.output, 'generation-inputs.json'), 'utf8'),
      );
      assert.ok(Array.isArray(inputs));
      assert.equal(inputs.length, 67);
      assert.deepEqual(
        inputs
          .slice(0, 6)
          .map((entry) =>
            isRecord(entry) ? `${String(entry['taskId'])}-${String(entry['arm'])}` : '',
          ),
        ['A01-hook', 'A01-baseline', 'A01-native', 'A02-baseline', 'A02-native', 'A02-hook'],
      );
      assert.equal(
        inputs.filter((entry) => isRecord(entry) && entry['suite'] === 'settings-matrix').length,
        9,
      );
      const manifest: unknown = JSON.parse(
        fs.readFileSync(path.join(fx.output, 'manifest.json'), 'utf8'),
      );
      assert.ok(isRecord(manifest));
      assert.equal(manifest['selectedModelCalls'], 67);
      assert.equal(manifest['generationComplete'], true);
      assert.equal(manifest['fullGenerationComplete'], true);
      assert.equal(manifest['acceptanceComplete'], false);
      assert.equal(manifest['eligibleForReview'], true);
      assert.deepEqual(manifest['acceptanceEvidence'], {
        externalBlindReview: 'missing',
        externalToolReview: 'missing',
      });
    } finally {
      fx.dispose();
    }
  });

  it('rejects a dirty source in final mode before build or model execution', async () => {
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

  it('retains native setup failure evidence and removes the isolated home', async () => {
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

  it('preserves an auth setup failure when early home cleanup also fails', async (t) => {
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

  it('attempts every earlier home cleanup and preserves all recursive creation errors', async (t) => {
    const fx = fixture();
    const transport = fakeTransport(fx);
    const originalCopyFileSync = fs.copyFileSync.bind(fs);
    const primaryFailure = new Error('PRIMARY_LATER_HOME_CREATION_FAILURE');
    const cleanupAttempts: string[] = [];
    const copyMock = t.mock.method(
      fs,
      'copyFileSync',
      (source: fs.PathLike, destination: fs.PathLike, mode?: number) => {
        if (String(destination).includes(`${path.sep}feynman-ascii-native-`)) {
          throw primaryFailure;
        }
        originalCopyFileSync(source, destination, mode);
      },
    );
    try {
      await assert.rejects(
        run(fx, transport, {
          taskIds: ['A01'],
          arms: ['baseline', 'native'],
          removeTemporaryHome: (home) => {
            cleanupAttempts.push(home);
            const arm = home.includes('native') ? 'NATIVE' : 'BASELINE';
            throw new Error(`SECONDARY_${arm}_CLEANUP_FAILURE`);
          },
        }),
        (error: unknown) => {
          assert.ok(error instanceof Error);
          assert.match(error.message, /PRIMARY_LATER_HOME_CREATION_FAILURE/);
          assert.match(error.message, /SECONDARY_NATIVE_CLEANUP_FAILURE/);
          assert.match(error.message, /SECONDARY_BASELINE_CLEANUP_FAILURE/);
          assert.ok(error.cause instanceof Error);
          assert.ok(error.cause.cause instanceof Error);
          assert.equal(error.cause.cause, primaryFailure);
          return true;
        },
      );
      assert.equal(transport.execCalls(), 0);
      assert.equal(cleanupAttempts.length, 2);
      assert.match(cleanupAttempts[0] ?? '', /feynman-ascii-native-/);
      assert.match(cleanupAttempts[1] ?? '', /feynman-ascii-baseline-/);
    } finally {
      copyMock.mock.restore();
      fx.dispose();
    }
  });
});
