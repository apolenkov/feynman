#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { errorMessage } from '../../../scripts/lib/cleanup-error.ts';
import {
  defaultAuthSource,
  removeTemporaryDirectory,
} from '../../../scripts/lib/command-helpers.ts';
import type { Arm, GenerationCall } from '../comparison/call-plan.ts';
import { bindSkillRead } from '../comparison/plan.ts';
import {
  discoverInstalledSkills,
  type HookTrustRunner,
  type SkillDiscoveryRunner,
  trustInstalledHooks,
} from '../delivery/app-server.ts';
import {
  configureDeliveries,
  createSelectedHomes,
  type IsolatedHome,
} from '../delivery/delivery.ts';
import { type EvaluationCommandRunner, runEvaluationCommand } from '../evaluate.ts';
import {
  buildEvaluationManifest,
  cleanupEvaluationHomes,
  finalizeExecutionOutcome,
  inspectGitSource,
  loadSelectedEvaluationPlan,
  verifyFinalComparisonFreeze,
} from './evaluate-ascii-helpers.ts';
import {
  buildArtifactWithFailureEvidence,
  checkedCommand,
  type ManifestState,
  type PackagedArtifact,
  writeGenerationInputs,
  writeJson,
} from './evidence.ts';
import {
  assertOutputAvailable,
  executeSelectedCalls,
  type ExecutionResult,
  failedExecution,
} from './execution.ts';
import {
  parseAsciiEvaluationArguments,
  validateArmSelection,
  validateFinalMode,
} from './options.ts';

export {
  discoverInstalledSkills,
  type HookTrustRunner,
  type SkillDiscoveryRunner,
  trustInstalledHooks,
} from '../delivery/app-server.ts';
export { parseAsciiEvaluationArguments } from './options.ts';

export interface AsciiEvaluationOptions {
  readonly model: string;
  readonly outputDirectory: string;
  readonly root?: string;
  readonly authSource?: string;
  readonly temporaryRoot?: string;
  readonly development?: boolean;
  readonly comparison?: boolean;
  readonly freezeFile?: string;
  readonly comparisonMode?: boolean;
  readonly mode?: 'standard' | 'comparison';
  readonly taskIds?: readonly string[];
  readonly arms?: readonly Arm[];
  readonly runCommand?: EvaluationCommandRunner;
  readonly discoverSkills?: SkillDiscoveryRunner;
  readonly trustHooks?: HookTrustRunner;
  readonly environment?: Readonly<NodeJS.ProcessEnv>;
  readonly now?: () => Date;
  readonly onProgress?: (message: string) => void;
  readonly removeTemporaryHome?: (home: string) => void;
}

interface ResolvedAsciiContext {
  readonly root: string;
  readonly output: string;
  readonly development: boolean;
  readonly comparison: boolean;
  readonly taskIds: readonly string[];
  readonly arms: readonly Arm[];
  readonly environment: Readonly<NodeJS.ProcessEnv>;
  readonly runner: EvaluationCommandRunner;
  readonly discover: SkillDiscoveryRunner;
  readonly trustHooks: HookTrustRunner;
  readonly now: () => Date;
  readonly onProgress: (message: string) => void;
  readonly temporaryRoot: string;
  readonly removeTemporaryHome: (home: string) => void;
  readonly authSource: string;
}

function resolveAsciiContext(options: Readonly<AsciiEvaluationOptions>): ResolvedAsciiContext {
  const environment = options.environment ?? process.env;
  return {
    root: options.root ?? path.resolve(import.meta.dirname, '../../../..'),
    output: path.resolve(options.outputDirectory),
    development: options.development ?? false,
    comparison: options.comparison ?? options.comparisonMode ?? options.mode === 'comparison',
    taskIds: options.taskIds ?? [],
    arms: options.arms ?? [],
    environment,
    runner: options.runCommand ?? runEvaluationCommand,
    discover: options.discoverSkills ?? discoverInstalledSkills,
    trustHooks: options.trustHooks ?? trustInstalledHooks,
    now: options.now ?? (() => new Date()),
    onProgress: options.onProgress ?? ((message: string) => process.stdout.write(`${message}\n`)),
    temporaryRoot: options.temporaryRoot ?? os.tmpdir(),
    removeTemporaryHome: options.removeTemporaryHome ?? removeTemporaryDirectory,
    authSource: options.authSource ?? defaultAuthSource(environment),
  };
}

function bindComparisonCallsIfNeeded(
  comparison: boolean,
  selectedCalls: readonly GenerationCall[],
  delivery: Awaited<ReturnType<typeof configureDeliveries>>,
): readonly GenerationCall[] {
  const nativeHome = delivery.homesByArm.get('native');
  if (!comparison || !nativeHome || !delivery.installedSkill) return selectedCalls;
  const skillRelativePath = path.relative(
    fs.realpathSync(nativeHome.home),
    delivery.installedSkill.path,
  );
  return bindSkillRead(selectedCalls, skillRelativePath);
}

interface DeliveredRunSetup {
  readonly model: string;
  readonly homes: readonly IsolatedHome[];
  readonly artifact: PackagedArtifact;
  readonly selectedCalls: readonly GenerationCall[];
  readonly manifest: ManifestState;
}

