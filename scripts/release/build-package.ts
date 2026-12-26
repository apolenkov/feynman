#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { attemptCli, errorFromUnknown, errorMessage } from '../lib/cleanup-error.ts';
import {
  commandDidFail,
  formatCommandFailure,
  type ScriptCommandResult,
  spawnScriptCommand,
} from '../lib/command-helpers.ts';
import { isRecord } from '../lib/is-record.ts';

interface PackedTarball {
  readonly filename: string;
  readonly size: number;
  readonly entryCount: number;
}
export type CommandResult = ScriptCommandResult;
export type CommandRunner = (
  command: string,
  args: readonly string[],
  options: Readonly<{ cwd: string; env: NodeJS.ProcessEnv }>,
) => CommandResult;
export interface BuildPackageOptions {
  readonly root?: string;
  readonly temporaryRoot?: string;
  readonly runCommand?: CommandRunner;
}

function isStringEntry(entry: readonly [string, unknown]): entry is [string, string] {
  return typeof entry[1] === 'string';
}

function packedCandidates(parsed: unknown): readonly unknown[] {
  if (Array.isArray(parsed)) return parsed;
  return isRecord(parsed) ? Object.values(parsed) : [];
}

function parsePackedTarball(output: string): PackedTarball {
  const parsed: unknown = JSON.parse(output);
  const candidates = packedCandidates(parsed);
  const packed = candidates.find(isRecord);
  if (packed === undefined) throw new Error('npm pack output contains no package metadata');
  const filename = packed.filename;
  const size = packed.size;
  const entryCount = packed.entryCount;
  if (typeof filename !== 'string' || typeof size !== 'number' || typeof entryCount !== 'number') {
    throw new Error('npm pack output has incomplete package metadata');
  }
  return { filename, size, entryCount };
}

export function runCommand(
  command: string,
  args: readonly string[],
  options: Readonly<{ cwd: string; env: NodeJS.ProcessEnv }>,
): CommandResult {
  return spawnScriptCommand(command, args, { ...options, encoding: 'utf8' });
}

const EXECUTABLE_MODE = 0o755;
const STATIC_ASSETS = [
  'rules',
  'docs/lint-rules.md',
  'docs/lint-rules-structure.md',
  'examples',
  '.agents',
  'plugins',
  'LICENSE',
  'README.md',
  'CHANGELOG.md',
  'CONTRIBUTING.md',
  'SECURITY.md',
  'PRIVACY.md',
] as const;

interface CheckedCommandSpec {
  readonly command: string;
  readonly args: readonly string[];
  readonly cwd: string;
  readonly env: NodeJS.ProcessEnv;
}

function checkedCommand(runner: CommandRunner, spec: CheckedCommandSpec): string {
  const result = runner(spec.command, spec.args, { cwd: spec.cwd, env: spec.env });
  if (commandDidFail(result)) {
    throw new Error(
      formatCommandFailure(`command failed: ${spec.command} ${spec.args.join(' ')}`, result),
    );
  }
  return result.stdout;
}

function copyDirEntry(
  entry: fs.Dirent,
  paths: Readonly<{ src: string; dest: string }>,
  keep: (name: string) => boolean,
): void {
  const source = path.join(paths.src, entry.name);
  const destination = path.join(paths.dest, entry.name);
  if (entry.isDirectory()) copyDir(source, destination, keep);
  else fs.copyFileSync(source, destination);
}

function copyDir(src: string, dest: string, keep: (name: string) => boolean = () => true): void {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    if (keep(entry.name)) copyDirEntry(entry, { src, dest }, keep);
  }
}

