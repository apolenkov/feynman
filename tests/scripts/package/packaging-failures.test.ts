import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import {
  buildPackage,
  type CommandRunner,
  runCommand,
} from '../../../scripts/release/build-package.ts';
import { type ReleaseCommandRunner, releaseSmoke } from '../../../scripts/release/smoke.ts';
import {
  type PublishedCommandRunner,
  verifyPublishedPackage,
} from '../../../scripts/release/verify-published-package.ts';
import { makeTempDir } from '../../helpers/test-utils.ts';

const PLUGIN_BRAND_COLOR = '#2563EB';

function temporaryDirectory(prefix: string): string {
  return makeTempDir(prefix);
}

function caughtError(action: () => void): unknown {
  try {
    action();
    return undefined;
  } catch (error) {
    return error;
  }
}

function withFailedTemporaryCleanup(temporaryRoot: string, action: () => void): unknown {
  const originalRmSync = fs.rmSync;
  const cleanupFailure = new Error('temporary cleanup failure');
  const mockedRmSync: typeof fs.rmSync = (target, options) => {
    const resolved = path.resolve(target.toString());
    if (resolved.startsWith(`${temporaryRoot}${path.sep}`)) throw cleanupFailure;
    originalRmSync(target, options);
  };
  try {
    Object.defineProperty(fs, 'rmSync', { configurable: true, value: mockedRmSync });
    return caughtError(action);
  } finally {
    Object.defineProperty(fs, 'rmSync', { configurable: true, value: originalRmSync });
  }
}

function assertPrimaryAndCleanup(
  failure: unknown,
  primaryPattern: RegExp,
): asserts failure is AggregateError {
  assert.ok(failure instanceof AggregateError);
  assert.match(failure.message, /cleanup also failed/);
  const errors: unknown = failure.errors;
  assert.ok(Array.isArray(errors));
  const primary: unknown = errors[0];
  const cleanup: unknown = errors[1];
  assert.ok(primary instanceof Error);
  assert.ok(cleanup instanceof Error);
  assert.equal(failure.cause, primary);
  assert.match(primary.message, primaryPattern);
  assert.equal(cleanup.message, 'temporary cleanup failure');
}

interface BuildFailureSpec {
  readonly prefix: string;
  readonly runCommand: CommandRunner;
  readonly expected: RegExp;
  readonly seed?: (root: string) => void;
}

function assertBuildFailureCleans(spec: BuildFailureSpec): void {
  const owned = temporaryDirectory(spec.prefix);
  const root = path.join(owned, 'repository');
  const temporaryRoot = path.join(owned, 'temporary');
  fs.mkdirSync(path.join(root, '.build'), { recursive: true });
  fs.mkdirSync(temporaryRoot, { recursive: true });
  spec.seed?.(root);
  try {
    assert.throws(
      () => buildPackage({ root, temporaryRoot, runCommand: spec.runCommand }),
      spec.expected,
    );
    assert.equal(fs.existsSync(path.join(root, '.build')), false);
    assert.deepEqual(fs.readdirSync(temporaryRoot), []);
  } finally {
    fs.rmSync(owned, { recursive: true, force: true });
  }
}

test('packaging failure cleanup: removes build and staging directories after an intermediate manifest read failure', () => {
  const successfulCompile: CommandRunner = () => ({
    status: 0,
    signal: null,
    stdout: '',
    stderr: '',
    error: undefined,
  });
  assertBuildFailureCleans({
    prefix: 'feynman-build-failure-test-',
    runCommand: successfulCompile,
    expected: /package\.json/,
    seed: (root) => {
      fs.mkdirSync(path.join(root, '.build', 'lib'), { recursive: true });
      fs.writeFileSync(path.join(root, '.build', 'lib', 'index.js'), 'export {};\n');
    },
  });
  assert.equal(successfulCompile('npx', [], { cwd: '.', env: {} }).status, 0);
});

test('packaging failure cleanup: preserves an unavailable command error and cleans both build directories', () => {
  const unavailable: CommandRunner = (_command, _args, options) =>
    runCommand('feynman-command-that-does-not-exist', [], options);
  assertBuildFailureCleans({
    prefix: 'feynman-unavailable-command-test-',
    runCommand: unavailable,
    expected: /spawnSync feynman-command-that-does-not-exist ENOENT/,
  });
  assert.equal(typeof unavailable, 'function');
});

const FAILED_COMPILER_COMMAND: CommandRunner = () => ({
  status: 9,
  signal: null,
  stdout: '',
  stderr: 'compiler primary failure',
  error: undefined,
});

function runWithMockedStagingFailure(
  root: string,
  temporaryRoot: string,
  cleanupFailure: Error,
): { failure: unknown; cleanupAttempts: string[] } {
  const buildDir = path.join(root, '.build');
  const originalRmSync = fs.rmSync;
  const cleanupAttempts: string[] = [];
  const mockedRmSync: typeof fs.rmSync = (target, options) => {
    const resolved = path.resolve(target.toString());
    if (resolved.startsWith(`${temporaryRoot}${path.sep}`)) {
      cleanupAttempts.push('staging');
      throw cleanupFailure;
    }
    if (resolved === buildDir) cleanupAttempts.push('build');
    originalRmSync(target, options);
  };
  try {
    Object.defineProperty(fs, 'rmSync', { configurable: true, value: mockedRmSync });
    return {
      failure: caughtError(() => {
        buildPackage({ root, temporaryRoot, runCommand: FAILED_COMPILER_COMMAND });
      }),
      cleanupAttempts,
    };
  } finally {
    Object.defineProperty(fs, 'rmSync', { configurable: true, value: originalRmSync });
  }
}

