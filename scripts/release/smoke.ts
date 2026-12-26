#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

import {
  extractHookScriptPath,
  parseLiteralShellCommand,
} from '../../bin/adapters/codex-config.ts';
import { attemptCli, errorFromUnknown, errorMessage, finishCleanup } from '../lib/cleanup-error.ts';
import {
  commandDidFail,
  formatCommandFailure,
  isolatedNpmEnv,
  spawnScriptCommand,
} from '../lib/command-helpers.ts';
import { isRecord } from '../lib/is-record.ts';
import {
  type CommandOptions,
  type CommandResult,
  type ReleaseCommandRunner,
  verifyNativePlugin,
  verifyTarballManifest,
} from './package-inspection.ts';

export type { ReleaseCommandRunner } from './package-inspection.ts';

const ROOT = path.resolve(import.meta.dirname, '../..');

export interface ReleaseSmokeOptions {
  readonly root?: string;
  readonly temporaryRoot?: string;
  readonly runCommand?: ReleaseCommandRunner;
}

function packageMetadata(root: string): Readonly<{ version: string; files: readonly string[] }> {
  const value: unknown = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  if (!isRecord(value) || typeof value.version !== 'string')
    throw new Error('package.json version must be a string');
  const files = value.files;
  if (
    files !== undefined &&
    (!Array.isArray(files) || !files.every((item) => typeof item === 'string'))
  )
    throw new Error('package.json files must be an array of strings');
  return { version: value.version, files: files ?? [] };
}

export function runReleaseCommand(
  command: string,
  args: readonly string[],
  options: Readonly<CommandOptions>,
): CommandResult {
  return spawnScriptCommand(command, args, options);
}

interface SmokeContext {
  readonly runner: ReleaseCommandRunner;
  readonly root: string;
  readonly npmCache: string;
}

interface RunSpec {
  readonly cmd: string;
  readonly args: readonly string[];
  readonly cwd?: string;
  readonly env?: NodeJS.ProcessEnv;
}

function run(context: SmokeContext, spec: RunSpec): string {
  // `npm run` exports this policy into child processes. It is valid for a
  // workspace, but npm 12 rejects it for the isolated --prefix install below.
  // A release smoke test must model a clean consumer environment instead.
  const inheritedEnv = Object.fromEntries(
    Object.entries(process.env).filter(
      ([name]) => name !== 'npm_config_allow_scripts' && name !== 'NPM_CONFIG_ALLOW_SCRIPTS',
    ),
  );
  const result = context.runner(spec.cmd, spec.args, {
    cwd: spec.cwd ?? context.root,
    env: {
      ...inheritedEnv,
      NO_COLOR: '1',
      npm_config_cache: context.npmCache,
      ...spec.env,
    },
  });
  if (commandDidFail(result)) {
    throw new Error(
      formatCommandFailure(`command failed: ${spec.cmd} ${spec.args.join(' ')}`, result),
    );
  }
  return result.stdout;
}

function binPath(projectDir: string, name: string): string {
  const suffix = process.platform === 'win32' ? '.cmd' : '';
  return path.join(projectDir, 'node_modules', '.bin', `${name}${suffix}`);
}

function readJson(filePath: string): Record<string, unknown> {
  const value: unknown = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  if (!isRecord(value)) {
    throw new Error(`Expected JSON object: ${filePath}`);
  }
  return value;
}

function runtimeConfigPath(homeDir: string): string {
  return path.join(homeDir, '.codex', 'hooks.json');
}

function matchingHookCommand(hook: unknown, scriptName: string): string | undefined {
  const command = isRecord(hook) ? hook.command : undefined;
  return typeof command === 'string' && command.includes(scriptName) ? command : undefined;
}

function matchingGroupCommand(group: unknown, scriptName: string): string | undefined {
  if (!isRecord(group) || !Array.isArray(group.hooks)) return undefined;
  for (const hook of group.hooks) {
    const command = matchingHookCommand(hook, scriptName);
    if (command !== undefined) return command;
  }
  return undefined;
}

