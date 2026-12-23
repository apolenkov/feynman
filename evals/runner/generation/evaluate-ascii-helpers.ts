import fs from 'node:fs';
import path from 'node:path';

import { errorMessage } from '../../../scripts/lib/cleanup-error.ts';
import {
  type Arm,
  buildCallPlan,
  EXPECTED_MODEL_CALLS,
  type GenerationCall,
  parseAsciiFixture,
  parseSuppressionFixture,
  selectCalls,
} from '../comparison/call-plan.ts';
import { readAsciiFixture, readUnseenFixture } from '../comparison/fixtures.ts';
import { readComparisonFreeze, verifyComparisonFreeze } from '../comparison/freeze.ts';
import {
  buildComparisonCallPlan,
  EXPECTED_COMPARISON_CALLS,
  parseUnseenFixture,
} from '../comparison/plan.ts';
import type { IsolatedHome } from '../delivery/delivery.ts';
import type { EvaluationCommandRunner } from '../evaluate.ts';
import {
  asciiRunnerHash,
  checkedCommand,
  combinedError,
  type ManifestState,
  newManifest,
  type PackagedArtifact,
  sha256,
  sourceFileHashes,
  withManifestProgress,
  writeJson,
} from './evidence.ts';
import type { ExecutionResult } from './execution.ts';

export interface LoadedEvaluationPlan {
  readonly asciiFixtureText: string;
  readonly suppressionFixtureText: string;
  readonly unseenFixtureText: string | null;
  readonly selectedCalls: readonly GenerationCall[];
}

export interface GitSourceState {
  readonly sourceHead: string;
  readonly sourceTree: string;
  readonly sourceStatus: string;
  readonly sourceDiff: string;
}

export function loadSelectedEvaluationPlan(
  root: string,
  comparison: boolean,
  filters: Readonly<{ taskIds: readonly string[]; arms: readonly Arm[] }>,
): LoadedEvaluationPlan {
  const asciiFixtureText = readAsciiFixture(root);
  const suppressionFixtureText = fs.readFileSync(path.join(root, 'evals', 'evals.json'), 'utf8');
  const asciiTasks = parseAsciiFixture(asciiFixtureText);
  const suppressionTasks = parseSuppressionFixture(suppressionFixtureText);
  const unseenFixtureText = comparison ? readUnseenFixture(root) : null;
  const fullPlan =
    unseenFixtureText === null
      ? buildCallPlan(asciiTasks, suppressionTasks)
      : buildComparisonCallPlan(
          parseUnseenFixture(unseenFixtureText),
          asciiTasks,
          suppressionTasks,
        );
  const selectedCalls = selectCalls(fullPlan, filters.taskIds, filters.arms);
  if (selectedCalls.length === 0) {
    throw new Error('The selected task and arm filters match no calls');
  }
  return { asciiFixtureText, suppressionFixtureText, unseenFixtureText, selectedCalls };
}

export function inspectGitSource(runner: EvaluationCommandRunner, root: string): GitSourceState {
  const options = { cwd: root, encoding: 'utf8' as const };
  const git = (args: readonly string[], purpose: string): string =>
    checkedCommand(runner, { command: 'git', args, options, purpose });
  return {
    sourceHead: git(['rev-parse', 'HEAD'], 'Source HEAD lookup').trim(),
    sourceTree: git(['rev-parse', 'HEAD^{tree}'], 'Source tree lookup').trim(),
    sourceStatus: git(
      ['status', '--porcelain=v1', '--untracked-files=all'],
      'Source status lookup',
    ).trimEnd(),
    sourceDiff: git(['diff', 'HEAD', '--binary'], 'Source diff lookup'),
  };
}

export function verifyFinalComparisonFreeze(
  root: string,
  spec: Readonly<{
    comparison: boolean;
    development: boolean;
    freezeFile: string | undefined;
    model: string;
    codexVersion: string;
  }>,
): string | undefined {
  if (!spec.comparison || spec.development) return undefined;
  if (spec.freezeFile === undefined) {
    throw new Error('Final paired comparison requires --freeze <freeze.json>');
  }
  const freeze = readComparisonFreeze(spec.freezeFile);
  verifyComparisonFreeze(root, freeze);
  if (freeze.generatingModel !== spec.model) {
    throw new Error('Generating model does not match the comparison freeze');
  }
  if (freeze.codexCli !== spec.codexVersion) {
    throw new Error('Codex CLI version does not match the comparison freeze');
  }
  return sha256(fs.readFileSync(spec.freezeFile));
}

export interface EvaluationManifestDetails {
  readonly development: boolean;
  readonly comparison: boolean;
  readonly model: string;
  readonly git: GitSourceState;
  readonly plan: LoadedEvaluationPlan;
  readonly comparisonFreezeHash: string | undefined;
  readonly codexVersion: string;
  readonly taskIds: readonly string[];
  readonly arms: readonly Arm[];
  readonly startedAt: string;
}

function optionalComparisonHashes(
  details: EvaluationManifestDetails,
): Readonly<{ unseenFixtureHash?: string; comparisonFreezeHash?: string }> {
  return {
    ...(details.plan.unseenFixtureText === null
      ? {}
      : { unseenFixtureHash: sha256(details.plan.unseenFixtureText) }),
    ...(details.comparisonFreezeHash === undefined
      ? {}
      : { comparisonFreezeHash: details.comparisonFreezeHash }),
  };
}

