import fs from 'node:fs';
import path from 'node:path';

import {
  checkDestination,
  type Destination,
  OWNERSHIP_MARKER,
  promoteBootstrap,
} from '../adapters/bootstrap-publication.ts';
import { copyDirectory, copyFileIfExists, copyMarkdownDir, ensureDir } from '../adapters/fs.ts';
import { readPackageMetadata } from '../adapters/package-metadata.ts';
import { printFrame } from '../cli/frame.ts';
import { BOOTSTRAP_HELP, exitWithErrors, exitWithHelp } from '../cli/help.ts';

const ROOT_DIR = path.resolve(import.meta.dirname, '..', '..');
const PACKAGE_JSON = path.resolve(ROOT_DIR, 'package.json');
const PKG = readPackageMetadata(PACKAGE_JSON);
const VERSION = PKG.version;
const RULES_PATH = path.resolve(ROOT_DIR, 'rules', 'feynman-contract.md');
const EXAMPLES_DIR = path.resolve(ROOT_DIR, 'examples');
const CODEX_MARKETPLACE = path.resolve(ROOT_DIR, '.agents', 'plugins', 'marketplace.json');
const CODEX_PLUGIN_DIR = path.resolve(ROOT_DIR, 'plugins', 'feynman');
const DEFAULT_BOOTSTRAP_DIR = 'feynman-package';

export type BootstrapArguments =
  | { readonly kind: 'help' }
  | { readonly kind: 'error'; readonly messages: readonly string[] }
  | { readonly kind: 'run'; readonly out: string; readonly force: boolean };

interface BootstrapStage {
  readonly bundle: string;
  readonly out: string;
  readonly previous: string;
  readonly force: boolean;
}

interface BootstrapCounts {
  readonly examples: number;
  readonly rules: number;
  readonly hookRuntime: number;
  readonly cliRuntime: number;
  readonly coreRuntime: number;
  readonly packageManifest: number;
  readonly plugins: number;
}

function outFlagValue(args: readonly string[], index: number): string | undefined {
  const value = args[index + 1];
  return value !== undefined && value !== '' && !value.startsWith('-') ? value : undefined;
}

function findMalformedOutError(args: readonly string[]): BootstrapArguments | null {
  const malformedIndex = args.findIndex(
    (arg, index) =>
      (arg === '--out' && outFlagValue(args, index) === undefined) ||
      (arg.startsWith('--out=') && arg.length === '--out='.length),
  );
  if (malformedIndex === -1) return null;
  return {
    kind: 'error',
    messages: [
      args[malformedIndex] === '--out'
        ? 'feynman bootstrap: --out requires a value'
        : 'feynman bootstrap: invalid --out argument',
    ],
  };
}

function extractOutValue(args: readonly string[], arg: string, index: number): readonly string[] {
  if (arg === '--out') {
    const value = outFlagValue(args, index);
    return value === undefined ? [] : [value];
  }
  return arg.startsWith('--out=') ? [arg.slice('--out='.length)] : [];
}

function findUnknownBootstrapArgs(args: readonly string[]): readonly string[] {
  return args.filter((arg, index) => {
    const consumedAsOutValue = index > 0 && args[index - 1] === '--out';
    return arg !== '--force' && arg !== '--out' && !arg.startsWith('--out=') && !consumedAsOutValue;
  });
}

export function parseBootstrapArguments(args: readonly string[], cwd: string): BootstrapArguments {
  if (args.includes('--help') || args.includes('-h')) return { kind: 'help' };
  const malformed = findMalformedOutError(args);
  if (malformed !== null) return malformed;
  const unknown = findUnknownBootstrapArgs(args);
  if (unknown.length > 0) {
    return {
      kind: 'error',
      messages: [
        `feynman bootstrap: unexpected arguments "${unknown.join(' ')}"`,
        'Run `feynman bootstrap --help` for usage.',
      ],
    };
  }
  const outputValues = args.flatMap((arg, index) => extractOutValue(args, arg, index));
  return {
    kind: 'run',
    out: path.resolve(cwd, outputValues.at(-1) ?? DEFAULT_BOOTSTRAP_DIR),
    force: args.includes('--force'),
  };
}

