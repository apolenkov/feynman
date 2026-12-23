// Generation call execution and evidence checks for evals/runner/generation/evaluate-ascii.ts.
import fs from 'node:fs';
import path from 'node:path';

import { errorMessage } from '../../../scripts/lib/cleanup-error.ts';
import type { GenerationCall } from '../comparison/call-plan.ts';
import { applySetting, type DeliveryContext, type IsolatedHome } from '../delivery/delivery.ts';
import type { EvaluationCommandRunner } from '../evaluate.ts';
import {
  combinedError,
  eventSummary,
  type ManifestState,
  MAX_BUFFER_BYTES,
  parseJsonLines,
  REASONING,
  sha256,
  withManifestProgress,
  writeJson,
} from './evidence.ts';
import {
  type CallExecutionSnapshot,
  evaluateCallDelivery,
  type HookCallBeforeState,
  prepareHookBeforeState,
} from './execution-verify.ts';

const MODEL_TIMEOUT_MS = 240_000;

export interface CallExecutionOptions {
  readonly root: string;
  readonly output: string;
  readonly model: string;
  readonly runner: EvaluationCommandRunner;
  readonly delivery: DeliveryContext;
  readonly onProgress: (message: string) => void;
}

export type ExecutionResult =
  | { readonly kind: 'success'; readonly manifest: ManifestState }
  | { readonly kind: 'failure'; readonly manifest: ManifestState; readonly error: Error };

