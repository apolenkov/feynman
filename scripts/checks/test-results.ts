// Verify the runner's machine-readable TAP totals in every package test lane.
import { spawnSync, type SpawnSyncReturns } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Floor measured from a complete fast lane; native has three registered cases.
const FAST_MINIMUM = 953;
const NATIVE_MINIMUM = 3;
const SUMMARY =
  /(?:^|\n)# tests (\d+)\n# suites \d+\n# pass (\d+)\n# fail (\d+)\n# cancelled (\d+)\n# skipped (\d+)\n# todo (\d+)\n# duration_ms [\d.]+\n?$/u;

function beforeCoverage(tap: string): string {
  const marker = '\n# start of coverage report\n';
  const start = tap.lastIndexOf(marker);
  return start >= 0 && tap.trimEnd().endsWith('# end of coverage report')
    ? tap.slice(0, start + 1)
    : tap;
}

export function assertTestSummary(tap: string, minimum: number): void {
  if (!Number.isSafeInteger(minimum) || minimum <= 0)
    throw new Error('Invalid expected test count');
  const match = SUMMARY.exec(beforeCoverage(tap));
  if (match === null) throw new Error('Missing final TAP test summary');
  const [, tests = '', passed = '', ...unacceptable] = match;
  const counts = [tests, passed, ...unacceptable].map(Number);
  if (counts.some((value) => !Number.isSafeInteger(value))) throw new Error('Invalid test totals');
  if (
    Number(tests) < minimum ||
    Number(passed) !== Number(tests) ||
    unacceptable.some((value) => Number(value) !== 0)
  ) {
    throw new Error(
      `Expected at least ${String(minimum)} passing tests and zero failures, skips, todo or cancellations; observed ${counts.join('/')}`,
    );
  }
}

function reporters(args: readonly string[], report: string): readonly string[] {
  const tap = ['--test-reporter=tap', `--test-reporter-destination=${report}`];
  return args.some((arg) => arg.startsWith('--test-reporter='))
    ? tap
    : [...tap, '--test-reporter=spec', '--test-reporter-destination=stdout'];
}

function requireSuccessfulRunner(result: Readonly<SpawnSyncReturns<Buffer>>): void {
  if (result.status !== 0 || result.error !== undefined || result.signal !== null) {
    throw new Error(
      `Test runner failed: ${result.error?.message ?? result.signal ?? String(result.status)}`,
    );
  }
}

function readReport(report: string, echo: boolean): string {
  const tap = fs.existsSync(report) ? fs.readFileSync(report, 'utf8') : '';
  if (echo) process.stdout.write(tap);
  return tap;
}

export function runTestGate(args: readonly string[], minimum: number, cwd = process.cwd()): number {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'feynman-test-report-'));
  try {
    if (minimum <= 0) throw new Error('Test count floor is not configured');
    const report = path.join(directory, 'results.tap');
    const result = spawnSync(process.execPath, [...reporters(args, report), ...args], {
      cwd,
      stdio: 'inherit',
      env: { ...process.env, NODE_TEST_CONTEXT: undefined },
    });
    const tap = readReport(report, args.includes('--test-reporter=lcov'));
    requireSuccessfulRunner(result);
    assertTestSummary(tap, minimum);
    return 0;
  } catch (error: unknown) {
    process.stderr.write(`test gate: ${error instanceof Error ? error.message : String(error)}\n`);
    return 1;
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

function laneMinimum(lane: string | undefined): number {
  if (lane === 'native') return NATIVE_MINIMUM;
  if (lane === 'fast') return FAST_MINIMUM;
  if (lane === 'coverage') return FAST_MINIMUM + NATIVE_MINIMUM;
  throw new Error('Expected fast, native or coverage test lane');
}

function main(args: readonly string[]): number {
  try {
    return runTestGate(args.slice(1), laneMinimum(args[0]));
  } catch (error: unknown) {
    process.stderr.write(`test gate: ${error instanceof Error ? error.message : String(error)}\n`);
    return 1;
  }
}

if (import.meta.main) process.exit(main(process.argv.slice(2)));