export function buildEvaluationManifest(
  root: string,
  artifact: PackagedArtifact,
  details: EvaluationManifestDetails,
): ManifestState {
  const protocolPath = path.join(root, 'evals', 'ascii-transformation-protocol.md');
  return newManifest({
    development: details.development,
    model: details.model,
    ...details.git,
    runnerHash: asciiRunnerHash(),
    asciiFixtureHash: sha256(details.plan.asciiFixtureText),
    suppressionFixtureHash: sha256(details.plan.suppressionFixtureText),
    comparison: details.comparison,
    ...optionalComparisonHashes(details),
    protocolHash: sha256(fs.readFileSync(protocolPath)),
    artifact,
    codexVersion: details.codexVersion,
    selectedCalls: details.plan.selectedCalls,
    selectedTaskIds: details.taskIds,
    selectedArms: details.arms,
    startedAt: details.startedAt,
    sourceFiles: sourceFileHashes(root),
  });
}

function recordFailureEvidence(
  output: string,
  outcome: Extract<ExecutionResult, { kind: 'failure' }>,
): Error {
  try {
    writeJson(path.join(output, 'failure.json'), {
      message: outcome.error.message,
      attemptsRecorded: outcome.manifest.attemptsRecorded,
    });
    return outcome.error;
  } catch (error) {
    return combinedError(outcome.error, error, 'Failure evidence write failed');
  }
}

function writeCompletionFiles(
  output: string,
  completedManifest: ManifestState,
  fullGenerationComplete: boolean,
): Error | null {
  try {
    writeJson(path.join(output, 'manifest.json'), completedManifest);
    writeJson(path.join(output, 'completion.json'), {
      generationComplete: true,
      fullGenerationComplete,
      acceptanceComplete: false,
      eligibleForReview: fullGenerationComplete,
      acceptanceEvidence: completedManifest.acceptanceEvidence,
      attempts: completedManifest.attemptsRecorded,
      completedAt: completedManifest.completedAt,
    });
    return null;
  } catch (error) {
    return error instanceof Error
      ? error
      : new Error(`Completion evidence failed: ${String(error)}`);
  }
}

export function finalizeExecutionOutcome(
  output: string,
  outcome: ExecutionResult,
  meta: Readonly<{
    comparison: boolean;
    development: boolean;
    selectedCount: number;
    sourceStatus: string;
    now: () => Date;
  }>,
): Error | null {
  if (outcome.kind === 'failure') return recordFailureEvidence(output, outcome);
  const expectedModelCalls = meta.comparison ? EXPECTED_COMPARISON_CALLS : EXPECTED_MODEL_CALLS;
  const fullGenerationComplete =
    !meta.development &&
    meta.selectedCount === expectedModelCalls &&
    meta.sourceStatus.length === 0;
  const completedManifest = withManifestProgress(outcome.manifest, {
    generationComplete: true,
    fullGenerationComplete,
    acceptanceComplete: false,
    eligibleForReview: fullGenerationComplete,
    attemptsRecorded: outcome.manifest.attemptsRecorded,
    stoppedAfterFailure: false,
    completedAt: meta.now().toISOString(),
  });
  return writeCompletionFiles(output, completedManifest, fullGenerationComplete);
}

function mergeCleanupError(current: Error | null, nextError: Error, label: string): Error {
  return current === null ? nextError : combinedError(current, nextError, label);
}

function writeFinalFilesystemEvidence(
  output: string,
  homes: readonly IsolatedHome[],
  meta: Readonly<{
    reportedArm: (arm: Arm) => Arm;
    cleanupFailures: readonly string[];
    terminalError: Error | null;
  }>,
): Error | null {
  try {
    writeJson(path.join(output, 'filesystem-final.json'), {
      temporaryHomes: homes.map((home) => ({
        arm: meta.reportedArm(home.arm),
        path: home.home,
        exists: fs.existsSync(home.home),
      })),
      cleanupFailures: meta.cleanupFailures,
      authContentsRecorded: false,
    });
    return meta.terminalError;
  } catch (error) {
    const nextError = error instanceof Error ? error : new Error(errorMessage(error));
    return mergeCleanupError(meta.terminalError, nextError, 'Filesystem evidence write failed');
  }
}

function removeHomesWithFailures(
  homes: readonly IsolatedHome[],
  reportedArm: (arm: Arm) => Arm,
  removeTemporaryHome: (home: string) => void,
): readonly string[] {
  return homes.flatMap((home): readonly string[] => {
    try {
      removeTemporaryHome(home.home);
      return [];
    } catch (error) {
      return [`${reportedArm(home.arm)}: ${errorMessage(error)}`];
    }
  });
}

export function cleanupEvaluationHomes(
  output: string,
  homes: readonly IsolatedHome[],
  context: Readonly<{
    comparison: boolean;
    removeTemporaryHome: (home: string) => void;
    terminalError: Error | null;
  }>,
): Error | null {
  const reportedArm = (arm: Arm): Arm => (context.comparison && arm === 'native' ? 'skill' : arm);
  const cleanupFailures = removeHomesWithFailures(homes, reportedArm, context.removeTemporaryHome);
  const terminalError =
    cleanupFailures.length === 0
      ? context.terminalError
      : mergeCleanupError(
          context.terminalError,
          new Error(`Temporary cleanup failed: ${cleanupFailures.join('; ')}`),
          'Additional cleanup failure',
        );
  return writeFinalFilesystemEvidence(output, homes, {
    reportedArm,
    cleanupFailures,
    terminalError,
  });
}
