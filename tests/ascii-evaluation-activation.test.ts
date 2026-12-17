// tests/ascii-evaluation-activation.test.ts — activation proof and evidence of the ASCII evaluation
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import { fixture, isRecord, readJsonRecord } from './helpers/ascii-fixture.ts';
import {
  assertPendingAcceptance,
  fakeTransport,
  run,
  runNativeSkillScenario,
} from './helpers/ascii-transport.ts';

function readManifestRecord(outputDir: string): Record<string, unknown> {
  const manifest: unknown = JSON.parse(
    fs.readFileSync(path.join(outputDir, 'manifest.json'), 'utf8'),
  );
  assert.ok(isRecord(manifest));
  return manifest;
}

test('ASCII evaluation runner: activation and evidence: rejects a failed native skill read as activation proof', async () => {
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

test('ASCII evaluation runner: activation and evidence: rejects a partial native skill read as activation proof', async () => {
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

function assertComputationExecution(result: Record<string, unknown>): void {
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
}

test('ASCII evaluation runner: activation and evidence: completes generation after an exact native skill read plus a computation', async () => {
  const fx = fixture();
  const transport = fakeTransport(fx, { computationCommand: true });
  try {
    await run(fx, transport, { taskIds: ['A13'], arms: ['native'] });
    const result = readJsonRecord(path.join(fx.output, 'A13-native.json'));
    assertComputationExecution(result);
    assert.equal(result['success'], true);
    assertPendingAcceptance(readManifestRecord(fx.output));
  } finally {
    fx.dispose();
  }
});

async function runExtraCommandGeneration(
  arm: 'baseline' | 'hook',
): Promise<Record<string, unknown>> {
  const fx = fixture();
  const transport = fakeTransport(fx, { computationCommand: true });
  try {
    await run(fx, transport, { taskIds: ['A03'], arms: [arm] });
    const result = readJsonRecord(path.join(fx.output, `A03-${arm}.json`));
    assert.equal(result['success'], true);
    assert.equal(result['noUnexpectedTools'], false);
    assert.equal(result['externalToolReview'], 'missing');
    if (arm === 'hook') assert.equal(result['hookEmissionProven'], true);
    return readManifestRecord(fx.output);
  } finally {
    fx.dispose();
  }
}

test('ASCII evaluation runner: activation and evidence: keeps baseline and hook generations complete when extra commands await review', async () => {
  for (const arm of ['baseline', 'hook'] as const) {
    const manifest = await runExtraCommandGeneration(arm);
    assert.equal(manifest['generationComplete'], true);
    assert.equal(manifest['acceptanceComplete'], false);
  }
});

test('ASCII evaluation runner: activation and evidence: retains mutation attempts and unknown tool activity as unapproved review evidence', async () => {
  await runNativeSkillScenario({ mutationCommand: true, unknownToolItem: true }, (result, out) => {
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
    const manifest: unknown = JSON.parse(fs.readFileSync(path.join(out, 'manifest.json'), 'utf8'));
    assert.ok(isRecord(manifest));
    assert.equal(manifest['generationComplete'], true);
    assert.equal(manifest['acceptanceComplete'], false);
    assert.equal(fs.existsSync(path.join(out, 'completion.json')), true);
  });
});

test('ASCII evaluation runner: activation and evidence: accepts a complete installed skill read through its cwd-relative path', async () => {
  await runNativeSkillScenario({ relativeSkillRead: true }, (result) => {
    assert.equal(result['nativeSkillRead'], true);
    assert.equal(result['success'], true);
    assert.match(String(result['commands']), /^sed .* \.codex\/plugins\/cache\//u);
  });
});

test('ASCII evaluation runner: activation and evidence: accepts the original absolute cwd spelling of the installed skill path', async () => {
  await runNativeSkillScenario({ originalAbsoluteSkillRead: true }, (result) => {
    assert.equal(result['nativeSkillRead'], true);
    assert.equal(result['success'], true);
  });
});

test('ASCII evaluation runner: activation and evidence: rejects an exact skill payload read from a different relative path', async () => {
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

function assertHookCaptureArtifacts(output: string): void {
  assert.match(
    fs.readFileSync(path.join(output, 'hook-trust-verification.json'), 'utf8'),
    /"allSessionStartHooksTrusted": true/,
  );
  const wrapper = readJsonRecord(path.join(output, 'hook-capture-wrapper.json'));
  const frozenAdapter = fs.readFileSync(path.join(output, 'capture-evaluation-hook.ts'));
  assert.equal(wrapper['adapterHash'], createHash('sha256').update(frozenAdapter).digest('hex'));
  assert.notEqual(wrapper['originalCommand'], wrapper['wrappedCommand']);
  assert.doesNotMatch(
    fs.readFileSync(path.join(output, 'filesystem-final.json'), 'utf8'),
    /"exists": true/,
  );
}

test('ASCII evaluation runner: activation and evidence: proves hook delivery while preserving preferences and always cleans its home', async () => {
  const fx = fixture();
  const transport = fakeTransport(fx);
  try {
    await run(fx, transport, { taskIds: ['A01'], arms: ['hook'] });
    const result = readJsonRecord(path.join(fx.output, 'A01-hook.json'));
    assert.equal(result['hookDeliveryProven'], true);
    assert.equal(result['hookEmissionProven'], true);
    assert.equal(result['hookPreferencesUnchanged'], true);
    assert.equal(transport.trustCalls(), 1);
    assert.deepEqual(transport.callOrder, ['trust', 'exec']);
    assertHookCaptureArtifacts(fx.output);
    assert.equal(fs.readdirSync(fx.temporaryRoot).length, 0);
  } finally {
    fx.dispose();
  }
});

test('ASCII evaluation runner: activation and evidence: does not treat an advanced hook counter or runtime events as emission proof', async () => {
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

test('ASCII evaluation runner: activation and evidence: retains hook trust failure evidence and does not start a model call', async () => {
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

test('ASCII evaluation runner: activation and evidence: cleans isolated homes when completion evidence cannot be written', async () => {
  const fx = fixture();
  const transport = fakeTransport(fx, { completionWriteFailure: true });
  try {
    await assert.rejects(run(fx, transport), /completion\.json/);
    assert.equal(transport.execCalls(), 1);
    assert.equal(fs.readdirSync(fx.temporaryRoot).length, 0);
    const manifest = readManifestRecord(fx.output);
    assert.equal(manifest['generationComplete'], true);
    assert.equal(manifest['acceptanceComplete'], false);
  } finally {
    fx.dispose();
  }
});

test('ASCII evaluation runner: activation and evidence: preserves prior attempt count when a later settings change fails', async () => {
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

test('ASCII evaluation runner: activation and evidence: retains a failed model attempt and does not retry or mark it complete', async () => {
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
