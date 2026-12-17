#!/usr/bin/env node
// Apply or remove the highlight convention in rules/feynman-contract.md.

import fs from 'node:fs';
import path from 'node:path';

import { atomicWrite } from '../bin/adapters/fs.ts';
import {
  runWithExitCode,
  type ScriptCommandResult,
  spawnScriptCommand,
} from './command-helpers.ts';

const DEFAULT_ROOT = path.resolve(import.meta.dirname, '..');
const RULES_RELATIVE_PATH = path.join('rules', 'feynman-contract.md');
const BUDGET = 4480;
const MARKER_LINE = '**bold** keys; ▲▼ priority; ✓✗ status.';

export interface HighlightOptions {
  readonly dryRun: boolean;
  readonly operation: 'apply' | 'revert';
}

export interface HighlightResult {
  readonly text: string;
  readonly added: number;
  readonly note: string;
}

export interface HighlightEnvironment {
  readonly root: string;
  readonly readFile: (filePath: string) => string;
  readonly writeFile: (filePath: string, contents: string) => void;
  readonly runTests: () => void;
  readonly log: (message: string) => void;
}

export type HighlightCommandResult = ScriptCommandResult;

export type HighlightTestRunner = (root: string) => HighlightCommandResult;

export function parseHighlightArguments(argv: readonly string[]): HighlightOptions {
  const unknownOption = argv.find(
    (arg) => arg.startsWith('-') && arg !== '--dry-run' && arg !== '--revert',
  );
  if (unknownOption !== undefined) throw new Error(`unknown option: ${unknownOption}`);
  return {
    dryRun: argv.includes('--dry-run'),
    operation: argv.includes('--revert') ? 'revert' : 'apply',
  };
}

export function applyHighlight(text: string): HighlightResult {
  if (text.includes(MARKER_LINE)) {
    return { text, added: 0, note: 'marker line already present — no change' };
  }
  const contractCount = Array.from(text.matchAll(/<\/contract>/g)).length;
  return {
    text: text.replace(/<\/contract>/g, `${MARKER_LINE}\n</contract>`),
    added: contractCount,
    note: `added marker to ${String(contractCount)} <contract> blocks`,
  };
}

export function revertHighlight(text: string): HighlightResult {
  const escaped = MARKER_LINE.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const markerPattern = new RegExp(`${escaped}\\n`, 'g');
  const removed = Array.from(text.matchAll(markerPattern)).length;
  return {
    text: text.replace(markerPattern, ''),
    added: -removed,
    note: `removed ${String(removed)} marker lines`,
  };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

interface BudgetCheck {
  readonly text: string;
  readonly label: string;
  readonly log: (message: string) => void;
  readonly allowOversized?: boolean;
}

function checkBudget({ text, label, log, allowOversized = false }: BudgetCheck): void {
  const size = Buffer.byteLength(text, 'utf8');
  log(
    `  ${label}: ${String(size)} bytes (budget ≤${String(BUDGET)}, slack ${String(BUDGET - size)})`,
  );
  if (!allowOversized && size > BUDGET) {
    throw new Error(`size ${String(size)} exceeds budget ${String(BUDGET)} — refusing to write`);
  }
}

function dryRunMessage(result: HighlightResult, operation: HighlightOptions['operation']): string {
  const sign = result.added > 0 ? '+' : '';
  const action = operation === 'revert' ? 'would be removed' : 'would be added';
  return `  dry-run — not writing. ${sign}${String(result.added)} marker line(s) ${action}.`;
}

function writeAndTestRules(
  rulesPath: string,
  original: string,
  context: Readonly<{ nextText: string; environment: HighlightEnvironment }>,
): void {
  const { nextText, environment } = context;
  environment.writeFile(rulesPath, nextText);
  environment.log(`  wrote ${rulesPath}`);
  try {
    environment.runTests();
  } catch (testError) {
    restoreRulesOrThrow(rulesPath, original, { environment, testError });
    throw testError;
  }
  environment.log('  npm test: pass');
}

function restoreRulesOrThrow(
  rulesPath: string,
  original: string,
  context: Readonly<{ environment: HighlightEnvironment; testError: unknown }>,
): void {
  try {
    context.environment.writeFile(rulesPath, original);
  } catch (restoreError) {
    throw new Error(
      `${errorMessage(context.testError)}; failed to restore ${rulesPath}: ${errorMessage(restoreError)}`,
      { cause: restoreError },
    );
  }
}

export function executeHighlight(
  options: HighlightOptions,
  environment: HighlightEnvironment,
): void {
  const rulesPath = path.join(environment.root, RULES_RELATIVE_PATH);
  const original = environment.readFile(rulesPath);
  const reverted = options.operation === 'revert' ? revertHighlight(original) : null;
  const allowOversized = reverted !== null && reverted.text !== original;
  checkBudget({ text: original, label: 'before', log: environment.log, allowOversized });
  const result = reverted ?? applyHighlight(original);
  environment.log(`  ${result.note}`);

  if (result.text === original) {
    environment.log('no changes needed');
    return;
  }
  checkBudget({ text: result.text, label: 'after', log: environment.log });
  if (options.dryRun) {
    environment.log(dryRunMessage(result, options.operation));
    return;
  }
  writeAndTestRules(rulesPath, original, { nextText: result.text, environment });
}

export function runSystemTestCommand(
  command: string,
  args: readonly string[],
  root: string,
): HighlightCommandResult {
  return spawnScriptCommand(command, args, { cwd: root, encoding: 'utf8' });
}

function systemTestRunner(root: string): HighlightCommandResult {
  return runSystemTestCommand('npm', ['test', '--silent'], root);
}

function processFailure(result: HighlightCommandResult): string | null {
  if (result.error !== undefined) return result.error.message;
  if (result.signal !== null) return `terminated by signal ${result.signal}`;
  if (result.status !== 0) return `exit ${String(result.status ?? 'unavailable')}`;
  return null;
}

export function createHighlightEnvironment(
  root: string,
  testRunner: HighlightTestRunner = systemTestRunner,
): HighlightEnvironment {
  return {
    root,
    readFile: (filePath) => fs.readFileSync(filePath, 'utf8'),
    writeFile: (filePath, contents) => {
      atomicWrite(filePath, contents);
    },
    runTests: () => {
      const result = testRunner(root);
      const failure = processFailure(result);
      if (failure !== null) {
        process.stderr.write(result.stderr || result.stdout || '');
        throw new Error(`npm test failed after edit — reverting (${failure})`);
      }
    },
    log: (message) => {
      console.log(message);
    },
  };
}

export function highlightExitCode(
  argv: readonly string[] = process.argv.slice(2),
  environment: HighlightEnvironment = createHighlightEnvironment(DEFAULT_ROOT),
): number {
  return runWithExitCode(() => {
    executeHighlight(parseHighlightArguments(argv), environment);
  });
}

export function highlightMain(
  argv: readonly string[] = process.argv.slice(2),
  environment: HighlightEnvironment = createHighlightEnvironment(DEFAULT_ROOT),
): void {
  process.exitCode = highlightExitCode(argv, environment);
}

if (import.meta.main) highlightMain();
