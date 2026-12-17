#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { atomicWrite } from '../bin/adapters/fs.ts';
import {
  type PlannedWrite,
  planReleaseWrites,
  readManifestVersion,
  RELEASE_FILES,
  type ReleaseSnapshot,
  resolveTarget,
  snapshotContents,
  VERSION_MANIFESTS,
} from './release-version-plan.ts';
export { readManifestVersion } from './release-version-plan.ts';
export { bumpSemver } from './release-version-plan.ts';
export { resolveTarget } from './release-version-plan.ts';
export { updateManifestVersion } from './release-version-plan.ts';
export { updatePackageLock } from './release-version-plan.ts';

const DEFAULT_ROOT = path.resolve(import.meta.dirname, '..');

const USAGE = 'usage: feynman-bump <version|patch|minor|major> [--dry-run] [--commit --tag --push]';

const FLAG_HELP = '`--tag` requires `--commit`; `--push` requires `--commit --tag`.';

const KNOWN_FLAGS = new Set(['--dry-run', '--commit', '--tag', '--push']);

export interface BumpOptions {
  readonly kind: 'run';
  readonly versionRequest: string;
  readonly dryRun: boolean;
  readonly commit: boolean;
  readonly tag: boolean;
  readonly push: boolean;
}

export type BumpArguments =
  BumpOptions | { readonly kind: 'error'; readonly messages: readonly [string, string] };

export interface CommandResult {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
  readonly error: Error | undefined;
  readonly signal: NodeJS.Signals | null;
}

export interface BumpEnvironment {
  readonly readFile: (relativePath: string) => string;
  readonly writeFile: (relativePath: string, contents: string) => void;
  readonly run: (command: string, args: readonly string[]) => CommandResult;
  readonly log: (message: string) => void;
  readonly writeError: (message: string) => void;
}

export type BumpRunner = (command: string, args: readonly string[], root: string) => CommandResult;

export function parseBumpArguments(argv: readonly string[]): BumpArguments {
  const dryRun = argv.includes('--dry-run');
  const commit = argv.includes('--commit');
  const tag = argv.includes('--tag');
  const push = argv.includes('--push');
  const invalidFlag = argv.find((value) => value.startsWith('--') && !KNOWN_FLAGS.has(value));
  const versionRequest = argv.find((value) => !value.startsWith('--'));
  if (
    versionRequest === undefined ||
    invalidFlag !== undefined ||
    (tag && !commit) ||
    (push && (!commit || !tag)) ||
    (dryRun && (commit || tag || push))
  ) {
    return { kind: 'error', messages: [USAGE, FLAG_HELP] };
  }
  return { kind: 'run', versionRequest, dryRun, commit, tag, push };
}

function commandOutput(result: CommandResult): string {
  return result.stderr || result.stdout || '';
}

function processFailure(result: CommandResult): string | null {
  if (result.error !== undefined) return result.error.message;
  if (result.signal !== null) return `terminated by signal ${result.signal}`;
  if (result.status !== 0) return `exit ${result.status ?? 'unavailable'}`;
  return null;
}

function runChecked(
  environment: BumpEnvironment,
  command: string,
  args: readonly string[],
  failure: string,
): string {
  const result = environment.run(command, args);
  const detail = processFailure(result);
  if (detail !== null) {
    environment.writeError(commandOutput(result));
    throw new Error(`${failure} (${detail})`);
  }
  return result.stdout.trim();
}

function git(environment: BumpEnvironment, args: readonly string[]): string {
  return runChecked(environment, 'git', args, `git ${args.join(' ')} failed`);
}

function npmRun(environment: BumpEnvironment, script: string): string {
  return runChecked(environment, 'npm', ['run', '--silent', script], `npm run ${script} failed`);
}

function preflight(options: BumpOptions, environment: BumpEnvironment): void {
  const status = git(environment, ['status', '--porcelain']);
  if (status !== '') throw new Error(`working tree dirty:\n${status}\nstash or commit first`);
  if (options.tag || options.push) {
    const branch = git(environment, ['rev-parse', '--abbrev-ref', 'HEAD']);
    if (branch !== 'main') {
      throw new Error(`not on main (current: ${branch}) — tagging and pushing require main`);
    }
  }
}

function runReleaseGate(environment: BumpEnvironment): string {
  const result = environment.run('npm', ['run', '--silent', 'ci']);
  const failure = processFailure(result);
  if (failure !== null) {
    environment.writeError(commandOutput(result));
    throw new Error(`full CI failed — refusing to bump (${failure})`);
  }
  return 'full CI passed';
}

function snapshotReleaseFiles(environment: BumpEnvironment): readonly ReleaseSnapshot[] {
  return RELEASE_FILES.map((relativePath) => ({
    relativePath,
    contents: environment.readFile(relativePath),
  }));
}

function restoreReleaseFiles(
  snapshots: readonly ReleaseSnapshot[],
  environment: BumpEnvironment,
): readonly string[] {
  return snapshots.flatMap(({ relativePath, contents }) => {
    try {
      environment.writeFile(relativePath, contents);
      return [];
    } catch (error) {
      return [`${relativePath}: ${errorMessage(error)}`];
    }
  });
}

