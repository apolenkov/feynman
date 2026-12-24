import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import {
  buildCallPlan,
  type GenerationCall,
  parseAsciiFixture,
  parseSuppressionFixture,
} from '../../../evals/runner/comparison/call-plan.ts';
import { readAsciiFixture } from '../../../evals/runner/comparison/fixtures.ts';
import {
  buildComparisonCallPlan,
  parseUnseenFixture,
  UNSEEN_TASK_IDS,
} from '../../../evals/runner/comparison/plan.ts';
import { newManifest, sourceFileHashes } from '../../../evals/runner/generation/evidence.ts';
import { STANDARD_NATIVE_ACTIVATION } from '../../helpers/evals/ascii-transport.ts';

const ROOT = path.join(import.meta.dirname, '..', '..', '..');

function readFixture(...segments: readonly string[]): string {
  return fs.readFileSync(path.join(ROOT, ...segments), 'utf8');
}

function unseenFixtureText(): string {
  return JSON.stringify({
    version: 1,
    tasks: UNSEEN_TASK_IDS.map((id) => ({
      id,
      prompt: `Transform ${id}.`,
      source: `Source ${id}.`,
      maxColumns: 80,
      facts: [{ id: 'F1', text: `Fact ${id}` }],
      questions: [{ question: `Question ${id}?`, answer: `Answer ${id}` }],
    })),
  });
}

function manifest(
  selectedCalls: readonly GenerationCall[],
  comparison: boolean,
): ReturnType<typeof newManifest> {
  return newManifest({
    development: false,
    model: 'gpt-5.6-luna',
    sourceHead: 'head',
    sourceTree: 'tree',
    sourceStatus: '',
    sourceDiff: '',
    runnerHash: 'runner',
    asciiFixtureHash: 'ascii',
    suppressionFixtureHash: 'suppression',
    protocolHash: 'protocol',
    artifact: { tarball: '/tmp/feynman-candidate.tgz', tarballHash: 't', pointerHash: 'p' },
    codexVersion: 'codex 1.0.0',
    selectedCalls,
    selectedTaskIds: [],
    selectedArms: [],
    startedAt: '2026-12-12T00:00:00.000Z',
    sourceFiles: sourceFileHashes(ROOT),
    ...(comparison ? { comparison: true, unseenFixtureHash: 'unseen' } : {}),
  });
}

const asciiTasks = parseAsciiFixture(readAsciiFixture(ROOT));

const suppressionTasks = parseSuppressionFixture(readFixture('evals', 'evals.json'));

test('manifest activation per mode: records every U and A skill call of the comparison as explicitly activated', () => {
  const unseenTasks = parseUnseenFixture(unseenFixtureText());
  const plan = buildComparisonCallPlan(unseenTasks, asciiTasks, suppressionTasks);
  assert.deepEqual(manifest(plan, true).nativeActivation, {
    explicitMainTaskIds: [...UNSEEN_TASK_IDS, ...asciiTasks.map((task) => task.id)],
    automaticMainTaskIds: [],
    suppression: 'explicit',
  });
});

test('manifest activation per mode: records only the skill arm as the source of explicit comparison activation', () => {
  const unseenTasks = parseUnseenFixture(unseenFixtureText());
  const plan = buildComparisonCallPlan(unseenTasks, asciiTasks, suppressionTasks);
  const baselineOnly = plan.filter((call) => call.arm === 'baseline');
  assert.deepEqual(manifest(baselineOnly, true).nativeActivation, {
    explicitMainTaskIds: [],
    automaticMainTaskIds: [],
    suppression: 'explicit',
  });
});

test('manifest activation per mode: keeps the standard 67-call activation untouched', () => {
  const plan = buildCallPlan(asciiTasks, suppressionTasks);
  assert.deepEqual(manifest(plan, false).nativeActivation, STANDARD_NATIVE_ACTIVATION);
});
