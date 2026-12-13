// Generation call execution and evidence checks for scripts/evaluate-ascii.ts.
/* eslint-disable max-lines -- Moved unchanged from evaluate-ascii.ts, which holds the same reviewed
   exception; model-call processing is one ordered flow. Test:
   tests/ascii-evaluation-lifecycle.test.ts. */
import path from 'node:path';
import fs from 'node:fs';
import { isRecord, type GenerationCall } from './ascii-call-plan.ts';
import { type EvaluationCommandRunner } from './evaluate.ts';
import {
  type IsolatedHome,
  type InstalledSkill,
  type HookWrapper,
  type DeliveryContext,
  applySetting,
} from './ascii-delivery.ts';
import {
  hookPreferenceSnapshot,
  sameSnapshot,
  nativeSnapshot,
} from './ascii-delivery-snapshots.ts';
import {
  type PackagedArtifact,
  REASONING,
  buildAndVerifyArtifact,
  writeJson,
  errorMessage,
  MAX_BUFFER_BYTES,
  eventSummary,
  type ManifestState,
  sha256,
  readInjectionCount,
  parseJsonLines,
  commandFailed,
  withManifestProgress,
  combinedError,
} from './ascii-evidence.ts';
import { assertTagPairs, readRulesForIntensity, applyOutputStyle } from '../lib/state/index.ts';

const MODEL_TIMEOUT_MS = 240_000;

export function buildArtifactWithFailureEvidence(
  root: string,
  output: string,
  runner: EvaluationCommandRunner,
  environment: Readonly<NodeJS.ProcessEnv>,
): PackagedArtifact {
  try {
    return buildAndVerifyArtifact(root, output, runner, environment);
  } catch (error) {
    writeJson(path.join(output, 'failure.json'), {
      message: errorMessage(error),
      attemptsRecorded: 0,
      phase: 'package-preflight',
    });
    throw error instanceof Error ? error : new Error(errorMessage(error));
  }
}

export function modelArguments(
  model: string,
  home: IsolatedHome,
  prompt: string,
): readonly string[] {
  return [
    'exec',
    '--ephemeral',
    '--skip-git-repo-check',
    '--sandbox',
    'read-only',
    '--json',
    '-m',
    model,
    '-c',
    `model_reasoning_effort="${REASONING}"`,
    '-C',
    home.home,
    prompt,
  ];
}

