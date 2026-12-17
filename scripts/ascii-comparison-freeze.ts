#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { PROMPT_TEMPLATE } from './ascii-call-plan.ts';
import {
  COMPARISON_FREEZE_INPUTS,
  COMPARISON_FREEZE_SCHEMA,
  type ComparisonFreeze,
  type ExpectedFreezeModels,
  type FreezeOptions,
  isComparisonFreeze,
  parseFreezeOptions,
  validateFreezeOptions,
} from './ascii-comparison-freeze-schema.ts';
import { REASONING } from './ascii-evidence.ts';

export {
  COMPARISON_FREEZE_INPUTS,
  type ComparisonFreeze,
  type FreezeOptions,
} from './ascii-comparison-freeze-schema.ts';

export const COMPARISON_GENERATING_MODEL = 'gpt-5.6-luna';
export const COMPARISON_JUDGE_MODELS = Object.freeze({
  sonnet: 'claude-sonnet-5-5',
  codex: 'gpt-6.3-astra',
});

const EXPECTED_FREEZE_MODELS: ExpectedFreezeModels = Object.freeze({
  generatingModel: COMPARISON_GENERATING_MODEL,
  judgeModels: COMPARISON_JUDGE_MODELS,
});
const FREEZE_FILE_MODE = 0o444;

function sha256(value: string | Buffer): string {
  return createHash('sha256').update(value).digest('hex');
}

function defaultCommand(command: string, args: readonly string[], cwd: string): string {
  return execFileSync(command, [...args], { cwd, encoding: 'utf8' }).trim();
}

function hashInputs(root: string): Readonly<Record<string, string>> {
  return Object.fromEntries(
    COMPARISON_FREEZE_INPUTS.map((file) => {
      const absolute = path.join(root, file);
      if (!fs.existsSync(absolute)) throw new Error(`Missing freeze input: ${file}`);
      return [file, sha256(fs.readFileSync(absolute))];
    }),
  );
}

export function createComparisonFreeze(root: string, options: FreezeOptions): ComparisonFreeze {
  validateFreezeOptions(options, EXPECTED_FREEZE_MODELS);
  const command = options.command ?? defaultCommand;
  const status = command('git', ['status', '--porcelain=v1', '--untracked-files=all'], root);
  if (status !== '') throw new Error('Comparison freeze requires a clean source checkout');
  const head = command('git', ['rev-parse', 'HEAD'], root);
  const tree = command('git', ['rev-parse', 'HEAD^{tree}'], root);
  return {
    schemaVersion: COMPARISON_FREEZE_SCHEMA,
    codexJudgeEffort: 'medium',
    createdAt: (options.now ?? (() => new Date()))().toISOString(),
    source: { head, tree, clean: true },
    hashes: hashInputs(root),
    promptTemplate: { sha256: sha256(PROMPT_TEMPLATE), value: PROMPT_TEMPLATE },
    generatingModel: options.generatingModel,
    reasoning: REASONING,
    codexCli: options.codexCliVersion ?? command('codex', ['--version'], root),
    judgeModels: options.judgeModels,
    answerOrderSeed: options.answerOrderSeed,
  };
}

export function readComparisonFreeze(file: string): ComparisonFreeze {
  const parsed: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!isComparisonFreeze(parsed, EXPECTED_FREEZE_MODELS)) {
    throw new Error('Invalid or incomplete comparison freeze file');
  }
  const expectedKeys = COMPARISON_FREEZE_INPUTS.toSorted();
  const actualKeys = Object.keys(parsed.hashes).toSorted();
  if (JSON.stringify(expectedKeys) !== JSON.stringify(actualKeys)) {
    throw new Error('Comparison freeze has an incomplete or unexpected hash list');
  }
  if (
    Object.values(parsed.hashes).some(
      (digest) => typeof digest !== 'string' || !/^[a-f0-9]{64}$/u.test(digest),
    )
  ) {
    throw new Error('Comparison freeze contains an invalid SHA-256 digest');
  }
  return parsed;
}

