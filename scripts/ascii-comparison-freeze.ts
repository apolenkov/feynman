#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { PROMPT_TEMPLATE } from './ascii-call-plan.ts';
import { REASONING } from './ascii-evidence.ts';

const COMPARISON_FREEZE_SCHEMA = 3;
export const COMPARISON_GENERATING_MODEL = 'gpt-5.6-luna';
export const COMPARISON_JUDGE_MODELS = Object.freeze({
  sonnet: 'claude-sonnet-5-5',
  codex: 'gpt-6.3-astra',
});
const PLAN = 'evals/paired-comparison-plan.md';
const JUDGE_INSTRUCTIONS = 'evals/comparison-judge-instructions.md';
export const COMPARISON_FREEZE_INPUTS = [
  PLAN,
  JUDGE_INSTRUCTIONS,
  'plugins/feynman/skills/feynman/SKILL.md',
  'evals/README.md',
  'evals/unseen-tasks/U01-U04.json',
  'evals/unseen-tasks/U05-U08.json',
  'evals/unseen-tasks/U09-U12.json',
  'evals/ascii-transformation/A01-A07.json',
  'evals/ascii-transformation/A08-A14.json',
  'evals/evals.json',
  'README.md',
  'lib/state/index.ts',
  'lib/state/model.ts',
  'lib/state/rules.ts',
  'lib/lint/width.ts',
  'scripts/ascii-app-server.ts',
  'scripts/ascii-call-plan.ts',
  'scripts/ascii-comparison-plan.ts',
  'scripts/ascii-comparison-freeze.ts',
  'scripts/ascii-judge.ts',
  'scripts/ascii-judge-core.ts',
  'scripts/ascii-judge-packets.ts',
  'scripts/ascii-judge-results.ts',
  'scripts/ascii-delivery-snapshots.ts',
  'scripts/ascii-delivery.ts',
  'scripts/ascii-evidence.ts',
  'scripts/ascii-execution.ts',
  'scripts/ascii-evaluation-options.ts',
  'scripts/ascii-width.ts',
  'scripts/cleanup-error.ts',
  'scripts/eval-fixtures.ts',
  'scripts/evaluate-ascii.ts',
  'scripts/evaluate.ts',
  'scripts/evaluation-tasks.ts',
] as const;

export interface ComparisonFreeze {
  readonly schemaVersion: typeof COMPARISON_FREEZE_SCHEMA;
  readonly codexJudgeEffort: 'medium';
  readonly createdAt: string;
  readonly source: Readonly<{ head: string; tree: string; clean: true }>;
  readonly hashes: Readonly<Record<string, string>>;
  readonly promptTemplate: Readonly<{ sha256: string; value: string }>;
  readonly generatingModel: string;
  readonly reasoning: typeof REASONING;
  readonly codexCli: string;
  readonly judgeModels: Readonly<{ sonnet: string; codex: string }>;
  readonly answerOrderSeed: string;
}

export interface FreezeOptions {
  readonly generatingModel: string;
  readonly judgeModels: Readonly<{ sonnet: string; codex: string }>;
  readonly answerOrderSeed: string;
  readonly codexCliVersion?: string;
  readonly now?: () => Date;
  readonly command?: (command: string, args: readonly string[], cwd: string) => string;
}

