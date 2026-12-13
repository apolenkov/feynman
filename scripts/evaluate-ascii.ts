#!/usr/bin/env node
/* eslint-disable max-lines -- The target architecture retains the orchestration entry here. The
   rest of the module, including argument parsing, evidence verification and model-call processing,
   is retained as baseline pending extraction. The registry records this size as it was found,
   without changing implementation sources. Extraction belongs in a separate behavior-preserving
   change. Test: tests/ascii-evaluation-lifecycle.test.ts. */
import path from 'node:path';
import {
  type SkillDiscoveryRunner,
  type HookTrustRunner,
  discoverInstalledSkills,
  trustInstalledHooks,
} from './ascii-app-server.ts';
import fs from 'node:fs';
import os from 'node:os';
import {
  type Arm,
  type GenerationCall,
  parseAsciiFixture,
  parseSuppressionFixture,
  buildCallPlan,
  selectCalls,
  EXPECTED_MODEL_CALLS,
} from './ascii-call-plan.ts';
import {
  EXPECTED_COMPARISON_CALLS,
  bindSkillRead,
  buildComparisonCallPlan,
  parseUnseenFixture,
} from './ascii-comparison-plan.ts';
import {
  buildArtifactWithFailureEvidence,
  assertOutputAvailable,
  type ExecutionResult,
  executeSelectedCalls,
  failedExecution,
} from './ascii-execution.ts';
import { readComparisonFreeze, verifyComparisonFreeze } from './ascii-comparison-freeze.ts';
import {
  parseAsciiEvaluationArguments,
  validateArmSelection,
  validateFinalMode,
} from './ascii-evaluation-options.ts';
export { parseAsciiEvaluationArguments } from './ascii-evaluation-options.ts';
import { type EvaluationCommandRunner, runEvaluationCommand } from './evaluate.ts';
import { createSelectedHomes, configureDeliveries } from './ascii-delivery.ts';

import {
  writeJson,
  errorMessage,
  sha256,
  withManifestProgress,
  combinedError,
  checkedCommand,
  sourceFileHashes,
  newManifest,
  writeGenerationInputs,
} from './ascii-evidence.ts';

export type { SkillDiscoveryResult } from './ascii-app-server.ts';
export type { SkillDiscoveryRunner } from './ascii-app-server.ts';
export type { HookTrustResult } from './ascii-app-server.ts';
export type { HookTrustRunner } from './ascii-app-server.ts';
export { discoverInstalledSkills } from './ascii-app-server.ts';
export { trustInstalledHooks } from './ascii-app-server.ts';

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

/* eslint-disable feynman/no-local-mutation -- Outer I/O boundary retains the terminal error and
   immutable execution result across evidence writes and unconditional isolated-home cleanup;
   manifests are replaced with new values. Test: tests/ascii-evaluation-runner.test.ts. */
/* eslint-disable-next-line max-lines-per-function -- Orchestration entry that target-architecture
   keeps at the old path; interrupted-run and cleanup order are characterized. Test:
   tests/ascii-evaluation-lifecycle.test.ts. */
