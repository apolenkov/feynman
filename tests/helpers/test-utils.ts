// Shared test fixtures, process helpers, and assertions to keep test suites concise.

import assert from 'node:assert/strict';
import {
  spawnSync,
  type SpawnSyncOptionsWithStringEncoding,
  type SpawnSyncReturns,
} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { TestContext } from 'node:test';

import { parseLiteralShellCommand } from '../../bin/adapters/codex-config.ts';
import type { FrameNodeFull } from '../../lib/lint/autofix.ts';
import { lint } from '../../lib/lint/index.ts';
import { parseJsonObject } from './assertions.ts';

export const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..');
export const AUTOFIX_FIXTURES_DIR = path.resolve(import.meta.dirname, '..', 'fixtures', 'autofix');
const LINT_BIN = path.join(REPO_ROOT, 'bin', 'feynman-lint.ts');

export interface ExitSignalError extends Error {
  readonly exitCode: number;
}

export function createExitSignal(code: number): ExitSignalError {
  return Object.assign(new Error(`exit ${String(code)}`), { exitCode: code });
}

export function isExitSignal(error: unknown): error is ExitSignalError {
  return error instanceof Error && 'exitCode' in error && typeof error.exitCode === 'number';
}

export function makeTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

export function ownedFixture<T extends { dispose: () => void }>(
  t: TestContext,
  create: () => T,
): T {
  const fixture = create();
  t.after(fixture.dispose);
  return fixture;
}

export function ownedTempDirectory(t: TestContext, prefix: string): string {
  const root = makeTempDir(prefix);
  t.after(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });
  return root;
}

export function ruleLinePairs(
  markdown: string,
  rules: readonly string[],
): readonly (readonly [string, number])[] {
  return lint(markdown, { rules }).issues.map((issue) => [issue.rule, issue.line] as const);
}

export function rmrf(dir: string): void {
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch {
    // Best-effort cleanup of a temporary directory.
  }
}

export function spawnNode(
  args: readonly string[],
  options: Omit<SpawnSyncOptionsWithStringEncoding, 'encoding' | 'shell'>,
): SpawnSyncReturns<string> {
  return spawnSync(process.execPath, args, { ...options, shell: false, encoding: 'utf8' });
}

export function spawnNodeHook(
  command: string,
  options: Parameters<typeof spawnNode>[1],
): SpawnSyncReturns<string> {
  const parsed = parseLiteralShellCommand(command);
  assert.ok(
    parsed &&
      (parsed.executable === 'node' || parsed.executable === process.execPath) &&
      path.isAbsolute(parsed.args[0] ?? '') &&
      Object.keys(parsed.env).every((name) => name === 'FEYNMAN_HOME'),
    'Expected a literal Node hook',
  );
  return spawnNode(parsed.args, { ...options, env: { ...options.env, ...parsed.env } });
}

export function normalizeSpawnResult(
  result: Readonly<SpawnSyncReturns<string>>,
): Readonly<{ status: number; stdout: string; stderr: string }> {
  return {
    status: result.status ?? 1,
    stdout: result.stdout || '',
    stderr: result.stderr || '',
  };
}

export function readRepoText(rel: string): string {
  return fs.readFileSync(path.join(REPO_ROOT, rel), 'utf8');
}

export function readRepoJson(rel: string): Record<string, unknown> {
  return parseJsonObject(readRepoText(rel));
}

export function lineAt(lines: readonly string[], index: number): string {
  const line = lines[index];
  if (line === undefined) throw new RangeError(`missing line ${String(index)}`);
  return line;
}

export function frameNode(top: string, inner: readonly string[], bottom: string): FrameNodeFull {
  return { kind: 'frame', top, inner, bottom, indent: '' };
}

export function withFrameIndent(node: FrameNodeFull, indent: string): FrameNodeFull {
  return { ...node, indent };
}

export function runFixInTempFile(t: TestContext, prefix: string, input: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const tmp = path.join(dir, 'input.md');
  fs.writeFileSync(tmp, input);
  const result = spawnSync(process.execPath, [LINT_BIN, '--fix', tmp], { encoding: 'utf8' });
  assert.equal(
    result.status,
    0,
    `expected exit 0, got ${String(result.status)}; stderr: ${result.stderr}`,
  );
  return fs.readFileSync(tmp, 'utf8');
}

export function assertNoRuleIssues(markdown: string, rule: string): void {
  const result = lint(markdown, { rules: [rule] });
  assert.deepEqual(
    result.issues.filter((entry) => entry.rule === rule),
    [],
  );
}

export function withSavedExitCode(run: () => void): void {
  const previous = process.exitCode;
  try {
    run();
  } finally {
    process.exitCode = previous;
  }
}

export function assertCommandAdapterContract(
  inherited: Readonly<{ status: number | null; stdout: string }>,
  unavailable: Readonly<{ status: number | null; stdout: string; stderr: string; error?: Error }>,
): void {
  assert.equal(inherited.status, 0);
  assert.equal(inherited.stdout, process.env.PATH ?? '');
  assert.equal(unavailable.status, null);
  assert.equal(unavailable.stdout, '');
  assert.equal(unavailable.stderr, '');
  assert.ok(unavailable.error instanceof Error);
}