function prepareRelease(
  plans: readonly PlannedWrite[],
  snapshots: readonly ReleaseSnapshot[],
  environment: BumpEnvironment,
): void {
  try {
    plans.forEach(({ relativePath, contents }) => {
      environment.writeFile(relativePath, contents);
      environment.log(`  updated ${relativePath}`);
    });
    environment.log('regenerating changelog…');
    const changelogOutput = npmRun(environment, 'changelog');
    if (changelogOutput !== '') environment.log(`  ${changelogOutput}`);
    environment.log('running full release gate…');
    environment.log(`  ${runReleaseGate(environment)}`);
  } catch (preparationError) {
    const restoreFailures = restoreReleaseFiles(snapshots, environment);
    if (restoreFailures.length > 0) {
      throw new Error(
        `${errorMessage(preparationError)}; restoration failures: ${restoreFailures.join('; ')}`,
        { cause: preparationError },
      );
    }
    throw preparationError;
  }
}

function commitRelease(environment: BumpEnvironment, message: string): string {
  environment.log('committing…');
  git(environment, ['add', ...RELEASE_FILES]);
  git(environment, ['commit', '-m', message]);
  const sha = git(environment, ['rev-parse', '--short', 'HEAD']);
  environment.log(`  ${sha} ${message}`);
  return sha;
}

/* eslint-disable-next-line max-lines-per-function -- Snapshot, restore, Git and npm execution stay
   with executeBump per target-architecture; rollback is characterized. Test:
   tests/bump-lifecycle.test.ts. */
export function executeBump(options: BumpOptions, environment: BumpEnvironment): void {
  preflight(options, environment);
  const snapshots = options.dryRun ? null : snapshotReleaseFiles(environment);
  const packageJson =
    snapshots === null
      ? environment.readFile('package.json')
      : snapshotContents(snapshots, 'package.json');
  const current = readManifestVersion(packageJson, 'package.json');
  const target = resolveTarget(options.versionRequest, current);
  if (target === current) throw new Error(`already at ${current}`);
  environment.log(`bumping ${current} → ${target}${options.dryRun ? ' (dry-run)' : ''}`);

  if (options.dryRun) {
    VERSION_MANIFESTS.forEach((relativePath) => {
      environment.log(`  would update ${relativePath}`);
    });
    environment.log('  would update package-lock.json');
    environment.log('  would regenerate CHANGELOG.md and run full CI');
    return;
  }

  if (snapshots === null) throw new Error('release snapshots unavailable');
  const plans = planReleaseWrites(snapshots, target);
  prepareRelease(plans, snapshots, environment);

  const commitMessage = `chore(release): v${target}`;
  const releaseCommit = options.commit ? commitRelease(environment, commitMessage) : null;
  if (options.tag) {
    environment.log('tagging…');
    git(environment, ['tag', '-a', `v${target}`, '-m', `v${target}`]);
  }
  if (options.push) {
    environment.log('pushing…');
    git(environment, ['push', 'origin', 'main']);
    git(environment, ['push', 'origin', `v${target}`]);
  }

  environment.log('\ndone. next:');
  if (releaseCommit === null) {
    environment.log(`  review the prepared v${target} release files, then run:`);
    environment.log(`  git add ${RELEASE_FILES.join(' ')}`);
    environment.log(`  git commit -m "${commitMessage}"`);
  }
  if (!options.tag) {
    environment.log(
      releaseCommit === null
        ? `  once the v${target} release commit is at the tip of main, tag it:`
        : `  once the v${target} release commit is on main, tag it explicitly:`,
    );
    environment.log(`  git tag -a v${target} -m v${target} ${releaseCommit ?? 'main'}`);
  }
  if (!options.push) {
    environment.log('  git push origin main');
    environment.log(`  git push origin v${target}`);
  }
  environment.log(
    '  publish only through the reviewed release workflow or an explicitly authorized npm command',
  );
  environment.log(`  https://github.com/apolenkov/feynman/releases/tag/v${target}`);
}

export function runSystemCommand(
  command: string,
  args: readonly string[],
  root: string,
): CommandResult {
  const result = spawnSync(command, args, { cwd: root, encoding: 'utf8' });
  return {
    status: result.status,
    stdout: result.stdout || '',
    stderr: result.stderr || '',
    error: result.error,
    signal: result.signal,
  };
}

export function createBumpEnvironment(
  root: string,
  runner: BumpRunner = runSystemCommand,
): BumpEnvironment {
  return {
    readFile: (relativePath) => fs.readFileSync(path.join(root, relativePath), 'utf8'),
    writeFile: (relativePath, contents) => {
      atomicWrite(path.join(root, relativePath), contents);
    },
    run: (command, args) => runner(command, args, root),
    log: (message) => {
      console.log(message);
    },
    writeError: (message) => {
      process.stderr.write(message);
    },
  };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function bumpExitCode(
  argv: readonly string[] = process.argv.slice(2),
  environment: BumpEnvironment = createBumpEnvironment(DEFAULT_ROOT),
): number {
  const parsed = parseBumpArguments(argv);
  if (parsed.kind === 'error') {
    parsed.messages.forEach((message) => {
      console.error(message);
    });
    return 2;
  }
  try {
    executeBump(parsed, environment);
    return 0;
  } catch (error) {
    console.error('error:', errorMessage(error));
    return 1;
  }
}

/* eslint-disable feynman/no-local-mutation -- Outer CLI boundary assigns the validated command
   outcome to process status. Test: tests/maintenance-scripts.test.ts. */
export function bumpMain(
  argv: readonly string[] = process.argv.slice(2),
  environment: BumpEnvironment = createBumpEnvironment(DEFAULT_ROOT),
): void {
  process.exitCode = bumpExitCode(argv, environment);
}
/* eslint-enable feynman/no-local-mutation */

if (import.meta.main) bumpMain();
