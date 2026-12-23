import { hash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  type Arm,
  AUTOMATIC_NATIVE_TASKS,
  EXPECTED_MODEL_CALLS,
  EXPLICIT_NATIVE_TASKS,
  type GenerationCall,
  NATIVE_INVOCATION_PREFIX,
  PROMPT_TEMPLATE,
} from '../comparison/call-plan.ts';
import { EXPECTED_COMPARISON_CALLS } from '../comparison/plan.ts';

export const REASONING = 'medium';

export interface PackagedArtifact {
  readonly tarball: string;
  readonly tarballHash: string;
  readonly pointerHash: string;
}

export interface ManifestState {
  readonly protocol: 1;
  readonly mode: 'final' | 'development';
  readonly model: string;
  readonly reasoning: typeof REASONING;
  readonly sourceHead: string;
  readonly sourceTree: string;
  readonly sourceStatus: string;
  readonly sourceStatusHash: string;
  readonly sourceDiffHash: string;
  readonly sourceHash: string;
  readonly runnerHash: string;
  readonly asciiFixtureHash: string;
  readonly suppressionFixtureHash: string;
  readonly protocolHash: string;
  readonly promptTemplateHash: string;
  readonly promptTemplate: string;
  readonly nativeInvocationPrefix: string;
  readonly nativeInvocationPrefixHash: string;
  readonly packageTarballHash: string;
  readonly packagePointerHash: string;
  readonly marketplaceHash: string;
  readonly pluginManifestHash: string;
  readonly skillHash: string;
  readonly settingsHash: string;
  readonly rulesHash: string;
  readonly captureAdapterHash: string;
  readonly runtime: Readonly<{
    node: string;
    codex: string;
    platform: NodeJS.Platform;
    architecture: string;
    release: string;
  }>;
  readonly expectedFullModelCalls: number;
  readonly baselineIncluded: true;
  readonly comparison?: true;
  readonly unseenFixtureHash?: string;
  readonly comparisonFreezeHash?: string;
  readonly nativeActivation: Readonly<{
    explicitMainTaskIds: readonly string[];
    automaticMainTaskIds: readonly string[];
    suppression: 'explicit';
  }>;
  readonly providerBuildFingerprint: 'unavailable';
  readonly selectedModelCalls: number;
  readonly selectedTaskIds: readonly string[] | 'all';
  readonly selectedArms: readonly Arm[] | 'all';
  readonly startedAt: string;
  readonly generationComplete: boolean;
  readonly fullGenerationComplete: boolean;
  readonly acceptanceComplete: boolean;
  readonly eligibleForReview: boolean;
  readonly acceptanceEvidence: Readonly<{
    externalBlindReview: 'missing';
    externalToolReview: 'missing';
  }>;
  readonly attemptsRecorded: number;
  readonly stoppedAfterFailure: boolean;
  readonly completedAt?: string;
  readonly failure?: string;
}

export interface NewManifestOptions {
  readonly development: boolean;
  readonly model: string;
  readonly sourceHead: string;
  readonly sourceTree: string;
  readonly sourceStatus: string;
  readonly sourceDiff: string;
  readonly runnerHash: string;
  readonly asciiFixtureHash: string;
  readonly suppressionFixtureHash: string;
  readonly protocolHash: string;
  readonly artifact: PackagedArtifact;
  readonly codexVersion: string;
  readonly selectedCalls: readonly GenerationCall[];
  readonly selectedTaskIds: readonly string[];
  readonly selectedArms: readonly Arm[];
  readonly startedAt: string;
  readonly sourceFiles: ReturnType<typeof sourceFileHashes>;
  readonly comparison?: boolean;
  readonly unseenFixtureHash?: string;
  readonly comparisonFreezeHash?: string;
}

export function sha256(value: string | Buffer): string {
  return hash('sha256', value, 'hex');
}

