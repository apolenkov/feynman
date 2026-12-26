import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import type {
  EvaluationCommandResult,
  EvaluationCommandRunner,
} from '../../../evals/runner/evaluate.ts';
import {
  type AsciiEvaluationOptions,
  type HookTrustRunner,
  runAsciiEvaluation,
  type SkillDiscoveryRunner,
} from '../../../evals/runner/generation/evaluate-ascii.ts';
import { isRecord } from '../assertions.ts';
import { fixture, type TestFixture, write } from './ascii-fixture.ts';
import {
  HOOKS_FILE,
  originalCommandFromWrapper,
  selectedHookOutput,
  updateHookState,
  wrappedHookCommand,
  writeHookInstall,
} from './ascii-hook-install.ts';
import {
  type CommandExecutionSpec,
  type ModelEventOptions,
  modelEvents,
} from './ascii-model-events.ts';

interface FakeTransport {
  readonly runner: EvaluationCommandRunner;
  readonly discover: SkillDiscoveryRunner;
  readonly trust: HookTrustRunner;
  readonly execPrompts: readonly string[];
  readonly execCalls: () => number;
  readonly trustCalls: () => number;
  readonly callOrder: readonly string[];
  readonly extractedTarballs: readonly string[];
}

const ok = (stdout = ''): EvaluationCommandResult => ({
  status: 0,
  signal: null,
  stdout,
  stderr: '',
});

function copyPackagedFiles(root: string, extractionRoot: string): void {
  const packageRoot = path.join(extractionRoot, 'package');
  for (const relative of [
    'plugins/feynman/skills/feynman/SKILL.md',
    'plugins/feynman/skills/feynman/references/settings.md',
    'rules/feynman-contract.md',
  ]) {
    const source = path.join(root, relative);
    const destination = path.join(packageRoot, relative);
    write(destination, fs.readFileSync(source, 'utf8'));
  }
  write(path.join(packageRoot, 'bin', 'feynman.js'), '#!/usr/bin/env node\n');
}

const TEST_MODEL = 'gpt-5.6-luna';
const HOOK_CAPTURE_FAILURE_EXIT_CODE = 7;
const SKILL_CACHE_SEGMENTS = [
  'plugins',
  'cache',
  'feynman',
  'feynman',
  '2.0.0',
  'skills',
  'feynman',
] as const;

interface FakeTransportOptions {
  readonly dirty?: boolean;
  readonly pluginFailure?: boolean;
  readonly modelFailure?: boolean;
  readonly hookTrustFailure?: boolean;
  readonly failedSkillRead?: boolean;
  readonly settingFailureAfterCalls?: number;
  readonly completionWriteFailure?: boolean;
  readonly hookCaptureFailure?: boolean;
  readonly relativeSkillRead?: boolean;
  readonly originalAbsoluteSkillRead?: boolean;
  readonly wrongRelativeSkillRead?: boolean;
  readonly partialSkillRead?: boolean;
  readonly computationCommand?: boolean;
  readonly mutationCommand?: boolean;
  readonly unknownToolItem?: boolean;
}

interface TransportState {
  readonly fx: TestFixture;
  readonly options: FakeTransportOptions;
  readonly prompts: string[];
  readonly callOrder: string[];
  readonly extractedTarballs: string[];
  readonly execCalls: () => number;
  readonly recordExecCall: () => void;
  readonly trustCalls: () => number;
  readonly recordTrustCall: () => void;
}

function handleGitCommand(args: readonly string[], dirty?: boolean): EvaluationCommandResult {
  const dirtyStatus = dirty === true ? ' M rules/feynman-contract.md\n' : '';
  const dirtyDiff = dirty === true ? 'dirty diff\n' : '';
  if (args[0] === 'status') return ok(dirtyStatus);
  if (args[0] === 'diff') return ok(dirtyDiff);
  if (args[1] === 'HEAD^{tree}') return ok('tree123\n');
  return ok('head123\n');
}

function handleTarCommand(args: readonly string[], state: TransportState): EvaluationCommandResult {
  const tarball = args[1];
  assert.ok(typeof tarball === 'string');
  state.extractedTarballs.push(tarball);
  const destination = args[args.indexOf('-C') + 1];
  assert.ok(typeof destination === 'string');
  copyPackagedFiles(state.fx.root, destination);
  return ok();
}

function handleHookInstallCommand(
  args: readonly string[],
  codexHome: string | undefined,
): EvaluationCommandResult {
  assert.ok(typeof codexHome === 'string');
  const packagedCli = args[0];
  assert.ok(typeof packagedCli === 'string');
  const hookScript = path.join(
    path.dirname(path.dirname(packagedCli)),
    'hooks',
    'feynman-session-start.js',
  );
  writeHookInstall(codexHome, hookScript);
  return ok('installed\n');
}