test('packaging failure cleanup: attempts both cleanups and preserves the command failure when staging cleanup fails', (t) => {
  const owned = temporaryDirectory('feynman-cleanup-aggregation-test-');
  const originalRmSync = fs.rmSync;
  t.after(() => {
    originalRmSync(owned, { recursive: true, force: true });
  });
  const root = path.join(owned, 'repository');
  const temporaryRoot = path.join(owned, 'temporary');
  const buildDir = path.join(root, '.build');
  fs.mkdirSync(buildDir, { recursive: true });
  fs.mkdirSync(temporaryRoot, { recursive: true });
  const cleanupFailure = new Error('staging cleanup failure');
  const { failure, cleanupAttempts } = runWithMockedStagingFailure(
    root,
    temporaryRoot,
    cleanupFailure,
  );
  assert.ok(failure instanceof AggregateError);
  assert.match(failure.message, /command failed: npx.*cleanup also failed/s);
  const aggregateErrors: readonly unknown[] = failure.errors;
  const primary: unknown = aggregateErrors[0];
  const cleanup: unknown = aggregateErrors[1];
  assert.ok(primary instanceof Error);
  assert.equal(failure.cause, primary);
  assert.match(primary.message, /compiler primary failure/);
  assert.equal(cleanup, cleanupFailure);
  assert.deepEqual(cleanupAttempts, ['build', 'staging', 'build']);
  assert.equal(fs.existsSync(buildDir), false);
});

test('packaging failure cleanup: propagates child diagnostics, exits nonzero, and removes the published-package workdir', (t) => {
  const owned = temporaryDirectory('feynman-published-failure-test-');
  t.after(() => {
    fs.rmSync(owned, { recursive: true, force: true });
  });
  const root = path.join(owned, 'repository');
  const temporaryRoot = path.join(owned, 'temporary');
  fs.mkdirSync(root, { recursive: true });
  fs.mkdirSync(temporaryRoot, { recursive: true });
  fs.writeFileSync(
    path.join(root, 'package.json'),
    JSON.stringify({ name: '@test/feynman', version: '1.2.3' }),
  );
  const moduleUrl = new URL('../../../scripts/release/verify-published-package.ts', import.meta.url)
    .href;
  const source = [
    `import { verifyPublishedPackageMain } from ${JSON.stringify(moduleUrl)};`,
    `verifyPublishedPackageMain({ root: ${JSON.stringify(root)}, temporaryRoot: ${JSON.stringify(temporaryRoot)},`,
    `  runCommand: () => ({ status: 17, signal: null, stdout: '', stderr: 'registry unavailable', error: undefined }) });`,
  ].join('\n');
  const result = spawnSync(process.execPath, ['--input-type=module', '--eval', source], {
    encoding: 'utf8',
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /registry unavailable/);
  assert.match(result.stderr, /command failed: npm view @test\/feynman@1\.2\.3 version/);
  assert.deepEqual(fs.readdirSync(temporaryRoot), []);
});

test('packaging failure cleanup: preserves registry and cleanup failures together', () => {
  const owned = temporaryDirectory('feynman-published-double-failure-');
  const root = path.join(owned, 'repository');
  const temporaryRoot = path.join(owned, 'temporary');
  fs.mkdirSync(root);
  fs.mkdirSync(temporaryRoot);
  fs.writeFileSync(
    path.join(root, 'package.json'),
    JSON.stringify({ name: '@test/feynman', version: '1.2.3' }),
  );
  const registryFailure: PublishedCommandRunner = () => ({
    status: 2,
    signal: null,
    stdout: '',
    stderr: 'registry primary failure',
    error: undefined,
  });
  try {
    const failure = withFailedTemporaryCleanup(temporaryRoot, () => {
      verifyPublishedPackage({ root, temporaryRoot, runCommand: registryFailure });
    });
    assertPrimaryAndCleanup(failure, /registry primary failure/);
  } finally {
    fs.rmSync(owned, { recursive: true, force: true });
  }
});

function tarFixtureOutput(entry: string): string {
  if (entry.endsWith('plugin.json')) {
    return JSON.stringify({
      name: 'feynman',
      version: '1.2.3',
      skills: './skills/',
      interface: { brandColor: PLUGIN_BRAND_COLOR },
    });
  }
  if (entry.endsWith('SKILL.md')) return 'See [settings](references/settings.md)';
  return 'feynman state [status|on|off]';
}

const consumerFailureRunner: ReleaseCommandRunner = (command, args) => {
  if (command !== 'tar') {
    return {
      status: 2,
      signal: null,
      stdout: '',
      stderr: 'consumer primary failure',
      error: undefined,
    };
  }
  const stdout = args[0] === '-tzf' ? '' : tarFixtureOutput(args[2] ?? '');
  return { status: 0, signal: null, stdout, stderr: '', error: undefined };
};

test('packaging failure cleanup: preserves release consumer and cleanup failures together', (t) => {
  const owned = temporaryDirectory('feynman-release-double-failure-');
  t.after(() => {
    fs.rmSync(owned, { recursive: true, force: true });
  });
  const root = path.join(owned, 'repository');
  const temporaryRoot = path.join(owned, 'temporary');
  fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
  fs.mkdirSync(temporaryRoot);
  fs.writeFileSync(
    path.join(root, 'package.json'),
    JSON.stringify({ version: '1.2.3', files: [] }),
  );
  fs.writeFileSync(path.join(root, 'dist', 'package.tgz'), 'packed');
  fs.writeFileSync(path.join(root, 'dist', 'TARBALL.txt'), 'dist/package.tgz\n');
  const failure = withFailedTemporaryCleanup(temporaryRoot, () => {
    releaseSmoke({ root, temporaryRoot, runCommand: consumerFailureRunner });
  });
  assertPrimaryAndCleanup(failure, /consumer primary failure/);
  assert.ok(failure instanceof AggregateError);
});
