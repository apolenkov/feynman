import fs from 'node:fs';
import path from 'node:path';

import { isRecord } from './ascii-call-plan.ts';
import { type PackagedArtifact, sha256, writeJson } from './ascii-evidence-manifest.ts';
import type { EvaluationCommandOptions } from './command-helpers.ts';
import type { EvaluationCommandResult, EvaluationCommandRunner } from './evaluate.ts';
import { formatResultDiagnostic } from './evaluation-tasks.ts';

export {
  asciiRunnerHash,
  type ManifestState,
  newManifest,
  type PackagedArtifact,
  REASONING,
  sha256,
  sourceFileHashes,
  withManifestProgress,
  writeGenerationInputs,
  writeJson,
} from './ascii-evidence-manifest.ts';

export const MAX_BUFFER_BYTES = 4_194_304;
const BUILD_TIMEOUT_MS = 120_000;
const FROZEN_TARBALL_MODE = 0o400;

export interface CheckedCommandSpec {
  readonly command: string;
  readonly args: readonly string[];
  readonly options: Readonly<EvaluationCommandOptions>;
  readonly purpose: string;
}

export interface RecordedCommandSpec {
  readonly stem: string;
  readonly command: string;
  readonly args: readonly string[];
  readonly options: Readonly<EvaluationCommandOptions>;
}