async function runDeliveredCalls(
  context: ResolvedAsciiContext,
  setup: DeliveredRunSetup,
): Promise<ExecutionResult> {
  try {
    const delivery = await configureDeliveries(
      { root: context.root, output: context.output },
      { homes: setup.homes, artifact: setup.artifact },
      { runner: context.runner, discover: context.discover, trustHooks: context.trustHooks },
    );
    const calls = bindComparisonCallsIfNeeded(context.comparison, setup.selectedCalls, delivery);
    if (context.comparison) writeGenerationInputs(context.output, calls);
    return executeSelectedCalls(calls, setup.manifest, {
      root: context.root,
      output: context.output,
      model: setup.model,
      runner: context.runner,
      delivery,
      onProgress: context.onProgress,
    });
  } catch (error) {
    return failedExecution(
      setup.manifest,
      error instanceof Error ? error : new Error(errorMessage(error)),
      { attemptsRecorded: setup.manifest.attemptsRecorded, output: context.output },
    );
  }
}

function selectDeliveryArms(selectedCalls: readonly GenerationCall[]): readonly Arm[] {
  const deliveryArm = (arm: Arm): Arm => (arm === 'skill' ? 'native' : arm);
  return (['baseline', 'native', 'hook'] as const).filter((arm) =>
    selectedCalls.some((call) => deliveryArm(call.arm) === arm),
  );
}

interface PreparedAsciiRun {
  readonly plan: ReturnType<typeof loadSelectedEvaluationPlan>;
  readonly git: ReturnType<typeof inspectGitSource>;
  readonly artifact: PackagedArtifact;
  readonly manifest: ManifestState;
}

interface VerifiedPrerequisites {
  readonly plan: ReturnType<typeof loadSelectedEvaluationPlan>;
  readonly git: ReturnType<typeof inspectGitSource>;
  readonly codexVersion: string;
  readonly comparisonFreezeHash: string | undefined;
}

function readCodexCliVersion(runner: EvaluationCommandRunner): string {
  return checkedCommand(runner, {
    command: 'codex',
    args: ['--version'],
    options: { encoding: 'utf8' },
    purpose: 'Codex CLI version lookup',
  }).trim();
}

function verifyRunPrerequisites(
  options: Readonly<AsciiEvaluationOptions>,
  context: ResolvedAsciiContext,
): VerifiedPrerequisites {
  validateArmSelection(context.comparison, context.arms);
  assertOutputAvailable(context.output);
  const filters = { taskIds: context.taskIds, arms: context.arms };
  const plan = loadSelectedEvaluationPlan(context.root, context.comparison, filters);
  const git = inspectGitSource(context.runner, context.root);
  validateFinalMode(context.development, git.sourceStatus, filters);
  const codexVersion = readCodexCliVersion(context.runner);
  const comparisonFreezeHash = verifyFinalComparisonFreeze(context.root, {
    comparison: context.comparison,
    development: context.development,
    freezeFile: options.freezeFile,
    model: options.model,
    codexVersion,
  });
  if (!fs.existsSync(context.authSource))
    throw new Error('Managed file-based Codex auth.json is unavailable');
  return { plan, git, codexVersion, comparisonFreezeHash };
}

function prepareAsciiRun(
  options: Readonly<AsciiEvaluationOptions>,
  context: ResolvedAsciiContext,
): PreparedAsciiRun {
  const { plan, git, codexVersion, comparisonFreezeHash } = verifyRunPrerequisites(
    options,
    context,
  );
  fs.mkdirSync(context.output, { recursive: true });
  const artifact = buildArtifactWithFailureEvidence(
    { root: context.root, output: context.output },
    context.runner,
    context.environment,
  );
  const manifest = buildEvaluationManifest(context.root, artifact, {
    development: context.development,
    comparison: context.comparison,
    model: options.model,
    git,
    plan,
    comparisonFreezeHash,
    codexVersion,
    taskIds: context.taskIds,
    arms: context.arms,
    startedAt: context.now().toISOString(),
  });
  writeJson(path.join(context.output, 'manifest.json'), manifest);
  if (!context.comparison) writeGenerationInputs(context.output, plan.selectedCalls);
  return { plan, git, artifact, manifest };
}

export async function runAsciiEvaluation(options: Readonly<AsciiEvaluationOptions>): Promise<void> {
  const context = resolveAsciiContext(options);
  const { plan, git, artifact, manifest } = prepareAsciiRun(options, context);
  const homes = createSelectedHomes(selectDeliveryArms(plan.selectedCalls), context);
  let terminalError: Error | null = null;
  try {
    const outcome = await runDeliveredCalls(context, {
      model: options.model,
      homes,
      artifact,
      selectedCalls: plan.selectedCalls,
      manifest,
    });
    terminalError = finalizeExecutionOutcome(context.output, outcome, {
      comparison: context.comparison,
      development: context.development,
      selectedCount: plan.selectedCalls.length,
      sourceStatus: git.sourceStatus,
      now: context.now,
    });
  } finally {
    terminalError = cleanupEvaluationHomes(context.output, homes, {
      comparison: context.comparison,
      removeTemporaryHome: context.removeTemporaryHome,
      terminalError,
    });
  }
  if (terminalError !== null) throw terminalError;
}

async function asciiEvaluationMain(args: readonly string[]): Promise<void> {
  try {
    await runAsciiEvaluation(parseAsciiEvaluationArguments(args));
  } catch (error) {
    process.stderr.write(`${errorMessage(error)}\n`);
    process.exitCode = 1;
  }
}

if (import.meta.main) {
  void asciiEvaluationMain(process.argv.slice(2));
}