function sha256(value: string | Buffer): string {
  // eslint-disable-next-line feynman/no-local-mutation -- Hash.update is the standard streaming hash API and does not mutate caller-owned data.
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
  if (options.generatingModel !== COMPARISON_GENERATING_MODEL) {
    throw new Error(`Generating model must match the frozen plan: ${COMPARISON_GENERATING_MODEL}`);
  }
  if (options.judgeModels.sonnet.trim() === '' || options.judgeModels.codex.trim() === '') {
    throw new Error('Both exact judge model identifiers are required');
  }
  if (options.judgeModels.sonnet === options.generatingModel) {
    throw new Error('The Sonnet judge must not use the generating model');
  }
  if (options.judgeModels.codex === options.generatingModel) {
    throw new Error('The Codex judge must not use the generating model');
  }
  if (options.answerOrderSeed.trim() === '') throw new Error('Answer-order seed is required');
  if (
    options.judgeModels.sonnet !== COMPARISON_JUDGE_MODELS.sonnet ||
    options.judgeModels.codex !== COMPARISON_JUDGE_MODELS.codex
  ) {
    throw new Error('Judge model identifiers must match the frozen plan');
  }
  const command = options.command ?? defaultCommand;
  const status = command('git', ['status', '--porcelain=v1', '--untracked-files=all'], root);
  if (status !== '') throw new Error('Comparison freeze requires a clean source checkout');
  const head = command('git', ['rev-parse', 'HEAD'], root);
  const tree = command('git', ['rev-parse', 'HEAD^{tree}'], root);
  const hashes = hashInputs(root);
  return {
    schemaVersion: COMPARISON_FREEZE_SCHEMA,
    codexJudgeEffort: 'medium',
    createdAt: (options.now ?? (() => new Date()))().toISOString(),
    source: { head, tree, clean: true },
    hashes,
    promptTemplate: { sha256: sha256(PROMPT_TEMPLATE), value: PROMPT_TEMPLATE },
    generatingModel: options.generatingModel,
    reasoning: REASONING,
    codexCli: options.codexCliVersion ?? command('codex', ['--version'], root),
    judgeModels: options.judgeModels,
    answerOrderSeed: options.answerOrderSeed,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isComparisonFreeze(value: unknown): value is ComparisonFreeze {
  if (!isRecord(value) || value['schemaVersion'] !== COMPARISON_FREEZE_SCHEMA) return false;
  const source = value['source'];
  const hashes = value['hashes'];
  const promptTemplate = value['promptTemplate'];
  const judgeModels = value['judgeModels'];
  return (
    typeof value['createdAt'] === 'string' &&
    isRecord(source) &&
    typeof source['head'] === 'string' &&
    typeof source['tree'] === 'string' &&
    source['clean'] === true &&
    isRecord(hashes) &&
    isRecord(promptTemplate) &&
    typeof promptTemplate['value'] === 'string' &&
    typeof promptTemplate['sha256'] === 'string' &&
    typeof value['generatingModel'] === 'string' &&
    value['reasoning'] === REASONING &&
    typeof value['codexCli'] === 'string' &&
    value['codexCli'].trim() !== '' &&
    value['codexJudgeEffort'] === 'medium' &&
    isRecord(judgeModels) &&
    judgeModels['sonnet'] === COMPARISON_JUDGE_MODELS.sonnet &&
    judgeModels['codex'] === COMPARISON_JUDGE_MODELS.codex &&
    value['generatingModel'] === COMPARISON_GENERATING_MODEL &&
    typeof value['answerOrderSeed'] === 'string' &&
    value['answerOrderSeed'].trim() !== ''
  );
}

export function readComparisonFreeze(file: string): ComparisonFreeze {
  const parsed: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!isComparisonFreeze(parsed)) throw new Error('Invalid or incomplete comparison freeze file');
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

export function verifyComparisonFreeze(
  root: string,
  freeze: ComparisonFreeze,
  command: FreezeOptions['command'] = defaultCommand,
  options: Readonly<{ checkCodexCli?: boolean }> = {},
): void {
  const currentStatus = command('git', ['status', '--porcelain=v1', '--untracked-files=all'], root);
  const currentHead = command('git', ['rev-parse', 'HEAD'], root);
  const currentTree = command('git', ['rev-parse', 'HEAD^{tree}'], root);
  const currentHashes = hashInputs(root);
  const changed = Object.keys(freeze.hashes).filter(
    (file) => freeze.hashes[file] !== currentHashes[file],
  );
  if (
    currentStatus !== '' ||
    currentHead !== freeze.source.head ||
    currentTree !== freeze.source.tree
  ) {
    throw new Error('Source checkout differs from the clean frozen revision');
  }
  if (changed.length > 0) throw new Error(`Frozen inputs changed: ${changed.join(', ')}`);
  if (
    freeze.promptTemplate.value !== PROMPT_TEMPLATE ||
    sha256(PROMPT_TEMPLATE) !== freeze.promptTemplate.sha256
  ) {
    throw new Error('Frozen prompt template changed');
  }
  if (options.checkCodexCli !== false) {
    const currentCodex = command('codex', ['--version'], root);
    if (currentCodex !== freeze.codexCli) {
      throw new Error('Codex CLI version changed since freeze');
    }
  }
  if (
    freeze.generatingModel !== COMPARISON_GENERATING_MODEL ||
    freeze.judgeModels.sonnet !== COMPARISON_JUDGE_MODELS.sonnet ||
    freeze.judgeModels.codex !== COMPARISON_JUDGE_MODELS.codex
  ) {
    throw new Error('Frozen model identities or reasoning setting differ from the plan');
  }
}

export function writeComparisonFreeze(file: string, freeze: ComparisonFreeze): void {
  fs.writeFileSync(file, `${JSON.stringify(freeze, null, 2)}\n`, { flag: 'wx', mode: 0o444 });
}

function parseOptions(args: readonly string[]): FreezeOptions {
  const parsePairs = (remaining: readonly string[]): readonly (readonly [string, string])[] => {
    const [key, value, ...rest] = remaining;
    if (key === undefined && value === undefined) return [];
    if (key === undefined || value === undefined || !key.startsWith('--')) {
      throw new Error('Expected option and value pairs for generating model, judges and seed');
    }
    return [[key, value], ...parsePairs(rest)];
  };
  const entries = parsePairs(args);
  const values = Object.fromEntries(entries);
  if (entries.length !== 4 || Object.keys(values).length !== 4) {
    throw new Error(
      'Required unique options: --generating-model ID --sonnet-judge ID --codex-judge ID --seed VALUE',
    );
  }
  const generatingModel = values['--generating-model'];
  const sonnet = values['--sonnet-judge'];
  const codex = values['--codex-judge'];
  const seed = values['--seed'];
  if (
    generatingModel === undefined ||
    sonnet === undefined ||
    codex === undefined ||
    seed === undefined
  ) {
    throw new Error(
      'Required options: --generating-model ID --sonnet-judge ID --codex-judge ID --seed VALUE',
    );
  }
  return { generatingModel, judgeModels: { sonnet, codex }, answerOrderSeed: seed };
}

function main(args: readonly string[]): void {
  const [action, ...remaining] = args;
  if (action === 'create') {
    const [root, file, ...options] = remaining;
    if (root === undefined || file === undefined)
      throw new Error(
        'usage: create <repo-root> <freeze.json> --generating-model ID --sonnet-judge ID --codex-judge ID --seed VALUE',
      );
    const freeze = createComparisonFreeze(root, parseOptions(options));
    writeComparisonFreeze(file, freeze);
    process.stdout.write(`Comparison freeze written: ${file}\n`);
    return;
  }
  if (action === 'verify') {
    const [root, file] = remaining;
    if (root === undefined || file === undefined || remaining.length !== 2)
      throw new Error('usage: verify <repo-root> <freeze.json>');
    verifyComparisonFreeze(root, readComparisonFreeze(file));
    process.stdout.write('Comparison freeze verified\n');
    return;
  }
  throw new Error('usage: create|verify ...');
}

if (import.meta.main) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    // eslint-disable-next-line feynman/no-local-mutation, no-restricted-syntax -- Preserve standard CLI failure status.
    process.exitCode = 1;
  }
}