export function cmdBootstrap(args: readonly string[]): void {
  const parsed = parseBootstrapArguments(args, process.cwd());
  if (parsed.kind === 'help') exitWithHelp(BOOTSTRAP_HELP);
  if (parsed.kind === 'error') exitWithErrors(parsed.messages);
  const { out, force } = parsed;

  reportDestinationConflict(checkDestination(out, force, ROOT_DIR).kind, out);
  const result = stageBootstrap(out, force);
  if (result.kind !== 'exported') reportDestinationConflict(result.kind, out);
  else printBootstrapResult(out, result.counts);
  process.exit(0);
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
  const result = exportBootstrap({ bundle, out, previous, force });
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

function exportBootstrap({ bundle, out, previous, force }: BootstrapStage) {
  try {
    const counts = writeBootstrapBundle(bundle, out);
    const destination = checkDestination(out, force, ROOT_DIR);
    if (destination.kind === 'skip' || destination.kind === 'refuse') {
      return { kind: destination.kind } as const;
    }
    promoteBootstrap({ bundle, out, previous, destination });
    return { kind: 'exported', counts } as const;
  } catch (error) {
    return { kind: 'error', error } as const;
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

function writeOwnershipMarker(bundle: string, out: string, counts: BootstrapCounts): void {
  const payload = {
    version: VERSION,
    createdAt: new Date().toISOString(),
    outputDir: out,
    counts,
  };
  fs.writeFileSync(path.join(bundle, OWNERSHIP_MARKER), JSON.stringify(payload, null, 2) + '\n');
}

function writeBootstrapBundle(bundle: string, out: string): BootstrapCounts {
  const codexMarketplace = copyFileIfExists(
    CODEX_MARKETPLACE,
    path.join(bundle, '.agents', 'plugins', 'marketplace.json'),
  )
    ? 1
    : 0;
  const codexPlugin = copyDirectory(CODEX_PLUGIN_DIR, path.join(bundle, 'plugins', 'feynman'));

  const counts: BootstrapCounts = {
    examples: copyMarkdownDir(EXAMPLES_DIR, path.join(bundle, 'examples')),
    rules: copyRequiredFile(RULES_PATH, path.join(bundle, 'rules', 'feynman-contract.md')),
    hookRuntime: copyDirectory(path.join(ROOT_DIR, 'hooks'), path.join(bundle, 'hooks')),
    cliRuntime: copyDirectory(path.join(ROOT_DIR, 'bin'), path.join(bundle, 'bin')),
    coreRuntime: copyDirectory(path.join(ROOT_DIR, 'lib'), path.join(bundle, 'lib')),
    packageManifest: copyRequiredFile(PACKAGE_JSON, path.join(bundle, 'package.json')),
    plugins: codexMarketplace + codexPlugin,
  };

  requireStagedRuntime(bundle);
  writeOwnershipMarker(bundle, out, counts);
  return counts;
}

function copyRequiredFile(source: string, destination: string): number {
  ensureDir(path.dirname(destination));
  fs.copyFileSync(source, destination);
  return 1;
}

function printBootstrapResult(out: string, counts: BootstrapCounts): void {
  const code = counts.hookRuntime + counts.cliRuntime + counts.coreRuntime + counts.packageManifest;
  const total = 1 + counts.examples + counts.rules + code + counts.plugins;
  console.log('');
  printFrame('feynman bootstrap', [
    `output:   ${out}`,
    `examples: ${String(counts.examples)}`,
    `rules:    ${String(counts.rules)}`,
    `runtime:  ${String(code)}`,
    `plugins:  ${String(counts.plugins)}`,
    `files:    ${String(total)}`,
  ]);
}
