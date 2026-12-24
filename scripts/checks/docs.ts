#!/usr/bin/env node
// scripts/checks/docs.ts — lint public markdown docs with feynman-lint,
// and guard against re-drift of the superseded toolchain contract (ADR 0001).

import { spawnSync, type SpawnSyncReturns } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';

const ROOT = path.resolve(import.meta.dirname, '../..');

// --- doc-drift guard (capability: doc-drift-guard) ---------------------------
// ADR 0001 superseded the "CommonJS-only / Node >= 18 / no build step" contract.
// These phrases are correct ONLY inside decision records; on any live surface
// they are stale and must fail CI. See openspec/specs/doc-drift-guard/spec.md.
export const FORBIDDEN_PHRASES: readonly string[] = [
  'CommonJS-only',
  'CommonJS only',
  'Node >= 18',
  'Node.js >= 18',
  'no build step',
];

// Decision records legitimately quote the superseded phrases; the guard script
// itself holds them as the constants above; and the guard's own capability spec
// documents the phrases it forbids, so it stays excluded too.
// Everything else is a live surface.
export const DRIFT_EXCLUDED_PATHS: readonly string[] = [
  'docs/adr/',
  'CHANGELOG.md',
  'docs/changelog-earlier.md',
  'openspec/changes/',
  'scripts/checks/docs.ts',
  'openspec/specs/doc-drift-guard/spec.md',
];

export const isDriftExcluded = (rel: string): boolean =>
  DRIFT_EXCLUDED_PATHS.some((p) => (p.endsWith('/') ? rel.startsWith(p) : rel === p));

// Pure: given tracked {rel, content} entries, return one finding line per
// (live file, forbidden phrase) hit. Binary files (NUL byte) are skipped.
export function detectDrift(entries: readonly { rel: string; content: string }[]): string[] {
  return entries
    .filter((e) => !isDriftExcluded(e.rel))
    .flatMap((e) =>
      e.content.includes('\u0000')
        ? []
        : FORBIDDEN_PHRASES.filter((phrase) => e.content.includes(phrase)).map(
            (phrase) => `  ${e.rel}: superseded phrase "${phrase}"`,
          ),
    );
}

export interface DocsCheckResult {
  readonly files: readonly string[];
  readonly lintFailures: readonly {
    readonly file: string;
    readonly stdout: string;
    readonly stderr: string;
  }[];
  readonly hasInvalidPublicInstallExample: boolean;
  readonly missingNativeInstallInstructions: readonly string[];
  readonly driftFindings: readonly string[];
  readonly driftReadFailures: readonly string[];
}