function findHookCommand(
  config: Record<string, unknown>,
  eventName: string,
  scriptName: string,
): string {
  const hooks = config.hooks;
  if (!isRecord(hooks)) throw new Error('hooks config must contain an object');
  const groups = hooks[eventName];
  if (!Array.isArray(groups)) throw new Error(`${eventName} hooks must be an array`);
  for (const group of groups) {
    const found = matchingGroupCommand(group, scriptName);
    if (found !== undefined) return found;
  }
  throw new Error(`${scriptName} command missing in ${eventName}`);
}

interface HookStdin {
  readonly hook_event_name?: string;
  readonly session_id: string;
  readonly prompt?: string;
}

interface HookInvocation {
  readonly root: string;
  readonly script: string;
  readonly homeDir: string;
  readonly stdin: HookStdin;
}

function runHookCommand(runner: ReleaseCommandRunner, invocation: HookInvocation): string {
  const result = runner(process.execPath, [invocation.script], {
    cwd: invocation.root,
    shell: false,
    input: JSON.stringify(invocation.stdin),
    env: {
      ...process.env,
      HOME: invocation.homeDir,
      FEYNMAN_HOME: path.join(invocation.homeDir, '.codex'),
      NO_COLOR: '1',
    },
    timeout: 10000,
  });
  if (commandDidFail(result)) {
    throw new Error(formatCommandFailure(`hook command failed: ${invocation.script}`, result));
  }
  return result.stdout;
}

function smokeHookConfig(command: string) {
  return {
    hooks: {
      SessionStart: [{ matcher: 'resume', hooks: [{ type: 'command', command, timeout: 17 }] }],
    },
  };
}

function verifyHookArguments(sessionCommand: string, registered: string, homeDir: string): void {
  const expectedHome = path.join(homeDir, '.codex');
  if (!sessionCommand.startsWith(`FEYNMAN_HOME='${expectedHome.replaceAll("'", "'\\''")}' `)) {
    throw new Error('Codex SessionStart command missing expected FEYNMAN_HOME');
  }
  const parsed = parseLiteralShellCommand(sessionCommand);
  if (
    parsed?.executable !== 'node' ||
    !path.isAbsolute(registered) ||
    !isDeepStrictEqual(parsed.args, [registered]) ||
    !isDeepStrictEqual(parsed.env, { FEYNMAN_HOME: expectedHome })
  ) {
    throw new Error('Expected a literal Node hook');
  }
}

function verifyInstalledHooks(context: SmokeContext, homeDir: string, installOutput: string): void {
  const cfg = readJson(runtimeConfigPath(homeDir));
  const sessionCommand = findHookCommand(cfg, 'SessionStart', 'feynman-session-start.js');
  const registered = extractHookScriptPath(sessionCommand, 'feynman-session-start.js');
  const hookRow = installOutput.split('\n').find((line) => line.startsWith('│ hook:'));
  if (registered === null || hookRow?.replace(/ +│$/, '') !== `│ hook:     ${registered}`) {
    throw new Error('Codex displayed hook path differs from the registered JavaScript path');
  }
  if (!isDeepStrictEqual(cfg, smokeHookConfig(sessionCommand))) {
    throw new Error('Codex stale-hook repair changed settings outside the hook command');
  }
  verifyHookArguments(sessionCommand, registered, homeDir);
  const sessionOut = runHookCommand(context.runner, {
    root: context.root,
    script: registered,
    homeDir,
    stdin: { hook_event_name: 'SessionStart', session_id: 'codex-release-smoke' },
  });
  if (!/<triggers>|<contract>|→|├──/.test(sessionOut)) {
    throw new Error('Codex SessionStart did not emit rule-file diagram tokens');
  }
}

function resolvePrebuiltTarball(root: string): string {
  // Expect a pre-built tarball in dist/ (produced by `npm run build`).
  // Running npm pack here would pack raw .ts sources, which fail in node_modules.
  const tarballTxt = path.join(root, 'dist', 'TARBALL.txt');
  if (!fs.existsSync(tarballTxt)) {
    throw new Error(`TARBALL.txt not found in dist/ — run 'npm run build' first.`);
  }
  const tarball = path.join(root, fs.readFileSync(tarballTxt, 'utf8').trim());
  if (!fs.existsSync(tarball)) {
    throw new Error(`pre-built tarball not found: ${tarball}\nRun 'npm run build' first.`);
  }
  return tarball;
}