export async function runAsciiEvaluation(options: Readonly<AsciiEvaluationOptions>): Promise<void> {
  const root = options.root ?? path.resolve(import.meta.dirname, '..');
  const output = path.resolve(options.outputDirectory);
  const development = options.development ?? false;
  const comparison = options.comparison ?? options.comparisonMode ?? options.mode === 'comparison';
  const taskIds = options.taskIds ?? [];
  const arms = options.arms ?? [];
  validateArmSelection(comparison, arms);
  const environment = options.environment ?? process.env;
  const runner = options.runCommand ?? runEvaluationCommand;
  const discover = options.discoverSkills ?? discoverInstalledSkills;
  const trustHooks = options.trustHooks ?? trustInstalledHooks;
  const now = options.now ?? (() => new Date());
  const onProgress =
    options.onProgress ?? ((message: string) => process.stdout.write(`${message}\n`));
  const temporaryRoot = options.temporaryRoot ?? os.tmpdir();
  const removeTemporaryHome =
    options.removeTemporaryHome ??
    ((home: string) => {
      fs.rmSync(home, { recursive: true, force: true });
    });
  const authSource =
    options.authSource ??
    path.join(environment['CODEX_HOME'] ?? path.join(os.homedir(), '.codex'), 'auth.json');

  assertOutputAvailable(output);
  const asciiFixturePath = path.join(root, 'evals', 'ascii-transformation.json');
  if (!fs.existsSync(asciiFixturePath)) {
    throw new Error(`Missing frozen ASCII evaluation fixture: ${asciiFixturePath}`);
  }
  const suppressionFixturePath = path.join(root, 'evals', 'evals.json');
  const asciiFixtureText = fs.readFileSync(asciiFixturePath, 'utf8');
  const suppressionFixtureText = fs.readFileSync(suppressionFixturePath, 'utf8');
  const asciiTasks = parseAsciiFixture(asciiFixtureText);
  const suppressionTasks = parseSuppressionFixture(suppressionFixtureText);
  let unseenFixtureText: string | null = null;
  let fullPlan: readonly GenerationCall[];
  if (comparison) {
    const unseenFixturePath = path.join(root, 'evals', 'unseen-tasks.json');
    if (!fs.existsSync(unseenFixturePath)) {
      throw new Error(`Missing paired-comparison fixture: ${unseenFixturePath}`);
    }
    unseenFixtureText = fs.readFileSync(unseenFixturePath, 'utf8');
    const unseenTasks = parseUnseenFixture(unseenFixtureText);
    fullPlan = buildComparisonCallPlan(unseenTasks, asciiTasks, suppressionTasks);
  } else {
    fullPlan = buildCallPlan(asciiTasks, suppressionTasks);
  }
  const selectedCalls = selectCalls(fullPlan, taskIds, arms);
  if (selectedCalls.length === 0)
    throw new Error('The selected task and arm filters match no calls');

  const sourceHead = checkedCommand(
    runner,
    'git',
    ['rev-parse', 'HEAD'],
    { cwd: root, encoding: 'utf8' },
    'Source HEAD lookup',
  ).trim();
  const sourceTree = checkedCommand(
    runner,
    'git',
    ['rev-parse', 'HEAD^{tree}'],
    { cwd: root, encoding: 'utf8' },
    'Source tree lookup',
  ).trim();
  const sourceStatus = checkedCommand(
    runner,
    'git',
    ['status', '--porcelain=v1', '--untracked-files=all'],
    { cwd: root, encoding: 'utf8' },
    'Source status lookup',
  ).trimEnd();
  const sourceDiff = checkedCommand(
    runner,
    'git',
    ['diff', 'HEAD', '--binary'],
    { cwd: root, encoding: 'utf8' },
    'Source diff lookup',
  );
  validateFinalMode(development, sourceStatus, taskIds, arms);
  const codexVersion = checkedCommand(
    runner,
    'codex',
    ['--version'],
    { encoding: 'utf8' },
    'Codex CLI version lookup',
  ).trim();
  let comparisonFreezeHash: string | undefined;
  if (comparison && !development) {
    if (options.freezeFile === undefined) {
      throw new Error('Final paired comparison requires --freeze <freeze.json>');
    }
    const freeze = readComparisonFreeze(options.freezeFile);
    verifyComparisonFreeze(root, freeze);
    if (freeze.generatingModel !== options.model) {
      throw new Error('Generating model does not match the comparison freeze');
    }
    if (freeze.codexCli !== codexVersion) {
      throw new Error('Codex CLI version does not match the comparison freeze');
    }
    comparisonFreezeHash = sha256(fs.readFileSync(options.freezeFile));
  }
  if (!fs.existsSync(authSource))
    throw new Error('Managed file-based Codex auth.json is unavailable');

  fs.mkdirSync(output, { recursive: true });
  const artifact = buildArtifactWithFailureEvidence(root, output, runner, environment);
  const sourceFiles = sourceFileHashes(root);
  const protocolPath = path.join(root, 'evals', 'ascii-transformation-protocol.md');
  const manifest = newManifest({
    development,
    model: options.model,
    sourceHead,
    sourceTree,
    sourceStatus,
    sourceDiff,
    runnerHash: sha256(
      [
        '../lib/state/index.ts',
        '../lib/state/model.ts',
        '../lib/state/rules.ts',
        'ascii-app-server.ts',
        'ascii-call-plan.ts',
        'ascii-comparison-freeze.ts',
        'ascii-comparison-plan.ts',
        'ascii-delivery-snapshots.ts',
        'ascii-delivery.ts',
        'ascii-evaluation-options.ts',
        'ascii-evidence.ts',
        'ascii-execution.ts',
        'evaluate-ascii.ts',
        'evaluate.ts',
        'evaluation-tasks.ts',
      ]
        .map((file) => sha256(fs.readFileSync(path.join(import.meta.dirname, file))))
        .join(''),
    ),
    asciiFixtureHash: sha256(asciiFixtureText),
    suppressionFixtureHash: sha256(suppressionFixtureText),
    ...(unseenFixtureText === null ? {} : { unseenFixtureHash: sha256(unseenFixtureText) }),
    comparison,
    ...(comparisonFreezeHash === undefined ? {} : { comparisonFreezeHash }),
    protocolHash: sha256(fs.readFileSync(protocolPath)),
    artifact,
    codexVersion,
    selectedCalls,
    selectedTaskIds: taskIds,
    selectedArms: arms,
    startedAt: now().toISOString(),
    sourceFiles,
  });
  writeJson(path.join(output, 'manifest.json'), manifest);
  if (!comparison) writeGenerationInputs(output, selectedCalls);

  const deliveryArm = (arm: Arm): Arm => (arm === 'skill' ? 'native' : arm);
  const reportedArm = (arm: Arm): Arm => (comparison && arm === 'native' ? 'skill' : arm);
  const selectedArms = (['baseline', 'native', 'hook'] as const).filter((arm) =>
    selectedCalls.some((call) => deliveryArm(call.arm) === arm),
  );
  const homes = createSelectedHomes(
    selectedArms,
    temporaryRoot,
    authSource,
    environment,
    removeTemporaryHome,
  );
  let terminalError: Error | null = null;
  try {
    let outcome: ExecutionResult;
    try {
      const delivery = await configureDeliveries(
        root,
        output,
        homes,
        artifact,
        runner,
        discover,
        trustHooks,
      );
      const nativeHome = delivery.homesByArm.get('native');
      const calls =
        comparison && nativeHome && delivery.installedSkill
          ? bindSkillRead(
              selectedCalls,
              path.relative(fs.realpathSync(nativeHome.home), delivery.installedSkill.path),
            )
          : selectedCalls;
      if (comparison) writeGenerationInputs(output, calls);
      outcome = executeSelectedCalls(calls, 0, manifest, {
        root,
        output,
        model: options.model,
        runner,
        delivery,
        onProgress,
      });
    } catch (error) {
      outcome = failedExecution(
        manifest,
        error instanceof Error ? error : new Error(errorMessage(error)),
        manifest.attemptsRecorded,
        output,
      );
    }
    if (outcome.kind === 'failure') {
      terminalError = outcome.error;
      try {
        writeJson(path.join(output, 'failure.json'), {
          message: outcome.error.message,
          attemptsRecorded: outcome.manifest.attemptsRecorded,
        });
      } catch (error) {
        terminalError = combinedError(outcome.error, error, 'Failure evidence write failed');
      }
    } else {
      const expectedModelCalls = comparison ? EXPECTED_COMPARISON_CALLS : EXPECTED_MODEL_CALLS;
      const fullGenerationComplete =
        !development && selectedCalls.length === expectedModelCalls && sourceStatus.length === 0;
      const completedManifest = withManifestProgress(outcome.manifest, {
        generationComplete: true,
        fullGenerationComplete,
        acceptanceComplete: false,
        eligibleForReview: fullGenerationComplete,
        attemptsRecorded: outcome.manifest.attemptsRecorded,
        stoppedAfterFailure: false,
        completedAt: now().toISOString(),
      });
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
      } catch (error) {
        terminalError =
          error instanceof Error
            ? error
            : new Error(`Completion evidence failed: ${String(error)}`);
      }
    }
  } finally {
    const cleanupFailures = homes.flatMap((home): readonly string[] => {
      try {
        removeTemporaryHome(home.home);
        return [];
      } catch (error) {
        return [`${reportedArm(home.arm)}: ${errorMessage(error)}`];
      }
    });
    if (cleanupFailures.length > 0) {
      const cleanupError = new Error(`Temporary cleanup failed: ${cleanupFailures.join('; ')}`);
      terminalError =
        terminalError === null
          ? cleanupError
          : combinedError(terminalError, cleanupError, 'Additional cleanup failure');
    }
    try {
      writeJson(path.join(output, 'filesystem-final.json'), {
        temporaryHomes: homes.map((home) => ({
          arm: reportedArm(home.arm),
          path: home.home,
          exists: fs.existsSync(home.home),
        })),
        cleanupFailures,
        authContentsRecorded: false,
      });
    } catch (error) {
      terminalError =
        terminalError === null
          ? error instanceof Error
            ? error
            : new Error(errorMessage(error))
          : combinedError(terminalError, error, 'Filesystem evidence write failed');
    }
  }
  if (terminalError !== null) throw terminalError;
}
/* eslint-enable feynman/no-local-mutation */

/* eslint-disable feynman/no-local-mutation -- Outer CLI boundary reports failure after the runner
   completes isolated-home cleanup. Test: tests/ascii-evaluation-runner.test.ts. */
async function asciiEvaluationMain(args: readonly string[]): Promise<void> {
  try {
    const parsed = parseAsciiEvaluationArguments(args);
    await runAsciiEvaluation(parsed);
  } catch (error) {
    process.stderr.write(`${errorMessage(error)}\n`);
    process.exitCode = 1;
  }
}
/* eslint-enable feynman/no-local-mutation */

if (import.meta.main) {
  void asciiEvaluationMain(process.argv.slice(2));
}
/* eslint-enable max-lines */