function missingNativeInstallInstructions(readme: string): string[] {
  const section =
    readme.split(/^##[ \t]+/m).find((part) => /^Install[ \t]*(?:\r?\n|$)/i.test(part)) ?? '';
  const requirements: readonly [string, RegExp][] = [
    ['marketplace command', /^codex plugin marketplace add apolenkov\/feynman --ref main$/m],
    ['plugin install command', /^codex plugin add feynman@feynman$/m],
    ['new-session step', /\b(?:start|open|begin|launch)\s+(?:a\s+)?new\s+(?:Codex\s+)?session\b/i],
  ];
  return requirements.flatMap(([name, pattern]) => (pattern.test(section) ? [] : [name]));
}

interface DocsCheckOutput {
  readonly stdout: (text: string) => void;
  readonly stderr: (text: string) => void;
}

function sourceExtension(root: string): '.ts' | '.js' {
  return fs.existsSync(path.join(root, 'bin', 'feynman-lint.ts')) ? '.ts' : '.js';
}

function listMarkdown(root: string, dir: string): string[] {
  const abs = path.join(root, dir);
  if (!fs.existsSync(abs)) return [];
  return fs
    .readdirSync(abs)
    .filter((name: string) => name.endsWith('.md'))
    .map((name: string) => path.join(dir, name))
    .toSorted();
}

function gitFailureDetail(result: SpawnSyncReturns<string>): string {
  const stderr = result.stderr.trim();
  const diagnostics = [
    result.error?.message,
    result.signal === null ? undefined : `signal ${result.signal}`,
    stderr.length === 0 ? undefined : stderr,
  ].filter((diagnostic): diagnostic is string => diagnostic !== undefined);
  return diagnostics.length === 0 ? '' : `: ${diagnostics.join('; ')}`;
}

function trackedFiles(root: string): string[] {
  const result = spawnSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' });
  if (result.status !== 0) {
    throw new Error(
      `doc-drift guard: unable to list tracked files via git${gitFailureDetail(result)}`,
    );
  }
  return result.stdout.split('\0').filter(Boolean);
}

function absent(file: string): boolean {
  try {
    return fs.lstatSync(file, { throwIfNoEntry: false }) === undefined;
  } catch {
    return false;
  }
}

function isEnoent(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}

// null indicates an intentional deletion. undefined indicates a failed read.
function readInput(file: string, required: boolean): string | null | undefined {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch (error) {
    if (!required && isEnoent(error) && absent(file)) return null;
    return undefined;
  }
}

// Examples show what the skill should produce, so a lint warning in one fails too.
function isExampleFile(file: string): boolean {
  return /^examples[\\/]/.test(file);
}

function lintArguments(lint: string, file: string): string[] {
  return isExampleFile(file) ? [lint, file, '--strict'] : [lint, file];
}

function readCheckedInputs(
  root: string,
  publicFiles: readonly string[],
  tracked: readonly string[],
): Map<string, string | null | undefined> {
  return new Map(
    [...new Set([...publicFiles, ...tracked])].map((rel) => [
      rel,
      readInput(path.join(root, rel), publicFiles.includes(rel)),
    ]),
  );
}

function spawnLint(root: string, lint: string, args: readonly string[]): SpawnSyncReturns<string> {
  return spawnSync(process.execPath, [lint, ...args], {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, NO_COLOR: '1' },
  });
}

function tryParseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function passedFileOf(value: unknown): string | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
  const entry: Readonly<Record<string, unknown>> = Object.fromEntries(Object.entries(value));
  return entry.passed === true && typeof entry.file === 'string' ? entry.file : undefined;
}

function jsonEntries(parsed: unknown): readonly unknown[] | undefined {
  if (Array.isArray(parsed)) return parsed.map((entry: unknown): unknown => entry);
  return typeof parsed === 'object' && parsed !== null ? [parsed] : undefined;
}

// An unusable --json payload means the run cannot be trusted per file: re-check every file alone.
function failedBatchFiles(files: readonly string[], stdout: string): readonly string[] {
  const entries = jsonEntries(tryParseJson(stdout));
  if (entries === undefined) return files;
  const passed = new Set(
    entries.flatMap((entry) => {
      const file = passedFileOf(entry);
      return file === undefined ? [] : [file];
    }),
  );
  return files.filter((file) => !passed.has(file));
}

interface LintGroupSpec {
  readonly files: readonly string[];
  readonly strict: boolean;
}

// One batch --json run per mode replaces one spawn per file; a failing file is re-run
// alone in plain mode so the reported diagnostics stay exactly the CLI's own output.
function lintGroup(
  root: string,
  lint: string,
  spec: LintGroupSpec,
): DocsCheckResult['lintFailures'] {
  if (spec.files.length === 0) return [];
  const batch = spawnLint(root, lint, [
    '--json',
    ...spec.files,
    ...(spec.strict ? ['--strict'] : []),
  ]);
  if (batch.status === 0) return [];
  return failedBatchFiles(spec.files, batch.stdout).map((file) => {
    const result = spawnLint(root, lint, lintArguments(lint, file));
    return { file, stdout: result.stdout, stderr: result.stderr };
  });
}

function runMarkdownLint(
  root: string,
  lint: string,
  spec: Readonly<{ files: readonly string[]; driftReadFailures: readonly string[] }>,
): DocsCheckResult['lintFailures'] {
  const files = spec.files.filter((file) => !spec.driftReadFailures.includes(file));
  const failures = new Map(
    [
      ...lintGroup(root, lint, {
        files: files.filter((file) => !isExampleFile(file)),
        strict: false,
      }),
      ...lintGroup(root, lint, {
        files: files.filter((file) => isExampleFile(file)),
        strict: true,
      }),
    ].map((failure) => [failure.file, failure] as const),
  );
  // Report failed files in documentation order, exactly as the per-file run did.
  return files.flatMap((file) => {
    const failure = failures.get(file);
    return failure === undefined ? [] : [failure];
  });
}

