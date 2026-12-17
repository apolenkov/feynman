import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

import {
  buildCallPlan,
  type GenerationCall,
  parseAsciiFixture,
  parseSuppressionFixture,
} from '../scripts/ascii-call-plan.ts';
import {
  buildComparisonCallPlan,
  parseUnseenFixture,
  UNSEEN_TASK_IDS,
} from '../scripts/ascii-comparison-plan.ts';
import { newManifest, sourceFileHashes } from '../scripts/ascii-evidence.ts';
import { readAsciiFixture } from '../scripts/eval-fixtures.ts';

const ROOT = path.join(import.meta.dirname, '..');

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

describe('manifest activation per mode', () => {
  const asciiTasks = parseAsciiFixture(readAsciiFixture(ROOT));
  const suppressionTasks = parseSuppressionFixture(readFixture('evals', 'evals.json'));

  it('records every U and A skill call of the comparison as explicitly activated', () => {
    const unseenTasks = parseUnseenFixture(unseenFixtureText());
    const plan = buildComparisonCallPlan(unseenTasks, asciiTasks, suppressionTasks);
    assert.deepEqual(manifest(plan, true).nativeActivation, {
      explicitMainTaskIds: [...UNSEEN_TASK_IDS, ...asciiTasks.map((task) => task.id)],
      automaticMainTaskIds: [],
      suppression: 'explicit',
    });
  });

  it('records only the skill arm as the source of explicit comparison activation', () => {
    const unseenTasks = parseUnseenFixture(unseenFixtureText());
    const plan = buildComparisonCallPlan(unseenTasks, asciiTasks, suppressionTasks);
    const baselineOnly = plan.filter((call) => call.arm === 'baseline');
    assert.deepEqual(manifest(baselineOnly, true).nativeActivation, {
      explicitMainTaskIds: [],
      automaticMainTaskIds: [],
      suppression: 'explicit',
    });
  });

  it('keeps the standard 67-call activation untouched', () => {
    const plan = buildCallPlan(asciiTasks, suppressionTasks);
    assert.deepEqual(manifest(plan, false).nativeActivation, {
      explicitMainTaskIds: Array.from(
        { length: 10 },
        (_, index) => `A${String(index + 1).padStart(2, '0')}`,
      ),
      automaticMainTaskIds: ['A11', 'A12', 'A13', 'A14'],
      suppression: 'explicit',
    });
  });
});
