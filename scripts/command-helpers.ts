// Shared process execution and failure formatting helpers for repository scripts.

import { spawnSync, type SpawnSyncOptions } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export interface ScriptCommandResult {
  readonly status: number | null;
  readonly signal: NodeJS.Signals | null;
  readonly stdout: string;
  readonly stderr: string;
  readonly error: Error | undefined;
}

export interface EvaluationCommandOptions {
  readonly cwd?: string;
  readonly encoding: 'utf8';
  readonly env?: Readonly<NodeJS.ProcessEnv>;
  readonly timeout?: number;
  readonly maxBuffer?: number;
}

function textOutput(value: unknown): string {
  if (typeof value === 'string') return value;
  if (Buffer.isBuffer(value)) return value.toString();
  return '';
}

export function spawnScriptCommand(
  command: string,
  args: readonly string[],
  options: Readonly<SpawnSyncOptions>,
): ScriptCommandResult {
  const result = spawnSync(command, args, options);
  return {
    status: result.status,
    signal: result.signal,
    stdout: textOutput(result.stdout),
    stderr: textOutput(result.stderr),
    error: result.error,
  };
}

export function spawnOptionalErrorCommand(
  command: string,
  args: readonly string[],
  options: Readonly<SpawnSyncOptions>,
): Omit<ScriptCommandResult, 'error'> & { readonly error?: Error } {
  const result = spawnScriptCommand(command, args, options);
  return {
    status: result.status,
    signal: result.signal,
    stdout: result.stdout,
    stderr: result.stderr,
    ...(result.error === undefined ? {} : { error: result.error }),
  };
}

export function commandDidFail(
  result: Readonly<{
    status: number | null;
    signal: NodeJS.Signals | null;
    error?: Error | undefined;
  }>,
): boolean {
  return result.status !== 0 || result.error !== undefined || result.signal !== null;
}

export function formatCommandFailure(
  headline: string,
  result: Readonly<{
    signal: NodeJS.Signals | null;
    stdout?: string | undefined;
    stderr: string;
    error?: Error | undefined;
  }>,
  includeStdout = true,
): string {
  return [
    headline,
    result.error?.message ?? '',
    result.signal === null ? '' : `terminated by signal: ${result.signal}`,
    includeStdout ? (result.stdout ?? '') : '',
    result.stderr,
  ]
    .filter((part) => part.length > 0)
    .join('\n');
}

export function isolatedNpmEnv(root: string): NodeJS.ProcessEnv {
  // Isolate HOME and npm userconfig so global npm settings cannot affect package checks.
  const home = path.join(root, 'npm-home');
  fs.mkdirSync(home, { recursive: true });
  const userConfig = path.join(home, '.npmrc');
  fs.writeFileSync(userConfig, '');
  return {
    HOME: home,
    npm_config_cache: path.join(root, 'npm-cache'),
    npm_config_ignore_scripts: 'true',
    npm_config_userconfig: userConfig,
  };
}

export function defaultAuthSource(environment: Readonly<NodeJS.ProcessEnv>): string {
  return path.join(environment['CODEX_HOME'] ?? path.join(os.homedir(), '.codex'), 'auth.json');
}

export function removeTemporaryDirectory(directory: string): void {
  fs.rmSync(directory, { recursive: true, force: true });
}

export function runWithExitCode(run: () => void): number {
  try {
    run();
    return 0;
  } catch (error) {
    console.error('error:', error instanceof Error ? error.message : String(error));
    return 1;
  }
}