function modelArguments(model: string, home: IsolatedHome, prompt: string): readonly string[] {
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

export function assertOutputAvailable(output: string): void {
  if (fs.existsSync(output) && fs.readdirSync(output).length > 0) {
    throw new Error(`Refusing to overwrite non-empty evidence directory: ${output}`);
  }
}

function invokeModelCommand(
  call: GenerationCall,
  home: IsolatedHome,
  context: Readonly<{ model: string; runner: EvaluationCommandRunner; capturePath: string | null }>,
) {
  const started = performance.now();
  const foreignCache = path.join(home.codexHome, 'plugins', 'cache', 'openai-curated-remote');
  if (fs.existsSync(foreignCache)) fs.rmSync(foreignCache, { recursive: true, force: true });
  const env =
    context.capturePath === null
      ? home.environment
      : { ...home.environment, FEYNMAN_EVAL_CAPTURE: context.capturePath };
  const result = context.runner('codex', modelArguments(context.model, home, call.prompt), {
    cwd: home.home,
    encoding: 'utf8',
    env,
    timeout: MODEL_TIMEOUT_MS,
    maxBuffer: MAX_BUFFER_BYTES,
  });
  return { result, elapsedMs: Math.round(performance.now() - started) };
}

function callIdentityFields(call: GenerationCall): Readonly<Record<string, unknown>> {
  const { id, taskId, suite, arm, nativeActivation, setting, maxColumns } = call;
  return {
    id,
    taskId,
    suite,
    arm,
    nativeActivation,
    setting,
    maxColumns,
    promptHash: sha256(call.prompt),
  };
}

function callOutputFields(
  call: GenerationCall,
  execution: CallExecutionSnapshot,
  success: boolean,
): Readonly<Record<string, unknown>> {
  const { result, elapsedMs, parseError, summary } = execution;
  const toolActivityItemTypes = summary.activityItemTypes.filter(
    (itemType) => itemType !== 'agent_message' && itemType !== 'reasoning',
  );
  return {
    ...callIdentityFields(call),
    status: result.status,
    signal: result.signal,
    error: result.error?.message ?? null,
    elapsedMs,
    parseError,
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
    externalToolReview: toolActivityItemTypes.length === 0 ? 'not-required' : 'missing',
    noUnexpectedTools: toolActivityItemTypes.length === 0,
  };
}

function recordModelCallOutput(
  call: GenerationCall,
  output: string,
  context: Readonly<{
    result: CallExecutionSnapshot['result'];
    elapsedMs: number;
    delivery: DeliveryContext;
    home: IsolatedHome;
    hookBefore: HookCallBeforeState;
  }>,
): boolean {
  fs.writeFileSync(path.join(output, `${call.id}.events.jsonl`), context.result.stdout);
  fs.writeFileSync(path.join(output, `${call.id}.stderr.txt`), context.result.stderr);
  const parsed = parseJsonLines(context.result.stdout);
  const execution: CallExecutionSnapshot = {
    result: context.result,
    elapsedMs: context.elapsedMs,
    parseError: parsed.parseError,
    summary: eventSummary(parsed.events),
  };
  const evaluated = evaluateCallDelivery(call, execution, context);
  writeJson(path.join(output, `${call.id}.json`), {
    ...callOutputFields(call, execution, evaluated.success),
    ...evaluated.native,
    ...evaluated.hook,
  });
  return evaluated.success;
}

function executeModelCall(
  call: GenerationCall,
  options: Readonly<Omit<CallExecutionOptions, 'onProgress'>>,
): boolean {
  // The comparison's `skill` label is the existing native packaged-skill arm.
  const home = options.delivery.homesByArm.get(call.arm === 'skill' ? 'native' : call.arm);
  if (home === undefined) throw new Error(`Missing isolated home for ${call.arm}`);
  const hookBefore = prepareHookBeforeState(call, options.output, {
    delivery: options.delivery,
    home,
  });
  const { result, elapsedMs } = invokeModelCommand(call, home, {
    model: options.model,
    runner: options.runner,
    capturePath: hookBefore.capturePath,
  });
  return recordModelCallOutput(call, options.output, {
    result,
    elapsedMs,
    delivery: options.delivery,
    home,
    hookBefore,
  });
}

function applyCallSetting(call: GenerationCall, options: CallExecutionOptions): void {
  if (call.setting === null) return;
  const home = options.delivery.homesByArm.get(call.arm === 'skill' ? 'native' : call.arm);
  const packageRoot = options.delivery.packageRootsByArm.get('hook');
  if (home === undefined) throw new Error(`Missing isolated home for ${call.arm}`);
  if (packageRoot === undefined) throw new Error('Missing hook packaged artifact');
  applySetting(packageRoot, options.output, { call, home, runner: options.runner });
}

function toError(error: unknown): Error {
  return error instanceof Error ? error : new Error(errorMessage(error));
}

function nextCallManifest(
  manifest: ManifestState,
  callId: string,
  success: boolean,
): ManifestState {
  return withManifestProgress(manifest, {
    generationComplete: false,
    fullGenerationComplete: false,
    acceptanceComplete: false,
    eligibleForReview: false,
    attemptsRecorded: manifest.attemptsRecorded + 1,
    stoppedAfterFailure: !success,
    ...(success ? {} : { failure: `Model attempt ${callId} failed` }),
  });
}

function recordCallManifest(
  call: GenerationCall,
  manifest: ManifestState,
  context: Readonly<{ success: boolean; options: CallExecutionOptions }>,
): ExecutionResult {
  const nextManifest = nextCallManifest(manifest, call.id, context.success);
  const { attemptsRecorded } = nextManifest;
  try {
    writeJson(path.join(context.options.output, 'manifest.json'), nextManifest);
    context.options.onProgress(`${call.id}: ${context.success ? 'recorded' : 'failed'}`);
  } catch (error) {
    return failedExecution(nextManifest, toError(error), {
      attemptsRecorded,
      output: context.options.output,
    });
  }
  return context.success
    ? { kind: 'success', manifest: nextManifest }
    : failedExecution(
        nextManifest,
        new Error(`Model attempt ${call.id} failed; evidence retained`),
        {
          attemptsRecorded,
          output: context.options.output,
        },
      );
}

function runSingleCallStep(
  call: GenerationCall,
  manifest: ManifestState,
  options: CallExecutionOptions,
): ExecutionResult {
  try {
    applyCallSetting(call, options);
  } catch (error) {
    return failedExecution(manifest, toError(error), {
      attemptsRecorded: manifest.attemptsRecorded,
      output: options.output,
    });
  }
  try {
    const success = executeModelCall(call, options);
    return recordCallManifest(call, manifest, { success, options });
  } catch (error) {
    return failedExecution(manifest, toError(error), {
      attemptsRecorded: manifest.attemptsRecorded + 1,
      output: options.output,
    });
  }
}

export function executeSelectedCalls(
  calls: readonly GenerationCall[],
  initialManifest: ManifestState,
  options: CallExecutionOptions,
): ExecutionResult {
  let manifest = initialManifest;
  for (const call of calls) {
    const result = runSingleCallStep(call, manifest, options);
    if (result.kind === 'failure') return result;
    manifest = result.manifest;
  }
  return { kind: 'success', manifest };
}

export function failedExecution(
  manifest: ManifestState,
  error: Error,
  context: Readonly<{ attemptsRecorded: number; output: string }>,
): ExecutionResult {
  const failedManifest = withManifestProgress(manifest, {
    generationComplete: false,
    fullGenerationComplete: false,
    acceptanceComplete: false,
    eligibleForReview: false,
    attemptsRecorded: context.attemptsRecorded,
    stoppedAfterFailure: true,
    failure: error.message,
  });
  try {
    writeJson(path.join(context.output, 'manifest.json'), failedManifest);
    return { kind: 'failure', manifest: failedManifest, error };
  } catch (recordingError) {
    return {
      kind: 'failure',
      manifest: failedManifest,
      error: combinedError(error, recordingError, 'Failure manifest write failed'),
    };
  }
}