export function nativeSkillReadIsProven(
  executions: ReturnType<typeof eventSummary>['commandExecutions'],
  installed: InstalledSkill,
  cwd: string,
): boolean {
  const expectedOutput = fs.readFileSync(installed.path, 'utf8');
  const installedRealPath = fs.realpathSync(installed.path);
  const cwdRealPath = fs.realpathSync(cwd);
  const relativePath = path.relative(cwdRealPath, installedRealPath);
  const allowedPaths = [
    installed.path,
    installedRealPath,
    path.resolve(cwd, relativePath),
    relativePath,
    `.${path.sep}${relativePath}`,
  ];
  const referencesInstalledSkill = (command: string): boolean =>
    !path.isAbsolute(relativePath) &&
    !relativePath.startsWith(`..${path.sep}`) &&
    allowedPaths.some((candidate) => {
      const index = command.indexOf(candidate);
      if (index < 0) return false;
      const before = command[index - 1];
      const after = command[index + candidate.length];
      const boundary = (value: string | undefined): boolean =>
        value === undefined || /[\s'"=]/u.test(value);
      return boundary(before) && boundary(after);
    });
  return executions.some(
    (execution) =>
      referencesInstalledSkill(execution.command) &&
      execution.status === 'completed' &&
      execution.exitCode === 0 &&
      execution.aggregatedOutput === expectedOutput,
  );
}

export function assertOutputAvailable(output: string): void {
  if (fs.existsSync(output) && fs.readdirSync(output).length > 0) {
    throw new Error(`Refusing to overwrite non-empty evidence directory: ${output}`);
  }
}

export type ExecutionResult =
  | { readonly kind: 'success'; readonly manifest: ManifestState }
  | { readonly kind: 'failure'; readonly manifest: ManifestState; readonly error: Error };

export function expectedHookOutput(packageRoot: string, call: GenerationCall): string {
  const rules = fs.readFileSync(path.join(packageRoot, 'rules', 'feynman-contract.md'), 'utf8');
  if (!assertTagPairs(rules))
    throw new Error('Packaged hook contract has unbalanced intensity tags');
  const intensity = call.setting?.intensity ?? 'full';
  const outputStyle = call.setting?.outputStyle ?? 'full';
  const selectedRules = readRulesForIntensity(rules, intensity);
  if (selectedRules === '') throw new Error(`Packaged hook contract has no ${intensity} rules`);
  return applyOutputStyle(selectedRules, outputStyle);
}

/* eslint-disable-next-line max-lines-per-function -- Checks captured hook evidence against the run;
   one verification with ordered refusals. Test: tests/ascii-evaluation-runner.test.ts. */
export function verifyHookCapture(
  capturePath: string,
  wrapper: HookWrapper,
  expectedOutput: string,
): Readonly<Record<string, unknown>> {
  const read = (():
    | { readonly kind: 'value'; readonly value: unknown }
    | { readonly kind: 'error'; readonly message: string } => {
    try {
      const value: unknown = JSON.parse(fs.readFileSync(capturePath, 'utf8'));
      return { kind: 'value', value };
    } catch (error) {
      return { kind: 'error', message: errorMessage(error) };
    }
  })();
  if (read.kind === 'error') {
    return {
      observed: false,
      emissionProven: false,
      parseError: read.message,
      expectedOutputHash: sha256(expectedOutput),
    };
  }
  const parsed = read.value;
  if (!isRecord(parsed)) {
    return {
      observed: true,
      emissionProven: false,
      parseError: 'Hook capture must be an object',
      expectedOutputHash: sha256(expectedOutput),
    };
  }
  const stdout = parsed['stdout'];
  const expectedOutputHash = sha256(expectedOutput);
  const observedOutputHash = typeof stdout === 'string' ? sha256(stdout) : null;
  const emissionProven =
    parsed['version'] === 1 &&
    parsed['originalCommand'] === wrapper.originalCommand &&
    parsed['exitCode'] === 0 &&
    parsed['signal'] === null &&
    parsed['relayError'] === null &&
    stdout === expectedOutput &&
    parsed['stdoutHash'] === expectedOutputHash &&
    observedOutputHash === expectedOutputHash;
  return {
    observed: true,
    emissionProven,
    parseError: null,
    version: parsed['version'],
    originalCommandMatches: parsed['originalCommand'] === wrapper.originalCommand,
    exitCode: parsed['exitCode'],
    signal: parsed['signal'],
    relayError: parsed['relayError'],
    stdoutLength: typeof stdout === 'string' ? Buffer.byteLength(stdout) : null,
    stdoutHash: parsed['stdoutHash'],
    observedOutputHash,
    expectedOutputLength: Buffer.byteLength(expectedOutput),
    expectedOutputHash,
  };
}

/* eslint-disable-next-line max-lines-per-function -- Keep effect order visible. Executes one model
   attempt, saves events and stderr, then writes the per-call evidence. The runner test checks that
   a failed attempt runs only once. Test: tests/ascii-evaluation-runner.test.ts. */
export function executeModelCall(
  call: GenerationCall,
  options: Readonly<{
    root: string;
    output: string;
    model: string;
    runner: EvaluationCommandRunner;
    delivery: DeliveryContext;
  }>,
): boolean {
  // The comparison's `skill` label is the existing native packaged-skill arm.
  const deliveryArm = call.arm === 'skill' ? 'native' : call.arm;
  const usesNativeArm = call.arm === 'native' || call.arm === 'skill';
  const home = options.delivery.homesByArm.get(deliveryArm);
  if (home === undefined) throw new Error(`Missing isolated home for ${call.arm}`);
  const capturePath =
    call.arm === 'hook' ? path.join(options.output, `${call.id}.hook-capture.json`) : null;
  if (capturePath !== null && fs.existsSync(capturePath)) {
    throw new Error(`Refusing to overwrite hook capture: ${capturePath}`);
  }
  const hookEvidenceSetup = (() => {
    if (call.arm !== 'hook') return null;
    const wrapper = options.delivery.hookWrapper;
    const packageRoot = options.delivery.packageRootsByArm.get('hook');
    if (wrapper === null || packageRoot === undefined) {
      throw new Error('Hook capture wrapper or packaged contract is unavailable');
    }
    return { wrapper, expectedOutput: expectedHookOutput(packageRoot, call) };
  })();
  const hookPreferencesBefore = call.arm === 'hook' ? hookPreferenceSnapshot(home) : null;
  const injectionBefore = call.arm === 'hook' ? readInjectionCount(home.codexHome) : null;
  const started = performance.now();
  const foreignPluginCache = path.join(home.codexHome, 'plugins', 'cache', 'openai-curated-remote');
  if (fs.existsSync(foreignPluginCache)) {
    fs.rmSync(foreignPluginCache, { recursive: true, force: true });
  }
  const result = options.runner('codex', modelArguments(options.model, home, call.prompt), {
    cwd: home.home,
    encoding: 'utf8',
    env:
      capturePath === null
        ? home.environment
        : { ...home.environment, FEYNMAN_EVAL_CAPTURE: capturePath },
    timeout: MODEL_TIMEOUT_MS,
    maxBuffer: MAX_BUFFER_BYTES,
  });
  const elapsedMs = Math.round(performance.now() - started);
  fs.writeFileSync(path.join(options.output, `${call.id}.events.jsonl`), result.stdout);
  fs.writeFileSync(path.join(options.output, `${call.id}.stderr.txt`), result.stderr);
  const parsed = parseJsonLines(result.stdout);
  const summary = eventSummary(parsed.events);
  const injectionAfter = call.arm === 'hook' ? readInjectionCount(home.codexHome) : null;
  const hookPreferencesAfter = call.arm === 'hook' ? hookPreferenceSnapshot(home) : null;
  const hookPreferencesUnchanged =
    call.arm !== 'hook' ||
    (hookPreferencesBefore !== null &&
      hookPreferencesAfter !== null &&
      sameSnapshot(hookPreferencesBefore, hookPreferencesAfter));
  const hookCounterAdvanced =
    injectionBefore !== null && injectionAfter !== null && injectionAfter > injectionBefore;
  const hookCapture =
    call.arm !== 'hook'
      ? null
      : hookEvidenceSetup === null || capturePath === null
        ? { observed: false, emissionProven: false, parseError: 'Hook wrapper is unavailable' }
        : verifyHookCapture(
            capturePath,
            hookEvidenceSetup.wrapper,
            hookEvidenceSetup.expectedOutput,
          );
  const hookInvocationProven =
    call.arm !== 'hook' || hookCounterAdvanced || hookCapture?.['observed'] === true;
  const hookEmissionProven = call.arm !== 'hook' || hookCapture?.['emissionProven'] === true;
  const hookDeliveryProven = hookEmissionProven;
  const nativeSkillRead =
    !usesNativeArm ||
    (options.delivery.installedSkill !== null &&
      nativeSkillReadIsProven(
        summary.commandExecutions,
        options.delivery.installedSkill,
        home.home,
      ));
  const toolActivityItemTypes = summary.activityItemTypes.filter(
    (itemType) => itemType !== 'agent_message' && itemType !== 'reasoning',
  );
  const noUnexpectedTools = toolActivityItemTypes.length === 0;
  const externalToolReview = noUnexpectedTools ? 'not-required' : 'missing';
  const nativeAfter =
    usesNativeArm && options.delivery.installedSkill !== null
      ? nativeSnapshot(home, options.delivery.installedSkill)
      : null;
  const nativeStateUnchanged =
    !usesNativeArm ||
    (options.delivery.nativeInitial !== null &&
      nativeAfter !== null &&
      sameSnapshot(options.delivery.nativeInitial, nativeAfter));
  const success =
    !commandFailed(result) &&
    parsed.parseError === null &&
    summary.completed &&
    summary.answer.length > 0 &&
    nativeSkillRead &&
    hookDeliveryProven &&
    hookPreferencesUnchanged &&
    nativeStateUnchanged;
  writeJson(path.join(options.output, `${call.id}.json`), {
    id: call.id,
    taskId: call.taskId,
    suite: call.suite,
    arm: call.arm,
    nativeActivation: call.nativeActivation,
    setting: call.setting,
    maxColumns: call.maxColumns,
    promptHash: sha256(call.prompt),
    status: result.status,
    signal: result.signal,
    error: result.error?.message ?? null,
    elapsedMs,
    parseError: parsed.parseError,
    success,
    answer: summary.answer,
    answerLength: Array.from(summary.answer).length,
    usage: summary.usage,
    eventTypes: summary.eventTypes,
    itemTypes: summary.itemTypes,
    commands: summary.commands,
    commandExecutions: summary.commandExecutions,
    toolActivityItemTypes,
    toolActivityEventsFile: `${call.id}.events.jsonl`,
    externalToolReview,
    noUnexpectedTools,
    nativeSkillRead,
    nativeStateUnchanged,
    nativeStateAfter: nativeAfter,
    hookStarted: summary.hookStarted,
    hookCompleted: summary.hookCompleted,
    injectionBefore,
    injectionAfter,
    hookInvocationCounterAdvanced: hookCounterAdvanced,
    hookInvocationProven,
    hookEmissionProven,
    hookCapture,
    hookDeliveryProven,
    hookPreferencesBefore,
    hookPreferencesAfter,
    hookPreferencesUnchanged,
  });
  return success;
}

/* eslint-disable-next-line max-lines-per-function -- Schedules the selected calls and records
   progress in order; it stays with the orchestration. Test: tests/ascii-evaluation-runner.test.ts. */
export function executeSelectedCalls(
  calls: readonly GenerationCall[],
  index: number,
  manifest: ManifestState,
  options: Readonly<{
    root: string;
    output: string;
    model: string;
    runner: EvaluationCommandRunner;
    delivery: DeliveryContext;
    onProgress: (message: string) => void;
  }>,
): ExecutionResult {
  const call = calls[index];
  if (call === undefined) return { kind: 'success', manifest };
  if (call.setting !== null) {
    try {
      const home = options.delivery.homesByArm.get(call.arm === 'skill' ? 'native' : call.arm);
      const packageRoot = options.delivery.packageRootsByArm.get('hook');
      if (home === undefined) throw new Error(`Missing isolated home for ${call.arm}`);
      if (packageRoot === undefined) throw new Error('Missing hook packaged artifact');
      applySetting(packageRoot, options.output, call, home, options.runner);
    } catch (error) {
      return failedExecution(
        manifest,
        error instanceof Error ? error : new Error(errorMessage(error)),
        manifest.attemptsRecorded,
        options.output,
      );
    }
  }
  const attempt = (():
    | { readonly kind: 'result'; readonly success: boolean }
    | { readonly kind: 'error'; readonly error: Error } => {
    try {
      return { kind: 'result', success: executeModelCall(call, options) };
    } catch (error) {
      return {
        kind: 'error',
        error: error instanceof Error ? error : new Error(errorMessage(error)),
      };
    }
  })();
  if (attempt.kind === 'error') {
    return failedExecution(manifest, attempt.error, manifest.attemptsRecorded + 1, options.output);
  }
  const success = attempt.success;
  const attemptsRecorded = manifest.attemptsRecorded + 1;
  const nextManifest = withManifestProgress(manifest, {
    generationComplete: false,
    fullGenerationComplete: false,
    acceptanceComplete: false,
    eligibleForReview: false,
    attemptsRecorded,
    stoppedAfterFailure: !success,
    ...(success ? {} : { failure: `Model attempt ${call.id} failed` }),
  });
  try {
    writeJson(path.join(options.output, 'manifest.json'), nextManifest);
    options.onProgress(`${call.id}: ${success ? 'recorded' : 'failed'}`);
  } catch (error) {
    return failedExecution(
      nextManifest,
      error instanceof Error ? error : new Error(errorMessage(error)),
      attemptsRecorded,
      options.output,
    );
  }
  return success
    ? executeSelectedCalls(calls, index + 1, nextManifest, options)
    : failedExecution(
        nextManifest,
        new Error(`Model attempt ${call.id} failed; evidence retained`),
        attemptsRecorded,
        options.output,
      );
}

export function failedExecution(
  manifest: ManifestState,
  error: Error,
  attemptsRecorded: number,
  output: string,
): ExecutionResult {
  const failedManifest = withManifestProgress(manifest, {
    generationComplete: false,
    fullGenerationComplete: false,
    acceptanceComplete: false,
    eligibleForReview: false,
    attemptsRecorded,
    stoppedAfterFailure: true,
    failure: error.message,
  });
  try {
    writeJson(path.join(output, 'manifest.json'), failedManifest);
    return { kind: 'failure', manifest: failedManifest, error };
  } catch (recordingError) {
    return {
      kind: 'failure',
      manifest: failedManifest,
      error: combinedError(error, recordingError, 'Failure manifest write failed'),
    };
  }
}
/* eslint-enable max-lines */