function collectDriftFindings(
  tracked: readonly string[],
  inputs: ReadonlyMap<string, string | null | undefined>,
): string[] {
  return detectDrift(
    tracked.flatMap((rel) => {
      const content = inputs.get(rel);
      return typeof content === 'string' ? [{ rel, content }] : [];
    }),
  );
}

export function checkDocs(root = ROOT): DocsCheckResult {
  const extension = sourceExtension(root);
  const lint = path.join(root, 'bin', `feynman-lint${extension}`);
  const files: string[] = [
    'README.md',
    'CONTRIBUTING.md',
    'CHANGELOG.md',
    ...listMarkdown(root, 'docs'),
    ...listMarkdown(root, 'examples'),
    ...listMarkdown(root, 'evals/research'),
  ];
  const publicFiles = ['README.md', path.join('bin', `feynman${extension}`)];
  const tracked = trackedFiles(root).filter((rel) => !isDriftExcluded(rel));
  const inputs = readCheckedInputs(root, publicFiles, tracked);
  const driftReadFailures = [...inputs].flatMap(([rel, content]) =>
    content === undefined ? [rel] : [],
  );
  const lintFailures = runMarkdownLint(root, lint, { files, driftReadFailures });
  const publicText = publicFiles.map((file) => inputs.get(file) ?? '').join('\n');
  return {
    files,
    lintFailures,
    hasInvalidPublicInstallExample: publicText.includes('npx feynman '),
    missingNativeInstallInstructions: missingNativeInstallInstructions(
      inputs.get('README.md') ?? '',
    ),
    driftFindings: collectDriftFindings(tracked, inputs),
    driftReadFailures,
  };
}

function writeLintFailures(
  failures: DocsCheckResult['lintFailures'],
  output: DocsCheckOutput,
): void {
  for (const failure of failures) {
    output.stderr(`docs lint failed: ${failure.file}\n`);
    if (failure.stdout.length > 0) output.stderr(failure.stdout);
    if (failure.stderr.length > 0) output.stderr(failure.stderr);
  }
}

function writeDriftDiagnostics(result: DocsCheckResult, output: DocsCheckOutput): void {
  for (const file of result.driftReadFailures) {
    output.stderr(`doc-drift guard: cannot read ${file}\n`);
  }
  if (result.driftFindings.length > 0) {
    output.stderr(
      'docs lint failed: superseded toolchain contract on live surfaces (see ADR 0001)\n',
    );
    for (const finding of result.driftFindings) output.stderr(`${finding}\n`);
  }
}

function hasDocsCheckFailures(result: DocsCheckResult): boolean {
  return (
    result.lintFailures.length > 0 ||
    result.hasInvalidPublicInstallExample ||
    result.missingNativeInstallInstructions.length > 0 ||
    result.driftReadFailures.length > 0 ||
    result.driftFindings.length > 0
  );
}

export function runDocsCheck(
  root = ROOT,
  output: DocsCheckOutput = {
    stdout: (text) => process.stdout.write(text),
    stderr: (text) => process.stderr.write(text),
  },
): number {
  const result = checkDocs(root);
  writeLintFailures(result.lintFailures, output);
  if (result.hasInvalidPublicInstallExample) {
    output.stderr('docs lint failed: public install examples must use npx @albinocrabs/feynman\n');
  }
  if (result.missingNativeInstallInstructions.length > 0) {
    output.stderr(
      `docs lint failed: README is missing native Codex install instructions (${result.missingNativeInstallInstructions.join(', ')})\n`,
    );
  }
  writeDriftDiagnostics(result, output);
  if (hasDocsCheckFailures(result)) return 1;
  output.stdout(`docs lint OK (${String(result.files.length)} files)\n`);
  return 0;
}

// Run main() only when invoked directly, not when imported by a test.
// realpathSync on both sides handles macOS symlinked temp/bin paths.
const invokedPath = process.argv[1] === undefined ? '' : fs.realpathSync(process.argv[1]);
const modulePath = fs.realpathSync(url.fileURLToPath(import.meta.url));
if (invokedPath === modulePath) process.exit(runDocsCheck());