// tsc leaves './x.ts' in declarations. TypeScript before 5.0 rejects that, so name the .js file,
// which every version resolves to the .d.ts beside it.
export function declarationImports(text: string): string {
  return text.replace(
    /(\bfrom\s+|\bimport\s*\(\s*|\bimport\s+)(['"])(\.{1,2}\/[^'"\n]*)\.ts\2/g,
    '$1$2$3.js$2',
  );
}

function rewriteLibDeclarations(libDir: string): void {
  if (!fs.existsSync(libDir)) return;
  for (const name of fs.readdirSync(libDir, { recursive: true, encoding: 'utf8' })) {
    if (name.endsWith('.d.ts')) {
      const file = path.join(libDir, name);
      fs.writeFileSync(file, declarationImports(fs.readFileSync(file, 'utf8')));
    }
  }
}

// Only lib/ is the API behind package.json main, so only its declarations are shipped.
export function stageCompiled(buildDir: string, staging: string): void {
  for (const dir of ['hooks', 'bin', 'lib']) {
    const source = path.join(buildDir, dir);
    const keep = (name: string): boolean => dir === 'lib' || !name.endsWith('.d.ts');
    if (fs.existsSync(source)) copyDir(source, path.join(staging, dir), keep);
  }
  rewriteLibDeclarations(path.join(staging, 'lib'));
}

function mainManifestFields(main: unknown): Readonly<Record<string, string>> {
  if (typeof main !== 'string') return {};
  return {
    main: main.replace(/\.ts$/, '.js'),
    ...(main.endsWith('.ts') ? { types: main.replace(/\.ts$/, '.d.ts') } : {}),
  };
}

export function packageManifest(root: string): Record<string, unknown> {
  const parsed: unknown = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  if (!isRecord(parsed)) throw new Error('package.json must contain an object');
  const rawBin = parsed.bin;
  if (!isRecord(rawBin)) throw new Error('package.json bin must contain an object');
  const entries = Object.entries(rawBin);
  if (!entries.every(isStringEntry)) throw new Error('package.json bin values must be strings');
  const bin = Object.fromEntries(
    entries.map(([name, value]) => [name, value.replace(/\.ts$/, '.js')]),
  );
  // npm pack runs prepare in staging, which has no Git checkout for Lefthook.
  const scripts = isRecord(parsed.scripts)
    ? {
        scripts: Object.fromEntries(
          Object.entries(parsed.scripts).filter(([key]) => key !== 'prepare'),
        ),
      }
    : {};
  return { ...parsed, ...scripts, bin, ...mainManifestFields(parsed.main) };
}

function rewriteTs(src: string, dest: string): void {
  const content = fs
    .readFileSync(src, 'utf8')
    .replace(/feynman-session-start\.ts/g, 'feynman-session-start.js')
    .replace(/feynman-lint\.ts/g, 'feynman-lint.js')
    .replace(/bin\/feynman\.ts/g, 'bin/feynman.js');
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, content);
}

function stageAsset(root: string, staging: string, item: string): void {
  const source = path.join(root, item);
  if (!fs.existsSync(source)) return;
  const destination = path.join(staging, item);
  if (item === '.agents') {
    fs.cpSync(source, destination, {
      recursive: true,
      filter: (entry) => !path.matchesGlob(path.relative(source, entry), 'skills/openspec-*'),
    });
    return;
  }
  if (fs.statSync(source).isDirectory()) copyDir(source, destination);
  else fs.cpSync(source, destination); // creates docs/ for the lint rules reference
}

function stageShellScripts(root: string, staging: string): void {
  for (const script of ['install.sh', 'uninstall.sh']) {
    const source = path.join(root, script);
    if (fs.existsSync(source)) {
      const destination = path.join(staging, script);
      rewriteTs(source, destination);
      fs.chmodSync(destination, EXECUTABLE_MODE);
    }
  }
}

interface PackPaths {
  readonly root: string;
  readonly staging: string;
  readonly buildDir: string;
  readonly dist: string;
}

function stageBuildDirectory(runner: CommandRunner, paths: PackPaths): void {
  checkedCommand(runner, {
    command: 'npx',
    args: ['tsc', '--project', path.join(paths.root, 'tsconfig.build.json')],
    cwd: paths.root,
    env: { ...process.env },
  });
  stageCompiled(paths.buildDir, paths.staging);
  for (const item of STATIC_ASSETS) stageAsset(paths.root, paths.staging, item);
  fs.writeFileSync(
    path.join(paths.staging, 'package.json'),
    `${JSON.stringify(packageManifest(paths.root), null, 2)}\n`,
  );
  stageShellScripts(paths.root, paths.staging);
}

function packStagedTarball(runner: CommandRunner, paths: PackPaths, npmCache: string): string {
  stageBuildDirectory(runner, paths);
  fs.rmSync(paths.dist, { recursive: true, force: true });
  fs.mkdirSync(paths.dist, { recursive: true });
  const output = checkedCommand(runner, {
    command: 'npm',
    args: ['pack', '--pack-destination', paths.dist, '--json'],
    cwd: paths.staging,
    env: { ...process.env, NO_COLOR: '1', npm_config_cache: npmCache },
  });
  const packed = parsePackedTarball(output);
  const tarball = path.join(paths.dist, packed.filename);
  if (!fs.existsSync(tarball)) throw new Error(`expected tarball missing: ${tarball}`);
  fs.writeFileSync(path.join(paths.dist, 'TARBALL.txt'), `${path.relative(paths.root, tarball)}\n`);
  console.log(
    `built ${path.relative(paths.root, tarball)} (${String(packed.size)} bytes, ${String(packed.entryCount)} files)`,
  );
  return tarball;
}

function removeDirectoryError(target: string): Error[] {
  try {
    fs.rmSync(target, { recursive: true, force: true });
    return [];
  } catch (error) {
    return [errorFromUnknown(error)];
  }
}

function cleanupFailureError(
  cleanupErrors: readonly Error[],
  primaryError: Error | undefined,
): AggregateError {
  if (primaryError === undefined) {
    return new AggregateError(cleanupErrors, 'failed to clean packaging temporary directories');
  }
  return new AggregateError(
    [primaryError, ...cleanupErrors],
    `${errorMessage(primaryError)}; cleanup also failed`,
    { cause: primaryError },
  );
}

function finalizeBuildCleanup(targets: readonly string[], primaryError: Error | undefined): void {
  const cleanupErrors = targets.flatMap(removeDirectoryError);
  if (cleanupErrors.length > 0) throw cleanupFailureError(cleanupErrors, primaryError);
  if (primaryError !== undefined) throw primaryError;
}

export function buildPackage(options: Readonly<BuildPackageOptions> = {}): string {
  const root = options.root ?? path.resolve(import.meta.dirname, '../..');
  const temporaryRoot = options.temporaryRoot ?? os.tmpdir();
  const runner = options.runCommand ?? runCommand;
  const dist = path.join(root, 'dist');
  const buildDir = path.join(root, '.build');
  const npmCache = process.env.FEYNMAN_NPM_CACHE ?? path.join(os.tmpdir(), 'npm-cache-feynman');
  fs.rmSync(buildDir, { recursive: true, force: true });
  const staging = fs.mkdtempSync(path.join(temporaryRoot, 'feynman-staging-'));
  let primaryError: Error | undefined;
  let tarball = '';
  try {
    tarball = packStagedTarball(runner, { root, staging, buildDir, dist }, npmCache);
  } catch (error) {
    primaryError = errorFromUnknown(error);
  }
  finalizeBuildCleanup([staging, buildDir], primaryError);
  return tarball;
}

export function buildPackageMain(options: Readonly<BuildPackageOptions> = {}): void {
  if (!attemptCli(() => buildPackage(options))) process.exitCode = 1;
}
const invokedPath = process.argv[1];
if (invokedPath !== undefined && import.meta.url === pathToFileURL(invokedPath).href)
  buildPackageMain();