function handleNodeCommand(
  args: readonly string[],
  env: Readonly<NodeJS.ProcessEnv> | undefined,
  state: TransportState,
): EvaluationCommandResult | undefined {
  const codexHome = env?.CODEX_HOME;
  if (args.at(-1) === 'install') return handleHookInstallCommand(args, codexHome);
  if (!args.includes('state')) return undefined;
  if (state.options.settingFailureAfterCalls === state.execCalls()) {
    return { status: 1, signal: null, stdout: '', stderr: 'synthetic setting failure\n' };
  }
  assert.ok(typeof codexHome === 'string');
  updateHookState(codexHome, args);
  return ok('state updated\n');
}

function recordHookRun(
  codexHome: string,
  env: Readonly<NodeJS.ProcessEnv> | undefined,
  state: TransportState,
): void {
  assert.equal(fs.existsSync(path.join(codexHome, '.hook-trusted')), true);
  const counter = path.join(codexHome, '.feynman', 'injections');
  const before = fs.existsSync(counter) ? Number(fs.readFileSync(counter, 'utf8')) : 0;
  write(counter, `${String(before + 1)}\n`);
  const capturePath = env?.FEYNMAN_EVAL_CAPTURE;
  assert.ok(typeof capturePath === 'string');
  const captureFailed = state.options.hookCaptureFailure === true;
  const stdout = captureFailed ? 'partial' : selectedHookOutput(state.fx.root, codexHome);
  write(
    capturePath,
    `${JSON.stringify({
      version: 1,
      originalCommand: originalCommandFromWrapper(codexHome),
      exitCode: captureFailed ? HOOK_CAPTURE_FAILURE_EXIT_CODE : 0,
      signal: null,
      stdout,
      stderr: '',
      stdoutHash: createHash('sha256').update(stdout).digest('hex'),
      relayError: null,
    })}\n`,
  );
}

function resolveSkillPath(
  installedSkill: string,
  commandCwd: string,
  options: FakeTransportOptions,
): string {
  if (options.wrongRelativeSkillRead === true) {
    return '.codex/plugins/cache/feynman/feynman/2.0.0/skills/other/SKILL.md';
  }
  if (options.originalAbsoluteSkillRead === true) {
    return path.resolve(
      commandCwd,
      path.relative(fs.realpathSync(commandCwd), fs.realpathSync(installedSkill)),
    );
  }
  if (options.relativeSkillRead === true) {
    return path.relative(fs.realpathSync(commandCwd), fs.realpathSync(installedSkill));
  }
  return fs.realpathSync(installedSkill);
}

function buildNativeModelEvent(
  codexHome: string,
  commandCwd: string,
  options: FakeTransportOptions,
): Partial<ModelEventOptions> {
  const installedSkill = path.join(codexHome, ...SKILL_CACHE_SEGMENTS, 'SKILL.md');
  const skillPath = resolveSkillPath(installedSkill, commandCwd, options);
  const fullText = options.failedSkillRead === true ? '' : fs.readFileSync(installedSkill, 'utf8');
  return {
    command: `sed -n 1,220p ${skillPath}`,
    commandOutput: options.partialSkillRead === true ? fullText.slice(0, -1) : fullText,
    commandExitCode: options.failedSkillRead === true ? 1 : 0,
    commandStatus: options.failedSkillRead === true ? 'failed' : 'completed',
  };
}

function buildExtraExecutions(options: FakeTransportOptions): readonly CommandExecutionSpec[] {
  const list: CommandExecutionSpec[] = [];
  if (options.computationCommand === true) {
    list.push({
      command: "python3 -c 'print(46)'",
      aggregatedOutput: '46\n',
      exitCode: 0,
      status: 'completed',
    });
  }
  if (options.mutationCommand === true) {
    list.push({
      command: 'npx @albinocrabs/feynman install',
      aggregatedOutput: 'installed\n',
      exitCode: 0,
      status: 'completed',
    });
  }
  return list;
}

interface ExecContext {
  readonly codexHome: string;
  readonly commandOptions: Parameters<EvaluationCommandRunner>[2];
  readonly prompt: string;
}