function smokeInstalledCli(
  context: SmokeContext,
  dirs: Readonly<{ projectDir: string; homeDir: string }>,
  expectedVersion: string,
): void {
  const feynman = binPath(dirs.projectDir, 'feynman');
  const lint = binPath(dirs.projectDir, 'feynman-lint');
  const homeEnv = { HOME: dirs.homeDir };
  const version = run(context, { cmd: feynman, args: ['version'], env: homeEnv }).trim();
  if (version !== expectedVersion) {
    throw new Error(`version mismatch: expected ${expectedVersion}, got ${version}`);
  }
  const settings = runtimeConfigPath(dirs.homeDir);
  fs.mkdirSync(path.dirname(settings));
  fs.writeFileSync(
    settings,
    JSON.stringify(smokeHookConfig('node /stale/feynman-session-start.ts')),
  );
  const installed = run(context, { cmd: feynman, args: ['install'], env: homeEnv });
  const codexDoctor = run(context, { cmd: feynman, args: ['doctor'], env: homeEnv });
  if (!codexDoctor.includes('Status: OK'))
    throw new Error('Codex doctor smoke failed for packed install');
  verifyInstalledHooks(context, dirs.homeDir, installed);
  const fixture = path.join(context.root, 'tests', 'fixtures', 'valid-flow.md');
  const parsed: unknown = JSON.parse(run(context, { cmd: lint, args: ['--json', fixture] }));
  if (!isRecord(parsed) || !Array.isArray(parsed.issues) || parsed.issues.length !== 0) {
    throw new Error('feynman-lint smoke expected zero issues');
  }
}

function runSmokeInTempDir(
  context: SmokeContext,
  tarball: string,
  meta: Readonly<{ tmp: string; version: string }>,
): void {
  const projectDir = path.join(meta.tmp, 'project');
  const homeDir = path.join(meta.tmp, 'home');
  fs.mkdirSync(projectDir, { recursive: true });
  fs.mkdirSync(homeDir, { recursive: true });
  run(context, {
    cmd: 'npm',
    args: ['install', '--prefix', projectDir, tarball],
    env: isolatedNpmEnv(meta.tmp),
  });
  smokeInstalledCli(context, { projectDir, homeDir }, meta.version);
  console.log(`release smoke OK (${path.basename(tarball)})`);
}

export function releaseSmoke(options: Readonly<ReleaseSmokeOptions> = {}): void {
  const root = options.root ?? ROOT;
  const runner = options.runCommand ?? runReleaseCommand;
  const npmCache = process.env.FEYNMAN_NPM_CACHE ?? path.join(os.tmpdir(), 'npm-cache-feynman');
  const pkg = packageMetadata(root);
  const tarball = resolvePrebuiltTarball(root);
  const target = { runner, root, tarball };
  verifyTarballManifest(target, pkg.files);
  verifyNativePlugin(target, pkg.version);
  console.log(`tarball manifest OK (${String(pkg.files.length)} files[] entries present)`);
  const tmp = fs.mkdtempSync(
    path.join(options.temporaryRoot ?? os.tmpdir(), 'feynman-release-smoke-'),
  );
  let primaryError: Error | undefined;
  try {
    runSmokeInTempDir({ runner, root, npmCache }, tarball, { tmp, version: pkg.version });
  } catch (error) {
    primaryError = errorFromUnknown(error);
  }
  finishCleanup(
    primaryError,
    () => {
      fs.rmSync(tmp, { recursive: true, force: true });
    },
    errorMessage,
    'cleanup also failed',
    false,
  );
}

export function releaseSmokeMain(options: Readonly<ReleaseSmokeOptions> = {}): void {
  if (
    !attemptCli(() => {
      releaseSmoke(options);
    })
  )
    process.exitCode = 1;
}

const invokedPath = process.argv[1];

if (invokedPath !== undefined && import.meta.url === pathToFileURL(invokedPath).href) {
  releaseSmokeMain();
}
