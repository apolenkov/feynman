// tests/ascii-evaluation-activation.test.ts — activation proof and evidence of the ASCII evaluation
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

import { fixture, isRecord } from './helpers/ascii-fixture.ts';
import { fakeTransport, run } from './helpers/ascii-transport.ts';

describe('ASCII evaluation runner: activation and evidence', () => {
  it('rejects a failed native skill read as activation proof', async () => {
    const fx = fixture();
    const transport = fakeTransport(fx, { failedSkillRead: true });
    try {
      await assert.rejects(
        run(fx, transport, { taskIds: ['A01'], arms: ['native'] }),
        /Model attempt A01-native failed/,
      );
      assert.equal(transport.execCalls(), 1);
      const result: unknown = JSON.parse(
        fs.readFileSync(path.join(fx.output, 'A01-native.json'), 'utf8'),
      );
      assert.ok(isRecord(result));
      assert.equal(result['nativeSkillRead'], false);
      const executions = result['commandExecutions'];
      assert.ok(Array.isArray(executions));
      assert.equal(executions.length, 1);
      const execution: unknown = executions[0];
      assert.ok(isRecord(execution));
      assert.match(String(execution['command']), /SKILL\.md/);
      assert.equal(execution['aggregatedOutput'], '');
      assert.equal(execution['exitCode'], 1);
      assert.equal(execution['status'], 'failed');
      assert.equal(fs.readdirSync(fx.temporaryRoot).length, 0);
    } finally {
      fx.dispose();
    }
  });

  it('rejects a partial native skill read as activation proof', async () => {
    const fx = fixture();
    const transport = fakeTransport(fx, { partialSkillRead: true });
    try {
      await assert.rejects(
        run(fx, transport, { taskIds: ['A01'], arms: ['native'] }),
        /Model attempt A01-native failed/,
      );
      const result: unknown = JSON.parse(
        fs.readFileSync(path.join(fx.output, 'A01-native.json'), 'utf8'),
      );
      assert.ok(isRecord(result));
      assert.equal(result['nativeSkillRead'], false);
      assert.equal(result['success'], false);
      assert.equal(result['externalToolReview'], 'missing');
      assert.equal(result['noUnexpectedTools'], false);
    } finally {
      fx.dispose();
    }
  });

  it('completes generation after an exact native skill read plus a computation', async () => {
    const fx = fixture();
    const transport = fakeTransport(fx, { computationCommand: true });
    try {
      await run(fx, transport, { taskIds: ['A13'], arms: ['native'] });
      const result: unknown = JSON.parse(
        fs.readFileSync(path.join(fx.output, 'A13-native.json'), 'utf8'),
      );
      assert.ok(isRecord(result));
      assert.equal(result['nativeSkillRead'], true);
      assert.equal(result['success'], true);
      assert.equal(result['noUnexpectedTools'], false);
      assert.equal(result['externalToolReview'], 'missing');
      assert.equal(result['toolActivityEventsFile'], 'A13-native.events.jsonl');
      assert.deepEqual(result['toolActivityItemTypes'], ['command_execution', 'command_execution']);
      const executions = result['commandExecutions'];
      assert.ok(Array.isArray(executions));
      assert.equal(executions.length, 2);
      assert.ok(isRecord(executions[1]));
      assert.equal(executions[1]['command'], "python3 -c 'print(46)'");
      assert.equal(executions[1]['aggregatedOutput'], '46\n');
      assert.equal(executions[1]['status'], 'completed');
      const manifest: unknown = JSON.parse(
        fs.readFileSync(path.join(fx.output, 'manifest.json'), 'utf8'),
      );
      assert.ok(isRecord(manifest));
      assert.equal(manifest['generationComplete'], true);
      assert.equal(manifest['acceptanceComplete'], false);
      assert.deepEqual(manifest['acceptanceEvidence'], {
        externalBlindReview: 'missing',
        externalToolReview: 'missing',
      });
    } finally {
      fx.dispose();
    }
  });

  it('keeps baseline and hook generations complete when extra commands await review', async () => {
    for (const arm of ['baseline', 'hook'] as const) {
      const fx = fixture();
      const transport = fakeTransport(fx, { computationCommand: true });
      try {
        await run(fx, transport, { taskIds: ['A03'], arms: [arm] });
        const result: unknown = JSON.parse(
          fs.readFileSync(path.join(fx.output, `A03-${arm}.json`), 'utf8'),
        );
        assert.ok(isRecord(result));
        assert.equal(result['success'], true);
        assert.equal(result['noUnexpectedTools'], false);
        assert.equal(result['externalToolReview'], 'missing');
        if (arm === 'hook') assert.equal(result['hookEmissionProven'], true);
        const manifest: unknown = JSON.parse(
          fs.readFileSync(path.join(fx.output, 'manifest.json'), 'utf8'),
        );
        assert.ok(isRecord(manifest));
        assert.equal(manifest['generationComplete'], true);
        assert.equal(manifest['acceptanceComplete'], false);
      } finally {
        fx.dispose();
      }
    }
  });

  it('retains mutation attempts and unknown tool activity as unapproved review evidence', async () => {
    const fx = fixture();
    const transport = fakeTransport(fx, { mutationCommand: true, unknownToolItem: true });
    try {
      await run(fx, transport, { taskIds: ['A03'], arms: ['native'] });
      const result: unknown = JSON.parse(
        fs.readFileSync(path.join(fx.output, 'A03-native.json'), 'utf8'),
      );
      assert.ok(isRecord(result));
      assert.equal(result['nativeSkillRead'], true);
      assert.equal(result['success'], true);
      assert.equal(result['noUnexpectedTools'], false);
      assert.equal(result['externalToolReview'], 'missing');
      assert.deepEqual(result['toolActivityItemTypes'], [
        'web_search',
        'command_execution',
        'command_execution',
      ]);
      const executions = result['commandExecutions'];
      assert.ok(Array.isArray(executions));
      assert.equal(executions.length, 2);
      assert.ok(isRecord(executions[1]));
      assert.equal(executions[1]['command'], 'npx @albinocrabs/feynman install');
      const manifest: unknown = JSON.parse(
        fs.readFileSync(path.join(fx.output, 'manifest.json'), 'utf8'),
      );
      assert.ok(isRecord(manifest));
      assert.equal(manifest['generationComplete'], true);
      assert.equal(manifest['acceptanceComplete'], false);
      assert.equal(fs.existsSync(path.join(fx.output, 'completion.json')), true);
    } finally {
      fx.dispose();
    }
  });

  it('accepts a complete installed skill read through its cwd-relative path', async () => {
    const fx = fixture();
    const transport = fakeTransport(fx, { relativeSkillRead: true });
    try {
      await run(fx, transport, { taskIds: ['A03'], arms: ['native'] });
      const result: unknown = JSON.parse(
        fs.readFileSync(path.join(fx.output, 'A03-native.json'), 'utf8'),
      );
      assert.ok(isRecord(result));
      assert.equal(result['nativeSkillRead'], true);
      assert.equal(result['success'], true);
      assert.match(String(result['commands']), /^sed .* \.codex\/plugins\/cache\//u);
    } finally {
      fx.dispose();
    }
  });

  it('accepts the original absolute cwd spelling of the installed skill path', async () => {
    const fx = fixture();
    const transport = fakeTransport(fx, { originalAbsoluteSkillRead: true });
    try {
      await run(fx, transport, { taskIds: ['A03'], arms: ['native'] });
      const result: unknown = JSON.parse(
        fs.readFileSync(path.join(fx.output, 'A03-native.json'), 'utf8'),
      );
      assert.ok(isRecord(result));
      assert.equal(result['nativeSkillRead'], true);
      assert.equal(result['success'], true);
    } finally {
      fx.dispose();
    }
  });

  it('rejects an exact skill payload read from a different relative path', async () => {
    const fx = fixture();
    const transport = fakeTransport(fx, { wrongRelativeSkillRead: true });
    try {
      await assert.rejects(
        run(fx, transport, { taskIds: ['A03'], arms: ['native'] }),
        /Model attempt A03-native failed/,
      );
      const result: unknown = JSON.parse(
        fs.readFileSync(path.join(fx.output, 'A03-native.json'), 'utf8'),
      );
      assert.ok(isRecord(result));
      assert.equal(result['nativeSkillRead'], false);
      assert.equal(result['success'], false);
    } finally {
      fx.dispose();
    }
  });

  it('proves hook delivery while preserving preferences and always cleans its home', async () => {
    const fx = fixture();
    const transport = fakeTransport(fx);
    try {
      await run(fx, transport, { taskIds: ['A01'], arms: ['hook'] });
      const result: unknown = JSON.parse(
        fs.readFileSync(path.join(fx.output, 'A01-hook.json'), 'utf8'),
      );
      assert.ok(typeof result === 'object' && result !== null && !Array.isArray(result));
      assert.equal('hookDeliveryProven' in result && result.hookDeliveryProven, true);
      assert.equal('hookEmissionProven' in result && result.hookEmissionProven, true);
      assert.equal('hookPreferencesUnchanged' in result && result.hookPreferencesUnchanged, true);
      assert.equal(transport.trustCalls(), 1);
      assert.deepEqual(transport.callOrder, ['trust', 'exec']);
      assert.match(
        fs.readFileSync(path.join(fx.output, 'hook-trust-verification.json'), 'utf8'),
        /"allSessionStartHooksTrusted": true/,
      );
      const wrapper: unknown = JSON.parse(
        fs.readFileSync(path.join(fx.output, 'hook-capture-wrapper.json'), 'utf8'),
      );
      assert.ok(isRecord(wrapper));
      const frozenAdapter = fs.readFileSync(path.join(fx.output, 'capture-evaluation-hook.ts'));
      assert.equal(
        wrapper['adapterHash'],
        createHash('sha256').update(frozenAdapter).digest('hex'),
      );
      assert.notEqual(wrapper['originalCommand'], wrapper['wrappedCommand']);
      assert.equal(fs.readdirSync(fx.temporaryRoot).length, 0);
      assert.doesNotMatch(
        fs.readFileSync(path.join(fx.output, 'filesystem-final.json'), 'utf8'),
        /"exists": true/,
      );
    } finally {
      fx.dispose();
    }
  });

  it('does not treat an advanced hook counter or runtime events as emission proof', async () => {
    const fx = fixture();
    const transport = fakeTransport(fx, { hookCaptureFailure: true });
    try {
      await assert.rejects(
        run(fx, transport, { taskIds: ['A01'], arms: ['hook'] }),
        /Model attempt A01-hook failed/,
      );
      assert.equal(transport.execCalls(), 1);
      const result: unknown = JSON.parse(
        fs.readFileSync(path.join(fx.output, 'A01-hook.json'), 'utf8'),
      );
      assert.ok(isRecord(result));
      assert.equal(result['hookInvocationCounterAdvanced'], true);
      assert.equal(result['hookInvocationProven'], true);
      assert.equal(result['hookEmissionProven'], false);
      assert.equal(result['hookDeliveryProven'], false);
      assert.equal(fs.readdirSync(fx.temporaryRoot).length, 0);
    } finally {
      fx.dispose();
    }
  });

  it('retains hook trust failure evidence and does not start a model call', async () => {
    const fx = fixture();
    const transport = fakeTransport(fx, { hookTrustFailure: true });
    try {
      await assert.rejects(
        run(fx, transport, { taskIds: ['A01'], arms: ['hook'] }),
        /Hook trust failed: synthetic hook trust failure/,
      );
      assert.equal(transport.trustCalls(), 1);
      assert.equal(transport.execCalls(), 0);
      assert.match(
        fs.readFileSync(path.join(fx.output, 'hook-trust.stderr.txt'), 'utf8'),
        /synthetic hook trust failure/,
      );
      assert.match(
        fs.readFileSync(path.join(fx.output, 'manifest.json'), 'utf8'),
        /"attemptsRecorded": 0/,
      );
      assert.equal(fs.readdirSync(fx.temporaryRoot).length, 0);
    } finally {
      fx.dispose();
    }
  });

  it('cleans isolated homes when completion evidence cannot be written', async () => {
    const fx = fixture();
    const transport = fakeTransport(fx, { completionWriteFailure: true });
    try {
      await assert.rejects(run(fx, transport), /completion\.json/);
      assert.equal(transport.execCalls(), 1);
      assert.equal(fs.readdirSync(fx.temporaryRoot).length, 0);
      const manifest: unknown = JSON.parse(
        fs.readFileSync(path.join(fx.output, 'manifest.json'), 'utf8'),
      );
      assert.ok(isRecord(manifest));
      assert.equal(manifest['generationComplete'], true);
      assert.equal(manifest['acceptanceComplete'], false);
    } finally {
      fx.dispose();
    }
  });

  it('preserves prior attempt count when a later settings change fails', async () => {
    const fx = fixture();
    const transport = fakeTransport(fx, { settingFailureAfterCalls: 58 });
    try {
      await assert.rejects(
        run(fx, transport, { development: false, taskIds: [], arms: [] }),
        /SET-lite-short-set-intensity failed/,
      );
      assert.equal(transport.execCalls(), 58);
      const manifest: unknown = JSON.parse(
        fs.readFileSync(path.join(fx.output, 'manifest.json'), 'utf8'),
      );
      assert.ok(isRecord(manifest));
      assert.equal(manifest['attemptsRecorded'], 58);
      assert.equal(manifest['generationComplete'], false);
      assert.equal(manifest['acceptanceComplete'], false);
      assert.equal(fs.existsSync(path.join(fx.output, 'completion.json')), false);
      assert.equal(fs.readdirSync(fx.temporaryRoot).length, 0);
    } finally {
      fx.dispose();
    }
  });

  it('retains a failed model attempt and does not retry or mark it complete', async () => {
    const fx = fixture();
    const transport = fakeTransport(fx, { modelFailure: true });
    try {
      await assert.rejects(run(fx, transport), /failed; evidence retained/);
      assert.equal(transport.execCalls(), 1);
      assert.match(
        fs.readFileSync(path.join(fx.output, 'A01-baseline.stderr.txt'), 'utf8'),
        /synthetic model failure/,
      );
      const manifestText = fs.readFileSync(path.join(fx.output, 'manifest.json'), 'utf8');
      assert.match(manifestText, /"attemptsRecorded": 1/);
      assert.match(manifestText, /"stoppedAfterFailure": true/);
      assert.match(manifestText, /"acceptanceComplete": false/);
      assert.equal(fs.existsSync(path.join(fx.output, 'completion.json')), false);
      assert.equal(fs.readdirSync(fx.temporaryRoot).length, 0);
    } finally {
      fx.dispose();
    }
  });
});