function verifyFreezeCheckout(
  root: string,
  freeze: ComparisonFreeze,
  command: NonNullable<FreezeOptions['command']>,
): void {
  const currentStatus = command('git', ['status', '--porcelain=v1', '--untracked-files=all'], root);
  const currentHead = command('git', ['rev-parse', 'HEAD'], root);
  const currentTree = command('git', ['rev-parse', 'HEAD^{tree}'], root);
  if (
    currentStatus !== '' ||
    currentHead !== freeze.source.head ||
    currentTree !== freeze.source.tree
  ) {
    throw new Error('Source checkout differs from the clean frozen revision');
  }
  const currentHashes = hashInputs(root);
  const changed = Object.keys(freeze.hashes).filter(
    (file) => freeze.hashes[file] !== currentHashes[file],
  );
  if (changed.length > 0) throw new Error(`Frozen inputs changed: ${changed.join(', ')}`);
}

function verifyFreezeIdentities(freeze: ComparisonFreeze): void {
  if (
    freeze.promptTemplate.value !== PROMPT_TEMPLATE ||
    sha256(PROMPT_TEMPLATE) !== freeze.promptTemplate.sha256
  ) {
    throw new Error('Frozen prompt template changed');
  }
  if (
    freeze.generatingModel !== COMPARISON_GENERATING_MODEL ||
    freeze.judgeModels.sonnet !== COMPARISON_JUDGE_MODELS.sonnet ||
    freeze.judgeModels.codex !== COMPARISON_JUDGE_MODELS.codex
  ) {
    throw new Error('Frozen model identities or reasoning setting differ from the plan');
  }
}

export function verifyComparisonFreeze(
  root: string,
  freeze: ComparisonFreeze,
  ...extra: readonly [
    command?: FreezeOptions['command'],
    options?: Readonly<{ checkCodexCli?: boolean }>,
  ]
): void {
  const [command = defaultCommand, options = {}] = extra;
  verifyFreezeCheckout(root, freeze, command);
  verifyFreezeIdentities(freeze);
  if (
    options.checkCodexCli !== false &&
    command('codex', ['--version'], root) !== freeze.codexCli
  ) {
    throw new Error('Codex CLI version changed since freeze');
  }
}

export function writeComparisonFreeze(file: string, freeze: ComparisonFreeze): void {
  fs.writeFileSync(file, `${JSON.stringify(freeze, null, 2)}\n`, {
    flag: 'wx',
    mode: FREEZE_FILE_MODE,
  });
}

function runCreateAction(remaining: readonly string[]): void {
  const [root, file, ...options] = remaining;
  if (root === undefined || file === undefined) {
    throw new Error(
      'usage: create <repo-root> <freeze.json> --generating-model ID --sonnet-judge ID --codex-judge ID --seed VALUE',
    );
  }
  writeComparisonFreeze(file, createComparisonFreeze(root, parseFreezeOptions(options)));
  process.stdout.write(`Comparison freeze written: ${file}\n`);
}

function runVerifyAction(remaining: readonly string[]): void {
  const [root, file] = remaining;
  if (root === undefined || file === undefined || remaining.length !== 2) {
    throw new Error('usage: verify <repo-root> <freeze.json>');
  }
  verifyComparisonFreeze(root, readComparisonFreeze(file));
  process.stdout.write('Comparison freeze verified\n');
}

function dispatchFreezeAction(args: readonly string[]): void {
  const [action, ...remaining] = args;
  if (action === 'create') {
    runCreateAction(remaining);
    return;
  }
  if (action === 'verify') {
    runVerifyAction(remaining);
    return;
  }
  throw new Error('usage: create|verify ...');
}

function freezeCliMain(argv: readonly string[]): void {
  try {
    dispatchFreezeAction(argv);
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  }
}

if (import.meta.main) freezeCliMain(process.argv.slice(2));