export function writeJson(file: string, value: unknown): void {
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

export function sourceFileHashes(root: string): Readonly<{
  marketplaceHash: string;
  pluginManifestHash: string;
  skillHash: string;
  settingsHash: string;
  rulesHash: string;
  captureAdapterHash: string;
}> {
  const read = (...segments: readonly string[]): Buffer =>
    fs.readFileSync(path.join(root, ...segments));
  return {
    marketplaceHash: sha256(read('.agents', 'plugins', 'marketplace.json')),
    pluginManifestHash: sha256(read('plugins', 'feynman', '.codex-plugin', 'plugin.json')),
    skillHash: sha256(read('plugins', 'feynman', 'skills', 'feynman', 'SKILL.md')),
    settingsHash: sha256(
      read('plugins', 'feynman', 'skills', 'feynman', 'references', 'settings.md'),
    ),
    rulesHash: sha256(read('rules', 'feynman-contract.md')),
    captureAdapterHash: sha256(read('evals', 'runner', 'delivery', 'capture-evaluation-hook.ts')),
  };
}

/** The comparison activates the skill explicitly on every U and A call and never automatically. */
function comparisonActivation(calls: readonly GenerationCall[]): ManifestState['nativeActivation'] {
  const explicitTaskIds = calls
    .filter((call) => call.arm === 'skill' && call.suite !== 'original-suppression')
    .map((call) => call.taskId);
  return {
    explicitMainTaskIds: [...new Set(explicitTaskIds)],
    automaticMainTaskIds: [],
    suppression: 'explicit',
  };
}

function comparisonManifestExtras(
  options: Readonly<NewManifestOptions>,
): Partial<Pick<ManifestState, 'comparison' | 'unseenFixtureHash' | 'comparisonFreezeHash'>> {
  if (options.comparison !== true) return {};
  return {
    comparison: true,
    unseenFixtureHash: options.unseenFixtureHash ?? '',
    ...(options.comparisonFreezeHash === undefined
      ? {}
      : { comparisonFreezeHash: options.comparisonFreezeHash }),
  };
}

function manifestSourceSection(options: Readonly<NewManifestOptions>) {
  return {
    sourceHead: options.sourceHead,
    sourceTree: options.sourceTree,
    sourceStatus: options.sourceStatus,
    sourceStatusHash: sha256(options.sourceStatus),
    sourceDiffHash: sha256(options.sourceDiff),
    sourceHash: sha256(
      `${options.sourceHead}\0${options.sourceTree}\0${options.sourceStatus}\0${options.sourceDiff}`,
    ),
    runnerHash: options.runnerHash,
    asciiFixtureHash: options.asciiFixtureHash,
    suppressionFixtureHash: options.suppressionFixtureHash,
    protocolHash: options.protocolHash,
    promptTemplateHash: sha256(PROMPT_TEMPLATE),
    promptTemplate: PROMPT_TEMPLATE,
    nativeInvocationPrefix: NATIVE_INVOCATION_PREFIX,
    nativeInvocationPrefixHash: sha256(NATIVE_INVOCATION_PREFIX),
    packageTarballHash: options.artifact.tarballHash,
    packagePointerHash: options.artifact.pointerHash,
    ...options.sourceFiles,
  };
}

function manifestSelectionSection(options: Readonly<NewManifestOptions>) {
  const isComparison = options.comparison === true;
  return {
    expectedFullModelCalls: isComparison ? EXPECTED_COMPARISON_CALLS : EXPECTED_MODEL_CALLS,
    baselineIncluded: true as const,
    nativeActivation: isComparison
      ? comparisonActivation(options.selectedCalls)
      : {
          explicitMainTaskIds: EXPLICIT_NATIVE_TASKS,
          automaticMainTaskIds: AUTOMATIC_NATIVE_TASKS,
          suppression: 'explicit' as const,
        },
    providerBuildFingerprint: 'unavailable' as const,
    selectedModelCalls: options.selectedCalls.length,
    selectedTaskIds:
      options.selectedTaskIds.length === 0 ? ('all' as const) : options.selectedTaskIds,
    selectedArms: options.selectedArms.length === 0 ? ('all' as const) : options.selectedArms,
  };
}

export function newManifest(options: Readonly<NewManifestOptions>): ManifestState {
  return {
    protocol: 1,
    mode: options.development ? 'development' : 'final',
    model: options.model,
    reasoning: REASONING,
    ...manifestSourceSection(options),
    runtime: {
      node: process.version,
      codex: options.codexVersion,
      platform: process.platform,
      architecture: process.arch,
      release: os.release(),
    },
    ...manifestSelectionSection(options),
    startedAt: options.startedAt,
    generationComplete: false,
    fullGenerationComplete: false,
    acceptanceComplete: false,
    eligibleForReview: false,
    acceptanceEvidence: { externalBlindReview: 'missing', externalToolReview: 'missing' },
    attemptsRecorded: 0,
    stoppedAfterFailure: false,
    ...comparisonManifestExtras(options),
  };
}

export function withManifestProgress(
  manifest: ManifestState,
  progress: Readonly<{
    generationComplete: boolean;
    fullGenerationComplete: boolean;
    acceptanceComplete: boolean;
    eligibleForReview: boolean;
    attemptsRecorded: number;
    stoppedAfterFailure: boolean;
    completedAt?: string;
    failure?: string;
  }>,
): ManifestState {
  return { ...manifest, ...progress };
}

// Paths from evals/runner/, in the order of the resolved file paths.
const ASCII_RUNNER_FILES = [
  '../../bin/adapters/codex-config.ts',
  '../../bin/adapters/fs.ts',
  '../../bin/adapters/state-store.ts',
  'comparison/call-plan.ts',
  'comparison/fixtures.ts',
  'comparison/freeze-schema.ts',
  'comparison/freeze.ts',
  'comparison/plan.ts',
  'delivery/app-server-io.ts',
  'delivery/app-server.ts',
  'delivery/delivery.ts',
  'delivery/hook.ts',
  'delivery/setup.ts',
  'delivery/snapshots.ts',
  'evaluate.ts',
  'evaluation-tasks.ts',
  'generation/evaluate-ascii-helpers.ts',
  'generation/evaluate-ascii.ts',
  'generation/evidence-manifest.ts',
  'generation/evidence.ts',
  'generation/execution-verify.ts',
  'generation/execution.ts',
  'generation/options.ts',
  '../../lib/state/index.ts',
  '../../lib/state/model.ts',
  '../../lib/state/rules.ts',
  '../../scripts/lib/cleanup-error.ts',
  '../../scripts/lib/command-helpers.ts',
  '../../scripts/lib/is-record.ts',
] as const;

export function asciiRunnerHash(): string {
  return sha256(
    ASCII_RUNNER_FILES.map((file) =>
      sha256(fs.readFileSync(path.join(import.meta.dirname, '..', file))),
    ).join(''),
  );
}

export function writeGenerationInputs(output: string, calls: readonly GenerationCall[]): void {
  writeJson(
    path.join(output, 'generation-inputs.json'),
    calls.map((call) => ({
      id: call.id,
      taskId: call.taskId,
      suite: call.suite,
      arm: call.arm,
      nativeActivation: call.nativeActivation,
      prompt: call.prompt,
      promptHash: sha256(call.prompt),
      maxColumns: call.maxColumns,
      setting: call.setting,
    })),
  );
}