function buildExecModelOutput(context: ExecContext, state: TransportState): string {
  const { codexHome, commandOptions, prompt } = context;
  const isNative = prompt.includes('$feynman') || fs.existsSync(path.join(codexHome, 'plugins'));
  const isHook = fs.existsSync(path.join(codexHome, HOOKS_FILE));
  if (isHook) recordHookRun(codexHome, commandOptions.env, state);
  if (state.options.completionWriteFailure === true) {
    fs.mkdirSync(path.join(state.fx.output, 'completion.json'), { recursive: true });
  }
  const nativeEvent = isNative
    ? buildNativeModelEvent(codexHome, commandOptions.cwd ?? '', state.options)
    : {};
  const started =
    state.options.unknownToolItem === true ? [{ type: 'web_search', id: 'synthetic-search' }] : [];
  return modelEvents({
    ...nativeEvent,
    additionalCommandExecutions: buildExtraExecutions(state.options),
    additionalStartedItems: started,
    hook: isHook,
  });
}

function handleCodexExec(
  args: readonly string[],
  commandOptions: Parameters<EvaluationCommandRunner>[2],
  state: TransportState,
): EvaluationCommandResult {
  state.recordExecCall();
  const prompt = args.at(-1);
  assert.ok(typeof prompt === 'string');
  state.prompts.push(prompt);
  if (state.options.modelFailure === true) {
    return { status: 1, signal: null, stdout: modelEvents(), stderr: 'synthetic model failure\n' };
  }
  const codexHome = commandOptions.env?.CODEX_HOME;
  assert.ok(typeof codexHome === 'string');
  return ok(buildExecModelOutput({ codexHome, commandOptions, prompt }, state));
}

function handlePluginCommand(
  args: readonly string[],
  pluginFailure?: boolean,
): EvaluationCommandResult {
  if (pluginFailure === true && args[1] === 'add') {
    return { status: 1, signal: null, stdout: '', stderr: 'synthetic plugin failure\n' };
  }
  return ok('{}\n');
}

function handleCodexCommand(
  args: readonly string[],
  commandOptions: Parameters<EvaluationCommandRunner>[2],
  state: TransportState,
): EvaluationCommandResult | undefined {
  if (args[0] === '--version') return ok('codex-test 1\n');
  if (args[0] === 'plugin') return handlePluginCommand(args, state.options.pluginFailure);
  if (args[0] === 'exec') return handleCodexExec(args, commandOptions, state);
  return undefined;
}

interface FakeCommandCall {
  readonly command: string;
  readonly args: readonly string[];
  readonly commandOptions: Parameters<EvaluationCommandRunner>[2];
}

function dispatchFakeCommand(
  call: FakeCommandCall,
  state: TransportState,
): EvaluationCommandResult | undefined {
  const { command, args, commandOptions } = call;
  if (command === 'git') return handleGitCommand(args, state.options.dirty);
  if (command === 'npm') return ok('package command complete\n');
  if (command === 'tar') return handleTarCommand(args, state);
  if (command === 'codex') return handleCodexCommand(args, commandOptions, state);
  if (command === process.execPath) return handleNodeCommand(args, commandOptions.env, state);
  return undefined;
}

function createRunner(state: TransportState): EvaluationCommandRunner {
  return (command, args, commandOptions) => {
    const result = dispatchFakeCommand({ command, args, commandOptions }, state);
    if (result !== undefined) return result;
    throw new Error(`Unexpected fake command: ${command} ${args.join(' ')}`);
  };
}

function copySkillCacheFiles(root: string, cacheRoot: string): string {
  const sourceRoot = path.join(root, 'plugins', 'feynman', 'skills', 'feynman');
  const installed = path.join(cacheRoot, 'SKILL.md');
  write(installed, fs.readFileSync(path.join(sourceRoot, 'SKILL.md'), 'utf8'));
  write(
    path.join(cacheRoot, 'references', 'settings.md'),
    fs.readFileSync(path.join(sourceRoot, 'references', 'settings.md'), 'utf8'),
  );
  return installed;
}

function createDiscoverRunner(fx: TestFixture): SkillDiscoveryRunner {
  return (environment) => {
    const codexHome = environment.CODEX_HOME;
    assert.ok(typeof codexHome === 'string');
    const installed = copySkillCacheFiles(fx.root, path.join(codexHome, ...SKILL_CACHE_SEGMENTS));
    const skill = {
      name: 'feynman:feynman',
      enabled: true,
      pluginId: 'feynman@feynman',
      path: installed,
    };
    return Promise.resolve({
      status: 0,
      stdout: `${JSON.stringify({ id: 2, result: { data: [] } })}\n`,
      stderr: '',
      result: { data: [{ skills: [skill] }] },
    });
  };
}

function hookTrustPayload(command: string, trustStatus: 'trusted' | 'untrusted') {
  return {
    data: [
      {
        hooks: [
          {
            key: 'SessionStart:synthetic',
            currentHash: 'synthetic-hash',
            command,
            eventName: 'sessionStart',
            trustStatus,
          },
        ],
      },
    ],
  };
}

