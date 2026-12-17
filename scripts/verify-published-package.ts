#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { errorFromUnknown, errorMessage as message, finishCleanup } from './cleanup-error.ts';
import {
  commandDidFail,
  formatCommandFailure,
  isolatedNpmEnv,
  type ScriptCommandResult,
  spawnScriptCommand,
} from './command-helpers.ts';

type CommandResult = ScriptCommandResult;
export type PublishedCommandRunner = (
  command: string,
  args: readonly string[],
  options: Readonly<{ cwd: string; env: NodeJS.ProcessEnv }>,
) => CommandResult;
export interface VerifyPublishedOptions {
  readonly root?: string;
  readonly temporaryRoot?: string;
  readonly packageName?: string;
  readonly packageVersion?: string;
  readonly runCommand?: PublishedCommandRunner;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function packageIdentity(root: string): Readonly<{ name: string; version: string }> {
  const value: unknown = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  if (!isRecord(value) || typeof value['name'] !== 'string' || typeof value['version'] !== 'string')
    throw new Error('package.json name and version must be strings');
  return { name: value['name'], version: value['version'] };
}
export function runPublishedCommand(
  command: string,
  args: readonly string[],
  options: Readonly<{ cwd: string; env: NodeJS.ProcessEnv }>,
): CommandResult {
  return spawnScriptCommand(command, args, options);
}
interface PublishedCommandSpec {
  readonly command: string;
  readonly args: readonly string[];
  readonly cwd: string;
  readonly env: NodeJS.ProcessEnv;
}

function run(runner: PublishedCommandRunner, spec: PublishedCommandSpec): string {
  const result = runner(spec.command, spec.args, { cwd: spec.cwd, env: spec.env });
  if (commandDidFail(result))
    throw new Error(
      formatCommandFailure(`command failed: ${spec.command} ${spec.args.join(' ')}`, result),
    );
  return result.stdout;
}
function consumerEnv(extra: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const inherited = Object.fromEntries(
    Object.entries(process.env).filter(
      ([name]) => name !== 'npm_config_allow_scripts' && name !== 'NPM_CONFIG_ALLOW_SCRIPTS',
    ),
  );
  return { ...inherited, NO_COLOR: '1', ...extra };
}

interface PublishedTarget {
  readonly root: string;
  readonly fullName: string;
  readonly packageVersion: string;
  readonly runner: PublishedCommandRunner;
}

function resolvePublishedTarget(options: Readonly<VerifyPublishedOptions>): PublishedTarget {
  const root = options.root ?? path.resolve(import.meta.dirname, '..');
  const identity = packageIdentity(root);
  const packageName = options.packageName ?? process.env['PACKAGE_NAME'] ?? identity.name;
  const packageVersion =
    options.packageVersion ?? process.env['PACKAGE_VERSION'] ?? identity.version;
  return {
    root,
    fullName: `${packageName}@${packageVersion}`,
    packageVersion,
    runner: options.runCommand ?? runPublishedCommand,
  };
}

function verifyRegistryVersion(target: PublishedTarget, npmEnv: NodeJS.ProcessEnv): void {
  const publishedVersion = run(target.runner, {
    command: 'npm',
    args: ['view', target.fullName, 'version'],
    cwd: target.root,
    env: consumerEnv(npmEnv),
  }).trim();
  if (publishedVersion.length === 0)
    throw new Error(`empty npm view result for ${target.fullName}`);
  if (publishedVersion !== target.packageVersion)
    throw new Error(
      `published version mismatch: expected ${target.packageVersion}, got ${publishedVersion}`,
    );
}

const NPM_INSTALL_FLAGS = ['--no-save', '--no-audit', '--no-fund', '--ignore-scripts'] as const;

function installPublishedBinary(
  target: PublishedTarget,
  workDir: string,
  npmEnv: NodeJS.ProcessEnv,
): string {
  const projectDir = path.join(workDir, 'project');
  fs.mkdirSync(projectDir, { recursive: true });
  run(target.runner, {
    command: 'npm',
    args: ['install', '--prefix', projectDir, target.fullName, ...NPM_INSTALL_FLAGS],
    cwd: target.root,
    env: consumerEnv(npmEnv),
  });
  const binName = process.platform === 'win32' ? 'feynman.cmd' : 'feynman';
  const bin = path.join(projectDir, 'node_modules', '.bin', binName);
  if (!fs.existsSync(bin)) throw new Error(`feynman binary not found after install: ${bin}`);
  return bin;
}

function verifyInstalledBinary(target: PublishedTarget, bin: string, workDir: string): void {
  const homeDir = path.join(workDir, 'home');
  fs.mkdirSync(homeDir, { recursive: true });
  const homeEnv = consumerEnv({ HOME: homeDir });
  const version = run(target.runner, {
    command: bin,
    args: ['version'],
    cwd: target.root,
    env: homeEnv,
  }).trim();
  if (version !== target.packageVersion)
    throw new Error(
      `installed package version mismatch: expected ${target.packageVersion}, got ${version}`,
    );
  run(target.runner, {
    command: bin,
    args: ['install', '--force'],
    cwd: target.root,
    env: homeEnv,
  });
  const doctorOutput = run(target.runner, {
    command: bin,
    args: ['doctor'],
    cwd: target.root,
    env: homeEnv,
  });
  if (!doctorOutput.includes('Status: OK')) throw new Error('released package doctor check failed');
}

export function verifyPublishedPackage(options: Readonly<VerifyPublishedOptions> = {}): void {
  const target = resolvePublishedTarget(options);
  const workDir = fs.mkdtempSync(
    path.join(options.temporaryRoot ?? os.tmpdir(), 'feynman-release-verify-'),
  );
  let primaryError: Error | undefined;
  try {
    const npmEnv = isolatedNpmEnv(workDir);
    verifyRegistryVersion(target, npmEnv);
    const bin = installPublishedBinary(target, workDir, npmEnv);
    verifyInstalledBinary(target, bin, workDir);
    console.log(`release verification OK: ${target.fullName}`);
  } catch (error) {
    primaryError = errorFromUnknown(error);
  }
  finishCleanup(
    primaryError,
    () => {
      fs.rmSync(workDir, { recursive: true, force: true });
    },
    message,
    'cleanup also failed',
    false,
  );
}

export function verifyPublishedPackageMain(options: Readonly<VerifyPublishedOptions> = {}): void {
  try {
    verifyPublishedPackage(options);
  } catch (error) {
    process.stderr.write(`${message(error)}\n`);
    process.exitCode = 1;
  }
}
const invokedPath = process.argv[1];
if (invokedPath !== undefined && import.meta.url === pathToFileURL(invokedPath).href)
  verifyPublishedPackageMain();
