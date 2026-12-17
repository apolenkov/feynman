/* eslint-disable max-lines -- The export command stages, rechecks ownership, promotes and rolls
   back; these steps stay together in cmdBootstrap. Test: tests/commands-coverage.test.ts. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  abortPublication,
  closePublicationDirectory,
  copyDirectory,
  copyFileIfExists,
  copyMarkdownDir,
  ensureDir,
  openPublicationDirectory,
  sameDirectory,
} from '../adapters/fs.ts';
import { readPackageMetadata } from '../adapters/package-metadata.ts';
import { printFrame } from '../cli/frame.ts';
import { BOOTSTRAP_HELP } from '../cli/help.ts';

const PKG = readPackageMetadata(path.resolve(import.meta.dirname, '..', '..', 'package.json'));
const VERSION = PKG.version;

const ROOT_DIR = path.resolve(import.meta.dirname, '..', '..');

const RULES_PATH = path.resolve(import.meta.dirname, '..', '..', 'rules', 'feynman-contract.md');

const EXAMPLES_DIR = path.resolve(import.meta.dirname, '..', '..', 'examples');
const CODEX_MARKETPLACE = path.resolve(ROOT_DIR, '.agents', 'plugins', 'marketplace.json');
const CODEX_PLUGIN_DIR = path.resolve(ROOT_DIR, 'plugins', 'feynman');
const DEFAULT_BOOTSTRAP_DIR = 'feynman-package';
const OWNERSHIP_MARKER = 'feynman-bootstrap.json';
const PACKAGE_JSON = path.resolve(ROOT_DIR, 'package.json');

export type BootstrapArguments =
  | { readonly kind: 'help' }
  | { readonly kind: 'error'; readonly messages: readonly string[] }
  | { readonly kind: 'run'; readonly out: string; readonly force: boolean };

function isOutValue(args: readonly string[], index: number): boolean {
  const value = args[index + 1];
  return value !== undefined && value !== '' && !value.startsWith('-');
}

export function parseBootstrapArguments(args: readonly string[], cwd: string): BootstrapArguments {
  if (args.includes('--help') || args.includes('-h')) return { kind: 'help' };

  const malformedIndex = args.findIndex(
    (arg, index) =>
      (arg === '--out' && !isOutValue(args, index)) ||
      (arg.startsWith('--out=') && arg.length === '--out='.length),
  );
  if (malformedIndex !== -1) {
    return {
      kind: 'error',
      messages: [
        args[malformedIndex] === '--out'
          ? 'feynman bootstrap: --out requires a value'
          : 'feynman bootstrap: invalid --out argument',
      ],
    };
  }

  const outputValues = args.flatMap((arg, index) => {
    if (arg === '--out') return isOutValue(args, index) ? [args[index + 1]] : [];
    return arg.startsWith('--out=') ? [arg.slice('--out='.length)] : [];
  });
  const unknown = args.filter((arg, index) => {
    const consumedAsOutValue = index > 0 && args[index - 1] === '--out';
    return arg !== '--force' && arg !== '--out' && !arg.startsWith('--out=') && !consumedAsOutValue;
  });
  if (unknown.length > 0) {
    return {
      kind: 'error',
      messages: [
        `feynman bootstrap: unexpected arguments "${unknown.join(' ')}"`,
        'Run `feynman bootstrap --help` for usage.',
      ],
    };
  }
  return {
    kind: 'run',
    out: path.resolve(cwd, outputValues.at(-1) ?? DEFAULT_BOOTSTRAP_DIR),
    force: args.includes('--force'),
  };
}

export function cmdBootstrap(args: readonly string[]): void {
  const parsed = parseBootstrapArguments(args, process.cwd());
  if (parsed.kind === 'help') {
    console.log(BOOTSTRAP_HELP);
    process.exit(0);
  }
  if (parsed.kind === 'error') {
    parsed.messages.forEach((message) => {
      console.error(message);
    });
    process.exit(2);
  }
  const { out, force } = parsed;

  reportDestinationConflict(checkDestination(out, force).kind, out);
  const result = stageBootstrap(out, force);
  if (result.kind !== 'exported') reportDestinationConflict(result.kind, out);
  else printBootstrapResult(out, result.counts);
  process.exit(0);
}

type Destination =
  | { readonly kind: 'new' | 'skip' | 'refuse' }
  | { readonly kind: 'replace'; readonly identity: fs.BigIntStats };

function checkDestination(out: string, force: boolean): Destination {
  const info = fs.lstatSync(out, { bigint: true, throwIfNoEntry: false });
  if (info === undefined) return { kind: 'new' };
  if (!force) return { kind: 'skip' };
  if (!info.isDirectory()) return { kind: 'refuse' };

  const canonical = fs.realpathSync(out);
  const protectedPaths = [process.cwd(), os.homedir(), ROOT_DIR].map((directory) =>
    fs.realpathSync(directory),
  );
  const containsProtectedPath = protectedPaths.some((directory) => {
    const relative = path.relative(canonical, directory);
    return (
      relative === '' ||
      (!relative.startsWith('..' + path.sep) && relative !== '..' && !path.isAbsolute(relative))
    );
  });
  return containsProtectedPath || !ownsBootstrapDirectory(out, out)
    ? { kind: 'refuse' }
    : { kind: 'replace', identity: info };
}

function reportDestinationConflict(status: Destination['kind'], out: string): void {
  if (status === 'skip') {
    console.log(`feynman bootstrap: output already exists at ${out}`);
    console.log('Use `--force` to recreate it.');
    process.exit(0);
  }
  if (status === 'refuse') {
    console.error(
      'feynman bootstrap: refusing to replace an unowned, symlinked, or protected directory',
    );
    process.exit(2);
  }
}

function cleanBootstrapStaging(bundle: string, staging: string): Error | undefined {
  try {
    fs.rmSync(bundle, { recursive: true, force: true });
    // Leave displaced directories in staging when recovery could not finish.
    if (fs.readdirSync(staging).length === 0) fs.rmdirSync(staging);
    return undefined;
  } catch (cleanupError) {
    return cleanupError instanceof Error
      ? cleanupError
      : new Error(String(cleanupError), { cause: cleanupError });
  }
}

function stageBootstrap(out: string, force: boolean) {
  const parent = path.dirname(out);
  ensureDir(parent);
  const staging = fs.mkdtempSync(path.join(parent, '.feynman-bootstrap-'));
  const bundle = path.join(staging, 'bundle');
  const previous = path.join(staging, 'previous');
  const result = exportBootstrap(bundle, out, previous, force);
  const cleanupError = cleanBootstrapStaging(bundle, staging);
  if (cleanupError !== undefined) {
    if (result.kind !== 'error') throw cleanupError;
    throw new AggregateError([result.error, cleanupError], 'Bootstrap cleanup also failed', {
      cause: result.error,
    });
  }
  if (result.kind === 'error') throw result.error;
  return result;
}

function exportBootstrap(bundle: string, out: string, previous: string, force: boolean) {
  try {
    const counts = writeBootstrapBundle(bundle, out);
    const destination = checkDestination(out, force);
    if (destination.kind === 'skip' || destination.kind === 'refuse') {
      return { kind: destination.kind } as const;
    }
    promoteBootstrap(bundle, out, previous, destination);
    return { kind: 'exported', counts } as const;
  } catch (error) {
    return { kind: 'error', error } as const;
  }
}

// Node's directory rename can replace an empty directory. Claim each name
// exclusively and keep the source tree intact until the whole transfer succeeds.
function linkDirectoryContents(source: string, destination: string, root = false): void {
  for (const entry of fs.readdirSync(source, { withFileTypes: true })) {
    if (root && entry.name === OWNERSHIP_MARKER) continue;
    const from = path.join(source, entry.name);
    const to = path.join(destination, entry.name);
    if (entry.isDirectory()) {
      fs.mkdirSync(to, { mode: 0o700 });
      linkDirectoryContents(from, to);
    } else {
      fs.linkSync(from, to);
    }
  }
  // Publish the ownership marker only once every runtime file is available.
  if (root) {
    fs.linkSync(path.join(source, OWNERSHIP_MARKER), path.join(destination, OWNERSHIP_MARKER));
  }
  fs.chmodSync(destination, fs.statSync(source).mode & 0o777);
}

function transferDirectory(
  source: string,
  out: string,
  staging: string,
  fd: number,
): fs.BigIntStats {
  try {
    const identity = fs.fstatSync(fd, { bigint: true });
    if (!sameDirectory(out, identity)) throw new Error(`Bootstrap destination changed at ${out}`);
    linkDirectoryContents(source, out, true);
    return identity;
  } catch (error) {
    abortPublication(out, staging, fd, error);
  }
}

function publishDirectory(source: string, out: string, staging: string): void {
  fs.mkdirSync(out, { mode: 0o700 });
  const fd = openPublicationDirectory(out, staging);
  closePublicationDirectory(fd, out, staging, transferDirectory(source, out, staging, fd));
}

function promoteBootstrap(
  bundle: string,
  out: string,
  previous: string,
  destination: Destination,
): void {
  const replacing = destination.kind === 'replace';
  const staging = path.dirname(previous);
  if (replacing) {
    fs.renameSync(out, previous);
    if (!sameDirectory(previous, destination.identity) || !ownsBootstrapDirectory(previous, out)) {
      throw new Error(`Bootstrap destination changed. Displaced entry preserved at ${previous}`);
    }
  }
  try {
    publishDirectory(bundle, out, staging);
  } catch (error) {
    if (replacing) {
      const rollbackError = restorePreviousExport(previous, out, staging);
      if (rollbackError !== undefined) {
        throw new AggregateError(
          [error, rollbackError],
          `Bootstrap promotion and restoration failed. Prior export remains at ${previous}`,
          { cause: error },
        );
      }
      fs.rmSync(previous, { recursive: true });
    }
    throw error;
  }
  if (replacing) fs.rmSync(previous, { recursive: true });
}

function restorePreviousExport(previous: string, out: string, staging: string): Error | undefined {
  try {
    publishDirectory(previous, out, staging);
    return undefined;
  } catch (rollbackError) {
    return rollbackError instanceof Error
      ? rollbackError
      : new Error(String(rollbackError), { cause: rollbackError });
  }
}

function requireStagedRuntime(bundle: string): void {
  const extension = path.extname(import.meta.filename);
  for (const entry of [
    'bin/feynman',
    'bin/feynman-lint',
    'hooks/feynman-session-start',
    'lib/lint/index',
    'lib/state/index',
  ]) {
    const file = entry + extension;
    if (fs.lstatSync(path.join(bundle, file), { throwIfNoEntry: false })?.isFile() !== true) {
      throw new Error(`Bootstrap runtime file missing: ${file}`);
    }
  }
}

function writeBootstrapBundle(bundle: string, out: string) {
  const codexMarketplace = copyFileIfExists(
    CODEX_MARKETPLACE,
    path.join(bundle, '.agents', 'plugins', 'marketplace.json'),
  )
    ? 1
    : 0;
  const codexPlugin = copyDirectory(CODEX_PLUGIN_DIR, path.join(bundle, 'plugins', 'feynman'));

  const counts = {
    examples: copyMarkdownDir(EXAMPLES_DIR, path.join(bundle, 'examples')),
    rules: copyRequiredFile(RULES_PATH, path.join(bundle, 'rules', 'feynman-contract.md')),
    hookRuntime: copyDirectory(path.join(ROOT_DIR, 'hooks'), path.join(bundle, 'hooks')),
    cliRuntime: copyDirectory(path.join(ROOT_DIR, 'bin'), path.join(bundle, 'bin')),
    coreRuntime: copyDirectory(path.join(ROOT_DIR, 'lib'), path.join(bundle, 'lib')),
    packageManifest: copyRequiredFile(PACKAGE_JSON, path.join(bundle, 'package.json')),
    plugins: codexMarketplace + codexPlugin,
  };

  requireStagedRuntime(bundle);
  fs.writeFileSync(
    path.join(bundle, OWNERSHIP_MARKER),
    JSON.stringify(
      {
        version: VERSION,
        createdAt: new Date().toISOString(),
        outputDir: out,
        counts,
      },
      null,
      2,
    ) + '\n',
  );
  return counts;
}

function copyRequiredFile(source: string, destination: string): number {
  ensureDir(path.dirname(destination));
  fs.copyFileSync(source, destination);
  return 1;
}

function printBootstrapResult(out: string, counts: ReturnType<typeof writeBootstrapBundle>): void {
  const total = Object.values(counts).reduce((sum, count) => sum + count, 1);
  console.log('');
  const code = counts.hookRuntime + counts.cliRuntime + counts.coreRuntime + counts.packageManifest;
  printFrame('feynman bootstrap', [
    `output:   ${out}`,
    `examples: ${counts.examples}`,
    `rules:    ${counts.rules}`,
    `runtime:  ${code}`,
    `plugins:  ${counts.plugins}`,
    `files:    ${total}`,
  ]);
}

function ownsBootstrapDirectory(directory: string, out: string): boolean {
  try {
    const markerPath = path.join(directory, OWNERSHIP_MARKER);
    const { O_RDONLY, O_NOFOLLOW, O_NONBLOCK } = fs.constants;
    const fd = fs.openSync(markerPath, O_RDONLY | O_NOFOLLOW | O_NONBLOCK);
    try {
      const info = fs.fstatSync(fd, { bigint: true });
      if (!info.isFile()) return false;
      // Where O_NOFOLLOW is unavailable, verify that the entry names the open file.
      if (!O_NOFOLLOW) {
        const entry = fs.lstatSync(markerPath, { bigint: true });
        if (!entry.isFile() || entry.dev !== info.dev || entry.ino !== info.ino) return false;
      }
      const marker: unknown = JSON.parse(fs.readFileSync(fd, 'utf8'));
      return (
        typeof marker === 'object' &&
        marker !== null &&
        'outputDir' in marker &&
        typeof marker.outputDir === 'string' &&
        path.resolve(marker.outputDir) === out
      );
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return false;
  }
}
/* eslint-enable max-lines */