interface CommandExecutionSummary {
  readonly command: string;
  readonly aggregatedOutput: string | null;
  readonly exitCode: number | null;
  readonly status: string | null;
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function combinedError(primary: Error, secondary: unknown, label: string): Error {
  return new Error(`${primary.message}\n${label}: ${errorMessage(secondary)}`, { cause: primary });
}

export function commandFailed(result: EvaluationCommandResult): boolean {
  return result.status !== 0 || result.signal !== null || result.error !== undefined;
}

function commandDiagnostic(result: EvaluationCommandResult): string {
  return formatResultDiagnostic(result, 'signal ');
}

export function checkedCommand(runner: EvaluationCommandRunner, spec: CheckedCommandSpec): string {
  const result = runner(spec.command, spec.args, spec.options);
  if (commandFailed(result)) {
    const diagnostic = commandDiagnostic(result);
    throw new Error(`${spec.purpose} failed${diagnostic.length === 0 ? '' : `:\n${diagnostic}`}`);
  }
  return result.stdout;
}

export function parseJsonLines(
  stdout: string,
):
  | { readonly events: readonly unknown[]; readonly parseError: null }
  | { readonly events: readonly unknown[]; readonly parseError: string } {
  if (stdout.trim().length === 0) return { events: [], parseError: null };
  try {
    const events = stdout
      .trim()
      .split('\n')
      .filter((line) => line.length > 0)
      .map((line): unknown => JSON.parse(line));
    return { events, parseError: null };
  } catch (error) {
    return { events: [], parseError: errorMessage(error) };
  }
}

function recordTypeLabel(entry: Readonly<Record<string, unknown>>): string {
  return typeof entry['type'] === 'string' ? entry['type'] : 'unknown';
}

function extractCommandExecutions(
  items: readonly Readonly<Record<string, unknown>>[],
): readonly CommandExecutionSummary[] {
  return items
    .filter((item) => item['type'] === 'command_execution')
    .map((item) => ({
      command: typeof item['command'] === 'string' ? item['command'] : '',
      aggregatedOutput:
        typeof item['aggregated_output'] === 'string' ? item['aggregated_output'] : null,
      exitCode: typeof item['exit_code'] === 'number' ? item['exit_code'] : null,
      status: typeof item['status'] === 'string' ? item['status'] : null,
    }));
}

function hookLifecycleFlags(
  eventTypes: readonly string[],
  itemTypes: readonly string[],
): Readonly<{ hookStarted: boolean; hookCompleted: boolean }> {
  const normalized = [...eventTypes, ...itemTypes].map((type) =>
    type.toLowerCase().replaceAll(/[^a-z]/g, ''),
  );
  return {
    hookStarted: normalized.some((type) => type.includes('hookstart')),
    hookCompleted: normalized.some(
      (type) =>
        type.includes('hookcomplete') || type.includes('hookfinish') || type.includes('hookend'),
    ),
  };
}

export interface EventSummary {
  readonly eventTypes: readonly string[];
  readonly itemTypes: readonly string[];
  readonly activityItemTypes: readonly string[];
  readonly commands: readonly string[];
  readonly commandExecutions: readonly CommandExecutionSummary[];
  readonly answer: string;
  readonly usage: unknown;
  readonly completed: boolean;
  readonly hookStarted: boolean;
  readonly hookCompleted: boolean;
}

function eventItemsByTypes(
  records: readonly Readonly<Record<string, unknown>>[],
  types: readonly string[],
): readonly Readonly<Record<string, unknown>>[] {
  return records
    .filter((event) => typeof event['type'] === 'string' && types.includes(event['type']))
    .map((event) => event['item'])
    .filter(isRecord);
}

export function eventSummary(events: readonly unknown[]): EventSummary {
  const records = events.filter(isRecord);
  const activityItems = eventItemsByTypes(records, ['item.started', 'item.completed']);
  const items = eventItemsByTypes(records, ['item.completed']);
  const eventTypes = records.map(recordTypeLabel);
  const itemTypes = items.map(recordTypeLabel);
  const commandExecutions = extractCommandExecutions(items);
  const answer =
    items
      .filter((item) => item['type'] === 'agent_message')
      .map((item) => (typeof item['text'] === 'string' ? item['text'] : ''))
      .at(-1) ?? '';
  const completion = records.find((event) => event['type'] === 'turn.completed');
  return {
    eventTypes,
    itemTypes,
    activityItemTypes: activityItems.map(recordTypeLabel),
    commands: commandExecutions.map((execution) => execution.command),
    commandExecutions,
    answer,
    usage: completion?.['usage'] ?? 'unavailable',
    completed: completion !== undefined,
    ...hookLifecycleFlags(eventTypes, itemTypes),
  };
}

function readStateJsonInjections(codexHome: string): number | null {
  try {
    const state: unknown = JSON.parse(
      fs.readFileSync(path.join(codexHome, '.feynman', 'state.json'), 'utf8'),
    );
    if (!isRecord(state) || typeof state['injections'] !== 'number') return null;
    return Number.isSafeInteger(state['injections']) ? state['injections'] : null;
  } catch {
    return null;
  }
}

export function readInjectionCount(codexHome: string): number | null {
  try {
    const value = fs.readFileSync(path.join(codexHome, '.feynman', 'injections'), 'utf8').trim();
    const count = Number(value);
    return /^\d+$/.test(value) && Number.isSafeInteger(count) ? count : null;
  } catch {
    return readStateJsonInjections(codexHome);
  }
}

function saveCommandEvidence(output: string, stem: string, result: EvaluationCommandResult): void {
  fs.writeFileSync(path.join(output, `${stem}.stdout.txt`), result.stdout);
  fs.writeFileSync(path.join(output, `${stem}.stderr.txt`), result.stderr);
  writeJson(path.join(output, `${stem}.status.json`), {
    status: result.status,
    signal: result.signal,
    error: result.error?.message ?? null,
  });
}

export function runRecordedCommand(
  runner: EvaluationCommandRunner,
  output: string,
  spec: RecordedCommandSpec,
): void {
  const result = runner(spec.command, spec.args, spec.options);
  saveCommandEvidence(output, spec.stem, result);
  if (commandFailed(result)) {
    const diagnostic = commandDiagnostic(result);
    throw new Error(`${spec.stem} failed${diagnostic.length === 0 ? '' : `:\n${diagnostic}`}`);
  }
}

function resolveTarballPointer(root: string): Readonly<{ tarball: string; pointerText: string }> {
  const pointer = path.join(root, 'dist', 'TARBALL.txt');
  if (!fs.existsSync(pointer)) throw new Error('Package build did not create dist/TARBALL.txt');
  const pointerText = fs.readFileSync(pointer, 'utf8');
  const relativeTarball = pointerText.trim();
  if (relativeTarball.length === 0 || path.isAbsolute(relativeTarball)) {
    throw new Error('dist/TARBALL.txt must name a repository-relative artifact');
  }
  const tarball = path.resolve(root, relativeTarball);
  const distRoot = `${path.resolve(root, 'dist')}${path.sep}`;
  if (!tarball.startsWith(distRoot) || !fs.existsSync(tarball)) {
    throw new Error('dist/TARBALL.txt points outside dist or to a missing artifact');
  }
  return { tarball, pointerText };
}

function freezeCandidateTarball(
  output: string,
  tarball: string,
  pointerText: string,
): PackagedArtifact {
  const tarballBytes = fs.readFileSync(tarball);
  const tarballHash = sha256(tarballBytes);
  const frozenTarball = path.join(output, 'candidate-package.tgz');
  fs.writeFileSync(frozenTarball, tarballBytes, { flag: 'wx', mode: FROZEN_TARBALL_MODE });
  if (fileHash(frozenTarball) !== tarballHash) {
    throw new Error('Frozen candidate package differs from the verified build artifact');
  }
  return { tarball: frozenTarball, tarballHash, pointerHash: sha256(pointerText) };
}

function buildAndVerifyArtifact(
  paths: Readonly<{ root: string; output: string }>,
  runner: EvaluationCommandRunner,
  environment: Readonly<NodeJS.ProcessEnv>,
): PackagedArtifact {
  const buildOptions: EvaluationCommandOptions = {
    cwd: paths.root,
    encoding: 'utf8',
    env: { ...environment, NO_COLOR: '1', npm_config_offline: 'true' },
    timeout: BUILD_TIMEOUT_MS,
    maxBuffer: MAX_BUFFER_BYTES,
  };
  runRecordedCommand(runner, paths.output, {
    stem: 'package-build',
    command: 'npm',
    args: ['run', 'build'],
    options: buildOptions,
  });
  const { tarball, pointerText } = resolveTarballPointer(paths.root);
  runRecordedCommand(runner, paths.output, {
    stem: 'package-release-smoke',
    command: 'npm',
    args: ['run', 'test:release'],
    options: buildOptions,
  });
  return freezeCandidateTarball(paths.output, tarball, pointerText);
}

export function buildArtifactWithFailureEvidence(
  paths: Readonly<{ root: string; output: string }>,
  runner: EvaluationCommandRunner,
  environment: Readonly<NodeJS.ProcessEnv>,
): PackagedArtifact {
  try {
    return buildAndVerifyArtifact(paths, runner, environment);
  } catch (error) {
    writeJson(path.join(paths.output, 'failure.json'), {
      message: errorMessage(error),
      attemptsRecorded: 0,
      phase: 'package-preflight',
    });
    throw error instanceof Error ? error : new Error(errorMessage(error));
  }
}

export function fileHash(file: string): string | null {
  try {
    return sha256(fs.readFileSync(file));
  } catch {
    return null;
  }
}
