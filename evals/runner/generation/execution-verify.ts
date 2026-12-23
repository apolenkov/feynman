import fs from 'node:fs';
import path from 'node:path';

import {
  applyOutputStyle,
  assertTagPairs,
  readRulesForIntensity,
} from '../../../lib/state/index.ts';
import { errorMessage } from '../../../scripts/lib/cleanup-error.ts';
import { isRecord } from '../../../scripts/lib/is-record.ts';
import { type GenerationCall } from '../comparison/call-plan.ts';
import type {
  DeliveryContext,
  HookWrapper,
  InstalledSkill,
  IsolatedHome,
} from '../delivery/delivery.ts';
import { hookPreferenceSnapshot, nativeSnapshot, sameSnapshot } from '../delivery/snapshots.ts';
import type { EvaluationCommandResult } from '../evaluate.ts';
import { commandFailed, type EventSummary, readInjectionCount, sha256 } from './evidence.ts';

export interface HookCallBeforeState {
  readonly capturePath: string | null;
  readonly setup: Readonly<{ wrapper: HookWrapper; expectedOutput: string }> | null;
  readonly preferencesBefore: Readonly<Record<string, unknown>> | null;
  readonly injectionBefore: number | null;
}

function isCommandBoundary(value: string | undefined): boolean {
  return value === undefined || /[\s'"=]/u.test(value);
}

function commandReferencesCandidate(command: string, candidate: string): boolean {
  const index = command.indexOf(candidate);
  if (index < 0) return false;
  return (
    isCommandBoundary(command[index - 1]) && isCommandBoundary(command[index + candidate.length])
  );
}

function nativeSkillReadIsProven(
  executions: EventSummary['commandExecutions'],
  installed: InstalledSkill,
  cwd: string,
): boolean {
  const expectedOutput = fs.readFileSync(installed.path, 'utf8');
  const installedRealPath = fs.realpathSync(installed.path);
  const relativePath = path.relative(fs.realpathSync(cwd), installedRealPath);
  if (path.isAbsolute(relativePath) || relativePath.startsWith(`..${path.sep}`)) return false;
  const allowedPaths = [
    installed.path,
    installedRealPath,
    path.resolve(cwd, relativePath),
    relativePath,
    `.${path.sep}${relativePath}`,
  ];
  return executions.some(
    (execution) =>
      allowedPaths.some((candidate) => commandReferencesCandidate(execution.command, candidate)) &&
      execution.status === 'completed' &&
      execution.exitCode === 0 &&
      execution.aggregatedOutput === expectedOutput,
  );
}

function expectedHookOutput(packageRoot: string, call: GenerationCall): string {
  const rules = fs.readFileSync(path.join(packageRoot, 'rules', 'feynman-contract.md'), 'utf8');
  if (!assertTagPairs(rules))
    throw new Error('Packaged hook contract has unbalanced intensity tags');
  const intensity = call.setting?.intensity ?? 'full';
  const outputStyle = call.setting?.outputStyle ?? 'full';
  const selectedRules = readRulesForIntensity(rules, intensity);
  if (selectedRules === '') throw new Error(`Packaged hook contract has no ${intensity} rules`);
  return applyOutputStyle(selectedRules, outputStyle);
}

export function prepareHookBeforeState(
  call: GenerationCall,
  output: string,
  context: Readonly<{ delivery: DeliveryContext; home: IsolatedHome }>,
): HookCallBeforeState {
  if (call.arm !== 'hook') {
    return { capturePath: null, setup: null, preferencesBefore: null, injectionBefore: null };
  }
  const capturePath = path.join(output, `${call.id}.hook-capture.json`);
  if (fs.existsSync(capturePath)) {
    throw new Error(`Refusing to overwrite hook capture: ${capturePath}`);
  }
  const wrapper = context.delivery.hookWrapper;
  const packageRoot = context.delivery.packageRootsByArm.get('hook');
  if (wrapper === null || packageRoot === undefined) {
    throw new Error('Hook capture wrapper or packaged contract is unavailable');
  }
  return {
    capturePath,
    setup: { wrapper, expectedOutput: expectedHookOutput(packageRoot, call) },
    preferencesBefore: hookPreferenceSnapshot(context.home),
    injectionBefore: readInjectionCount(context.home.codexHome),
  };
}

function readCaptureJson(
  capturePath: string,
):
  | { readonly kind: 'value'; readonly value: unknown }
  | { readonly kind: 'error'; readonly message: string } {
  try {
    return { kind: 'value', value: JSON.parse(fs.readFileSync(capturePath, 'utf8')) as unknown };
  } catch (error) {
    return { kind: 'error', message: errorMessage(error) };
  }
}

function isProvenHookEmission(
  parsed: Readonly<Record<string, unknown>>,
  wrapper: HookWrapper,
  expected: Readonly<{ output: string; hash: string; observedHash: string | null }>,
): boolean {
  return (
    parsed.version === 1 &&
    parsed.originalCommand === wrapper.originalCommand &&
    parsed.exitCode === 0 &&
    parsed.signal === null &&
    parsed.relayError === null &&
    parsed.stdout === expected.output &&
    parsed.stdoutHash === expected.hash &&
    expected.observedHash === expected.hash
  );
}

function inspectCaptureObject(
  parsed: Readonly<Record<string, unknown>>,
  wrapper: HookWrapper,
  expectedOutput: string,
): Readonly<Record<string, unknown>> {
  const stdout = parsed.stdout;
  const expectedOutputHash = sha256(expectedOutput);
  const observedOutputHash = typeof stdout === 'string' ? sha256(stdout) : null;
  const emissionProven = isProvenHookEmission(parsed, wrapper, {
    output: expectedOutput,
    hash: expectedOutputHash,
    observedHash: observedOutputHash,
  });
  return {
    observed: true,
    emissionProven,
    parseError: null,
    version: parsed.version,
    originalCommandMatches: parsed.originalCommand === wrapper.originalCommand,
    exitCode: parsed.exitCode,
    signal: parsed.signal,
    relayError: parsed.relayError,
    stdoutLength: typeof stdout === 'string' ? Buffer.byteLength(stdout) : null,
    stdoutHash: parsed.stdoutHash,
    observedOutputHash,
    expectedOutputLength: Buffer.byteLength(expectedOutput),
    expectedOutputHash,
  };
}

function verifyHookCapture(
  capturePath: string,
  wrapper: HookWrapper,
  expectedOutput: string,
): Readonly<Record<string, unknown>> {
  const read = readCaptureJson(capturePath);
  const expectedOutputHash = sha256(expectedOutput);
  if (read.kind === 'error') {
    return { observed: false, emissionProven: false, parseError: read.message, expectedOutputHash };
  }
  if (!isRecord(read.value)) {
    return {
      observed: true,
      emissionProven: false,
      parseError: 'Hook capture must be an object',
      expectedOutputHash,
    };
  }
  return inspectCaptureObject(read.value, wrapper, expectedOutput);
}

function resolveHookCapture(
  arm: GenerationCall['arm'],
  before: HookCallBeforeState,
): Readonly<Record<string, unknown>> | null {
  if (arm !== 'hook') return null;
  if (before.setup === null || before.capturePath === null) {
    return { observed: false, emissionProven: false, parseError: 'Hook wrapper is unavailable' };
  }
  return verifyHookCapture(before.capturePath, before.setup.wrapper, before.setup.expectedOutput);
}

interface HookEvidenceSummary {
  readonly injectionAfter: number | null;
  readonly hookPreferencesAfter: Readonly<Record<string, unknown>> | null;
  readonly hookPreferencesUnchanged: boolean;
  readonly hookCounterAdvanced: boolean;
  readonly hookCapture: Readonly<Record<string, unknown>> | null;
  readonly hookInvocationProven: boolean;
  readonly hookEmissionProven: boolean;
  readonly hookDeliveryProven: boolean;
}

function evaluateHookEvidence(
  call: GenerationCall,
  home: IsolatedHome,
  before: HookCallBeforeState,
): HookEvidenceSummary {
  const isHook = call.arm === 'hook';
  const injectionAfter = isHook ? readInjectionCount(home.codexHome) : null;
  const hookPreferencesAfter = isHook ? hookPreferenceSnapshot(home) : null;
  const hookPreferencesUnchanged =
    !isHook ||
    (before.preferencesBefore !== null &&
      hookPreferencesAfter !== null &&
      sameSnapshot(before.preferencesBefore, hookPreferencesAfter));
  const hookCounterAdvanced =
    before.injectionBefore !== null &&
    injectionAfter !== null &&
    injectionAfter > before.injectionBefore;
  const hookCapture = resolveHookCapture(call.arm, before);
  const hookEmissionProven = !isHook || hookCapture?.emissionProven === true;
  return {
    injectionAfter,
    hookPreferencesAfter,
    hookPreferencesUnchanged,
    hookCounterAdvanced,
    hookCapture,
    hookInvocationProven: !isHook || hookCounterAdvanced || hookCapture?.observed === true,
    hookEmissionProven,
    hookDeliveryProven: hookEmissionProven,
  };
}

function evaluateNativeEvidence(
  call: GenerationCall,
  summary: EventSummary,
  context: Readonly<{ delivery: DeliveryContext; home: IsolatedHome }>,
): Readonly<{
  nativeSkillRead: boolean;
  nativeStateUnchanged: boolean;
  nativeStateAfter: Readonly<Record<string, unknown>> | null;
}> {
  const usesNativeArm = call.arm === 'native' || call.arm === 'skill';
  const installed = context.delivery.installedSkill;
  const nativeSkillRead =
    !usesNativeArm ||
    (installed !== null &&
      nativeSkillReadIsProven(summary.commandExecutions, installed, context.home.home));
  const nativeStateAfter =
    usesNativeArm && installed !== null ? nativeSnapshot(context.home, installed) : null;
  const nativeStateUnchanged =
    !usesNativeArm ||
    (context.delivery.nativeInitial !== null &&
      nativeStateAfter !== null &&
      sameSnapshot(context.delivery.nativeInitial, nativeStateAfter));
  return { nativeSkillRead, nativeStateUnchanged, nativeStateAfter };
}

function hookEvidenceFields(
  summary: EventSummary,
  before: HookCallBeforeState,
  hook: HookEvidenceSummary,
): Readonly<Record<string, unknown>> {
  return {
    hookStarted: summary.hookStarted,
    hookCompleted: summary.hookCompleted,
    injectionBefore: before.injectionBefore,
    injectionAfter: hook.injectionAfter,
    hookInvocationCounterAdvanced: hook.hookCounterAdvanced,
    hookInvocationProven: hook.hookInvocationProven,
    hookEmissionProven: hook.hookEmissionProven,
    hookCapture: hook.hookCapture,
    hookDeliveryProven: hook.hookDeliveryProven,
    hookPreferencesBefore: before.preferencesBefore,
    hookPreferencesAfter: hook.hookPreferencesAfter,
    hookPreferencesUnchanged: hook.hookPreferencesUnchanged,
  };
}

export interface CallExecutionSnapshot {
  readonly result: EvaluationCommandResult;
  readonly elapsedMs: number;
  readonly parseError: string | null;
  readonly summary: EventSummary;
}

export function evaluateCallDelivery(
  call: GenerationCall,
  execution: CallExecutionSnapshot,
  context: Readonly<{
    delivery: DeliveryContext;
    home: IsolatedHome;
    hookBefore: HookCallBeforeState;
  }>,
): Readonly<{
  success: boolean;
  native: ReturnType<typeof evaluateNativeEvidence>;
  hook: Readonly<Record<string, unknown>>;
}> {
  const hook = evaluateHookEvidence(call, context.home, context.hookBefore);
  const native = evaluateNativeEvidence(call, execution.summary, context);
  const success =
    !commandFailed(execution.result) &&
    execution.parseError === null &&
    execution.summary.completed &&
    execution.summary.answer.length > 0 &&
    native.nativeSkillRead &&
    hook.hookDeliveryProven &&
    hook.hookPreferencesUnchanged &&
    native.nativeStateUnchanged;
  return { success, native, hook: hookEvidenceFields(execution.summary, context.hookBefore, hook) };
}
