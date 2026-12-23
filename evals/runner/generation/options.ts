import type { Arm } from '../comparison/call-plan.ts';

export interface CliArguments {
  readonly model: string;
  readonly outputDirectory: string;
  readonly development: boolean;
  readonly taskIds: readonly string[];
  readonly arms: readonly Arm[];
  readonly comparison?: boolean;
  readonly freezeFile?: string;
}

interface OptionalArguments {
  readonly development: boolean;
  readonly comparison: boolean;
  readonly taskIds: readonly string[];
  readonly arms: readonly Arm[];
  readonly freezeFile: string | null;
}

function parseArm(value: string): Arm {
  if (value === 'baseline' || value === 'native' || value === 'hook' || value === 'skill') {
    return value;
  }
  throw new Error(`Unknown arm: ${value}`);
}

export function validateFinalMode(
  development: boolean,
  sourceStatus: string,
  filters: Readonly<{ taskIds: readonly string[]; arms: readonly Arm[] }>,
): void {
  if (!development && sourceStatus.length > 0) {
    throw new Error('Final ASCII evaluation requires a clean source revision');
  }
  if (!development && (filters.taskIds.length > 0 || filters.arms.length > 0)) {
    throw new Error('Task and arm filters require explicit --development mode');
  }
}

export function validateArmSelection(comparison: boolean, arms: readonly Arm[]): void {
  if (comparison) {
    const invalid = arms.filter((arm) => arm !== 'baseline' && arm !== 'skill');
    if (invalid.length > 0) {
      throw new Error(
        `Comparison mode supports only baseline and skill arms: ${invalid.join(', ')}`,
      );
    }
    return;
  }
  if (arms.includes('skill')) {
    throw new Error('The skill arm is only available in comparison mode');
  }
}

function isValueOption(argument: string): boolean {
  return (
    argument === '--task-id' ||
    argument === '--tasks' ||
    argument === '--arm' ||
    argument === '--arms' ||
    argument === '--mode' ||
    argument === '--freeze'
  );
}

function isComparisonFlag(argument: string): boolean {
  return (
    argument === '--comparison' ||
    argument === '--comparison-mode' ||
    argument === '--paired-comparison'
  );
}

function comparisonFromMode(value: string): boolean {
  if (value === 'comparison' || value === 'paired-comparison') return true;
  if (value === 'standard' || value === 'default') return false;
  throw new Error(`Unknown mode: ${value}`);
}

function parseTaskIdValues(value: string): readonly string[] {
  const values = value.split(',').filter((taskId) => taskId.length > 0);
  if (values.length === 0) throw new Error('--tasks requires at least one task ID');
  return values;
}

function parseArmValues(value: string): readonly Arm[] {
  const values = value.split(',').filter((arm) => arm.length > 0);
  if (values.length === 0) throw new Error('--arms requires at least one arm');
  return values.map(parseArm);
}

function parseValueOption(
  argument: string,
  value: string,
  parsed: OptionalArguments,
): OptionalArguments | null {
  if (argument === '--task-id') {
    return { ...parsed, taskIds: [...parsed.taskIds, value] };
  }
  if (argument === '--arm') {
    return { ...parsed, arms: [...parsed.arms, parseArm(value)] };
  }
  if (argument === '--tasks') {
    return { ...parsed, taskIds: [...parsed.taskIds, ...parseTaskIdValues(value)] };
  }
  if (argument === '--arms') {
    return { ...parsed, arms: [...parsed.arms, ...parseArmValues(value)] };
  }
  if (argument === '--freeze') return { ...parsed, freezeFile: value };
  return null;
}

function parseFlagOption(argument: string, parsed: OptionalArguments): OptionalArguments | null {
  if (argument === '--development') return { ...parsed, development: true };
  if (isComparisonFlag(argument)) return { ...parsed, comparison: true };
  return null;
}

function parseRequiredValueOption(
  argument: string,
  value: string | undefined,
  parsed: OptionalArguments,
): OptionalArguments {
  if (value === undefined) throw new Error(`${argument} requires a value`);
  if (argument === '--mode') return { ...parsed, comparison: comparisonFromMode(value) };
  const next = parseValueOption(argument, value, parsed);
  if (next === null) throw new Error(`Unknown argument: ${argument}`);
  return next;
}

function parseOptionalArguments(
  args: readonly string[],
  initial: OptionalArguments,
): OptionalArguments {
  let parsed = initial;
  for (let index = 0; index < args.length;) {
    const argument = args[index] ?? '';
    const flagResult = parseFlagOption(argument, parsed);
    if (flagResult !== null) {
      parsed = flagResult;
      index += 1;
    } else if (isValueOption(argument)) {
      parsed = parseRequiredValueOption(argument, args[index + 1], parsed);
      index += 2;
    } else {
      throw new Error(`Unknown argument: ${argument}`);
    }
  }
  return parsed;
}

export function parseAsciiEvaluationArguments(args: readonly string[]): CliArguments {
  const [model, outputDirectory, ...rest] = args;
  if (model === undefined || outputDirectory === undefined || model.startsWith('-')) {
    throw new Error(
      'usage: node evals/runner/generation/evaluate-ascii.ts <model> <new-output-directory> [--development] [--comparison --freeze <freeze.json>] [--tasks ID,...] [--arms baseline,native,hook,skill]',
    );
  }
  const parsed = parseOptionalArguments(rest, {
    development: false,
    comparison: false,
    taskIds: [],
    arms: [],
    freezeFile: null,
  });
  validateArmSelection(parsed.comparison, parsed.arms);
  return {
    model,
    outputDirectory,
    development: parsed.development,
    taskIds: [...new Set(parsed.taskIds)],
    arms: [...new Set(parsed.arms)],
    ...(parsed.comparison ? { comparison: true } : {}),
    ...(parsed.freezeFile === null ? {} : { freezeFile: parsed.freezeFile }),
  };
}
