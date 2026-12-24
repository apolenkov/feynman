import { isRecord } from '../../../scripts/lib/is-record.ts';
import { REASONING } from '../generation/evidence.ts';

export const COMPARISON_FREEZE_SCHEMA = 3;

const PLAN = 'evals/paired-comparison-plan.md';
const JUDGE_INSTRUCTIONS = 'evals/comparison-judge-instructions.md';
const REQUIRED_FREEZE_OPTIONS = 4;

export const COMPARISON_FREEZE_INPUTS = [
  PLAN,
  JUDGE_INSTRUCTIONS,
  'plugins/feynman/skills/feynman/SKILL.md',
  'evals/README.md',
  'evals/unseen-tasks/loom-ferry-orchard-ceremony.json',
  'evals/unseen-tasks/kiln-archive-regatta-cellar.json',
  'evals/unseen-tasks/choir-canopy-pavilion-quay.json',
  'evals/ascii-transformation/flows-states-containment.json',
  'evals/ascii-transformation/dependencies-messages-inheritance.json',
  'evals/evals.json',
  'README.md',
  'bin/adapters/codex-config.ts',
  'bin/adapters/fs.ts',
  'bin/adapters/state-store.ts',
  'lib/state/index.ts',
  'lib/state/model.ts',
  'lib/state/rules.ts',
  'lib/lint/width.ts',
  'evals/runner/comparison/call-plan.ts',
  'evals/runner/comparison/fixtures.ts',
  'evals/runner/comparison/freeze-schema.ts',
  'evals/runner/comparison/freeze.ts',
  'evals/runner/comparison/plan.ts',
  'evals/runner/delivery/app-server-io.ts',
  'evals/runner/delivery/app-server.ts',
  'evals/runner/delivery/delivery.ts',
  'evals/runner/delivery/hook.ts',
  'evals/runner/delivery/setup.ts',
  'evals/runner/delivery/snapshots.ts',
  'evals/runner/evaluate.ts',
  'evals/runner/evaluation-tasks.ts',
  'evals/runner/generation/evaluate-ascii-helpers.ts',
  'evals/runner/generation/evaluate-ascii.ts',
  'evals/runner/generation/evidence-manifest.ts',
  'evals/runner/generation/evidence.ts',
  'evals/runner/generation/execution-verify.ts',
  'evals/runner/generation/execution.ts',
  'evals/runner/generation/options.ts',
  'evals/runner/judge/cli.ts',
  'evals/runner/judge/core.ts',
  'evals/runner/judge/packets.ts',
  'evals/runner/judge/results.ts',
  'evals/runner/judge/width.ts',
  'scripts/lib/cleanup-error.ts',
  'scripts/lib/command-helpers.ts',
  'scripts/lib/is-record.ts',
] as const;

export interface ExpectedFreezeModels {
  readonly generatingModel: string;
  readonly judgeModels: Readonly<{ sonnet: string; codex: string }>;
}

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

function validateJudgeModels(options: FreezeOptions, expected: ExpectedFreezeModels): void {
  const { sonnet, codex } = options.judgeModels;
  if (sonnet.trim() === '' || codex.trim() === '') {
    throw new Error('Both exact judge model identifiers are required');
  }
  if (sonnet === options.generatingModel) {
    throw new Error('The Sonnet judge must not use the generating model');
  }
  if (codex === options.generatingModel) {
    throw new Error('The Codex judge must not use the generating model');
  }
  if (sonnet !== expected.judgeModels.sonnet || codex !== expected.judgeModels.codex) {
    throw new Error('Judge model identifiers must match the frozen plan');
  }
}

export function validateFreezeOptions(
  options: FreezeOptions,
  expected: ExpectedFreezeModels,
): void {
  if (options.generatingModel !== expected.generatingModel) {
    throw new Error(`Generating model must match the frozen plan: ${expected.generatingModel}`);
  }
  validateJudgeModels(options, expected);
  if (options.answerOrderSeed.trim() === '') throw new Error('Answer-order seed is required');
}

function isValidFreezeSource(source: unknown, promptTemplate: unknown): boolean {
  return (
    isRecord(source) &&
    typeof source.head === 'string' &&
    typeof source.tree === 'string' &&
    source.clean === true &&
    isRecord(promptTemplate) &&
    typeof promptTemplate.value === 'string' &&
    typeof promptTemplate.sha256 === 'string'
  );
}

function isValidFreezeModels(
  value: Record<string, unknown>,
  expected: ExpectedFreezeModels,
): boolean {
  const judgeModels = value.judgeModels;
  return (
    value.generatingModel === expected.generatingModel &&
    value.reasoning === REASONING &&
    typeof value.codexCli === 'string' &&
    value.codexCli.trim() !== '' &&
    value.codexJudgeEffort === 'medium' &&
    isRecord(judgeModels) &&
    judgeModels.sonnet === expected.judgeModels.sonnet &&
    judgeModels.codex === expected.judgeModels.codex
  );
}

export function isComparisonFreeze(
  value: unknown,
  expected: ExpectedFreezeModels,
): value is ComparisonFreeze {
  return (
    isRecord(value) &&
    value.schemaVersion === COMPARISON_FREEZE_SCHEMA &&
    typeof value.createdAt === 'string' &&
    isRecord(value.hashes) &&
    isValidFreezeSource(value.source, value.promptTemplate) &&
    isValidFreezeModels(value, expected) &&
    typeof value.answerOrderSeed === 'string' &&
    value.answerOrderSeed.trim() !== ''
  );
}

const OPTION_PAIR_SIZE = 2;

function parseOptionPairs(args: readonly string[]): readonly (readonly [string, string])[] {
  return Array.from({ length: Math.ceil(args.length / OPTION_PAIR_SIZE) }, (_, pairIndex) => {
    const index = pairIndex * OPTION_PAIR_SIZE;
    const key = args[index];
    const value = args[index + 1];
    if (key === undefined || value === undefined || !key.startsWith('--')) {
      throw new Error('Expected option and value pairs for generating model, judges and seed');
    }
    return [key, value] as const;
  });
}

export function parseFreezeOptions(args: readonly string[]): FreezeOptions {
  const entries = parseOptionPairs(args);
  const values = Object.fromEntries(entries);
  if (
    entries.length !== REQUIRED_FREEZE_OPTIONS ||
    Object.keys(values).length !== REQUIRED_FREEZE_OPTIONS
  ) {
    throw new Error(
      'Required unique options: --generating-model ID --sonnet-judge ID --codex-judge ID --seed VALUE',
    );
  }
  const [generatingModel, sonnet, codex, seed] = [
    values['--generating-model'],
    values['--sonnet-judge'],
    values['--codex-judge'],
    values['--seed'],
  ];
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
