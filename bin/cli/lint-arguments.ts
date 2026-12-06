export const USAGE = `Usage: feynman-lint <file.md>...
       feynman-lint -          (read from stdin)
       feynman-lint --json <file>...
       feynman-lint --strict <file>...
       feynman-lint --fix <file>...
       feynman-lint --explain <file>...
       feynman-lint --help

Options:
  --json     Output issues as a JSON object (an array of objects for several files)
  --strict   Treat warnings as errors (exit 1 on any issue)
  --fix      Repair misaligned ASCII frames in-place; exit 0 on success
  --explain  Annotate each frame with token-cost breakdown (read-only)
  --help     Show this help message

Several files are checked in one run, in argument order; a file that cannot be
read is reported and the others are still checked.

Exit codes:
  0   No errors (or no issues in default mode)
  1   Lint failure in at least one file (errors found, or warnings in --strict mode)
  2   Usage error (bad arguments, file not found or not readable)
`;

interface LintArguments {
  readonly useJson: boolean;
  readonly useStrict: boolean;
  readonly useFix: boolean;
  readonly useExplain: boolean;
  readonly filePaths: readonly string[];
  readonly useStdin: boolean;
}

interface LintInputFiles {
  readonly kind: 'files';
  readonly paths: readonly string[];
}

interface LintInputStdin {
  readonly kind: 'stdin';
}

interface ParsedLintArguments {
  readonly kind: 'lint';
  readonly useJson: boolean;
  readonly useStrict: boolean;
  readonly useExplain: boolean;
  readonly input: LintInputFiles | LintInputStdin;
}

interface ParsedFixArguments {
  readonly kind: 'fix';
  readonly filePaths: readonly string[];
}

interface HelpArguments {
  readonly kind: 'help';
}

interface InvalidArguments {
  readonly kind: 'error';
  readonly message: string;
}

export type ArgumentParseResult =
  ParsedLintArguments | ParsedFixArguments | HelpArguments | InvalidArguments;

const DEFAULT_ARGUMENTS: LintArguments = {
  useJson: false,
  useStrict: false,
  useFix: false,
  useExplain: false,
  filePaths: [],
  useStdin: false,
};

type ScanResult = LintArguments | HelpArguments | InvalidArguments;

function isTerminal(result: ScanResult): result is HelpArguments | InvalidArguments {
  return 'kind' in result;
}

export function parseArguments(argv: readonly string[]): ArgumentParseResult {
  const scanned = argv.reduce<ScanResult>((current, arg) => {
    if (isTerminal(current)) return current;
    if (arg === '--json') return { ...current, useJson: true };
    if (arg === '--strict') return { ...current, useStrict: true };
    if (arg === '--fix') return { ...current, useFix: true };
    if (arg === '--explain') return { ...current, useExplain: true };
    if (arg === '--help') return { kind: 'help' };
    if (arg === '-') return { ...current, useStdin: true };
    if (arg.startsWith('-')) {
      return {
        kind: 'error',
        message: `feynman-lint: unknown flag '${arg}'\n${USAGE}`,
      };
    }
    return { ...current, filePaths: [...current.filePaths, arg] };
  }, DEFAULT_ARGUMENTS);

  if (isTerminal(scanned)) return scanned;
  if (scanned.filePaths.length === 0) {
    if (!scanned.useStdin) return { kind: 'error', message: USAGE };
    if (!scanned.useFix) {
      return {
        kind: 'lint',
        useJson: scanned.useJson,
        useStrict: scanned.useStrict,
        useExplain: scanned.useExplain,
        input: { kind: 'stdin' },
      };
    }
    return {
      kind: 'error',
      message: 'feynman-lint: --fix requires a file path (not stdin)\n',
    };
  }
  if (scanned.useFix && scanned.useStdin) {
    return {
      kind: 'error',
      message: 'feynman-lint: --fix requires a file path (not stdin)\n',
    };
  }
  if (scanned.useFix) return { kind: 'fix', filePaths: scanned.filePaths };
  return {
    kind: 'lint',
    useJson: scanned.useJson,
    useStrict: scanned.useStrict,
    useExplain: scanned.useExplain,
    input: scanned.useStdin ? { kind: 'stdin' } : { kind: 'files', paths: scanned.filePaths },
  };
}