function createTrustRunner(state: TransportState): HookTrustRunner {
  return (environment) => {
    state.recordTrustCall();
    const codexHome = environment.CODEX_HOME;
    assert.ok(typeof codexHome === 'string');
    const command = wrappedHookCommand(codexHome);
    const initial = hookTrustPayload(command, 'untrusted');
    if (state.options.hookTrustFailure === true) {
      return Promise.resolve({
        status: 1,
        stdout: `${JSON.stringify({ id: 2, result: initial })}\n`,
        stderr: 'synthetic hook trust failure\n',
        initial,
        verified: null,
        error: 'synthetic hook trust failure',
      });
    }
    fs.appendFileSync(path.join(codexHome, 'config.toml'), '[hooks]\ntrusted = true\n');
    write(path.join(codexHome, '.hook-trusted'), 'true\n');
    const verified = hookTrustPayload(command, 'trusted');
    const stdout = [
      JSON.stringify({ id: 1, result: {} }),
      JSON.stringify({ id: 2, result: initial }),
      JSON.stringify({ id: 3, result: {} }),
      JSON.stringify({ id: 4, result: verified }),
    ].join('\n');
    return Promise.resolve({ status: 0, stdout, stderr: '', initial, verified });
  };
}

function createTransportState(fx: TestFixture, options: FakeTransportOptions): TransportState {
  const callOrder: string[] = [];
  let modelCalls = 0;
  let trustCalls = 0;
  return {
    fx,
    options,
    prompts: [],
    callOrder,
    extractedTarballs: [],
    execCalls: () => modelCalls,
    recordExecCall: () => {
      modelCalls += 1;
      callOrder.push('exec');
    },
    trustCalls: () => trustCalls,
    recordTrustCall: () => {
      trustCalls += 1;
      callOrder.push('trust');
    },
  };
}

export function fakeTransport(fx: TestFixture, options: FakeTransportOptions = {}): FakeTransport {
  const state = createTransportState(fx, options);
  return {
    runner: createRunner(state),
    discover: createDiscoverRunner(fx),
    trust: createTrustRunner(state),
    execPrompts: state.prompts,
    execCalls: state.execCalls,
    trustCalls: state.trustCalls,
    callOrder: state.callOrder,
    extractedTarballs: state.extractedTarballs,
  };
}

export async function run(
  fx: TestFixture,
  transport: FakeTransport,
  overrides: Readonly<Partial<AsciiEvaluationOptions>> = {},
): Promise<void> {
  await runAsciiEvaluation({
    model: TEST_MODEL,
    outputDirectory: fx.output,
    root: fx.root,
    authSource: fx.authSource,
    temporaryRoot: fx.temporaryRoot,
    development: true,
    taskIds: ['A01'],
    arms: ['baseline'],
    environment: { PATH: '/synthetic' },
    runCommand: transport.runner,
    discoverSkills: transport.discover,
    trustHooks: transport.trust,
    now: () => new Date('2026-09-05T12:00:00.000Z'),
    onProgress: () => undefined,
    ...overrides,
  });
}

export const STANDARD_NATIVE_ACTIVATION = {
  explicitMainTaskIds: Array.from(
    { length: 10 },
    (_, index) => `A${String(index + 1).padStart(2, '0')}`,
  ),
  automaticMainTaskIds: ['A11', 'A12', 'A13', 'A14'],
  suppression: 'explicit',
};

export const SAMPLE_PROBE_ARGS = [
  TEST_MODEL,
  'eval/probe',
  '--development',
  '--tasks',
  'A01',
  '--arms',
  'native,hook',
] as const;

export const EXPECTED_SAMPLE_PROBE = {
  model: TEST_MODEL,
  outputDirectory: 'eval/probe',
  development: true,
  taskIds: ['A01'],
  arms: ['native', 'hook'],
};

export function assertPendingAcceptance(manifest: Record<string, unknown>): void {
  assert.equal(manifest.generationComplete, true);
  assert.equal(manifest.acceptanceComplete, false);
  assert.deepEqual(manifest.acceptanceEvidence, {
    externalBlindReview: 'missing',
    externalToolReview: 'missing',
  });
}

export async function runNativeSkillScenario(
  transportOptions: Parameters<typeof fakeTransport>[1],
  inspect: (result: Record<string, unknown>, outputDir: string) => void,
): Promise<void> {
  const fx = fixture();
  const transport = fakeTransport(fx, transportOptions);
  try {
    await run(fx, transport, { taskIds: ['A03'], arms: ['native'] });
    const parsed: unknown = JSON.parse(
      fs.readFileSync(path.join(fx.output, 'A03-native.json'), 'utf8'),
    );
    assert.ok(isRecord(parsed));
    inspect(parsed, fx.output);
  } finally {
    fx.dispose();
  }
}
