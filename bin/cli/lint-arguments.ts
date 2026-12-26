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
  --fix      Repair misaligned ASCII frames in-place; rewrites only .md and
             .markdown files, every other file keeps its bytes; exit 0 on success
  --explain  Annotate each frame with token-cost breakdown (read-only)
  --help     Show this help message

Several files are checked in one run, in argument order; a file that cannot be
read is reported and the others are still checked. Do not mix stdin with files.
--fix cannot be combined with --json, --strict or --explain.

Exit codes:
  0   No errors (or no issues in default mode)
  1   Lint failure in at least one file (errors found, or warnings in --strict mode)
  2   Usage error, file read or write failure, or unsafe --fix (file unchanged)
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

const FLAG_UPDATES = new Map<string, Readonly<Partial<LintArguments>>>([
  ['--json', { useJson: true }],
  ['--strict', { useStrict: true }],
  ['--fix', { useFix: true }],
  ['--explain', { useExplain: true }],
  ['-', { useStdin: true }],
]);

const FIX_STDIN_ERROR: InvalidArguments = {
  kind: 'error',
  message: 'feynman-lint: --fix requires a file path (not stdin)\n',
};

function scanArgument(current: ScanResult, arg: string): ScanResult {
  if (isTerminal(current)) return current;
  if (arg === '--help') return { kind: 'help' };
  const flagUpdate = FLAG_UPDATES.get(arg);
  if (flagUpdate !== undefined) return { ...current, ...flagUpdate };
  if (arg.startsWith('-')) {
    return { kind: 'error', message: `feynman-lint: unknown flag '${arg}'\n${USAGE}` };
  }
  return { ...current, filePaths: [...current.filePaths, arg] };
}

function finalizeFixArguments(scanned: LintArguments): ArgumentParseResult {
  if (scanned.useStdin) return FIX_STDIN_ERROR;
  if (scanned.useJson || scanned.useStrict || scanned.useExplain) {
    return {
      kind: 'error',
      message: 'feynman-lint: --fix cannot be combined with --json, --strict or --explain\n',
    };
  }
  return { kind: 'fix', filePaths: scanned.filePaths };
}

function toLintResult(scanned: LintArguments): ParsedLintArguments {
  return {
    kind: 'lint',
    useJson: scanned.useJson,
    useStrict: scanned.useStrict,
    useExplain: scanned.useExplain,
    input: scanned.useStdin ? { kind: 'stdin' } : { kind: 'files', paths: scanned.filePaths },
  };
}

function finalizeLintArguments(scanned: LintArguments): ArgumentParseResult {
  if (scanned.filePaths.length === 0 && !scanned.useStdin) {
    return { kind: 'error', message: USAGE };
  }
  if (scanned.useFix) return finalizeFixArguments(scanned);
  if (scanned.useStdin && scanned.filePaths.length > 0) {
    return { kind: 'error', message: 'feynman-lint: stdin cannot be combined with file paths\n' };
  }
  return toLintResult(scanned);
}

export function parseArguments(argv: readonly string[]): ArgumentParseResult {
  const scanned = argv.reduce<ScanResult>(scanArgument, DEFAULT_ARGUMENTS);
  return isTerminal(scanned) ? scanned : finalizeLintArguments(scanned);
}
