#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

import { autofix } from '../lib/lint/autofix.ts';
import { iterateFrames } from '../lib/lint/frames.ts';
import { format, lint } from '../lib/lint/index.ts';
import { estimateFrameCost, type FrameCost } from '../lib/lint/rules.ts';
import { atomicWrite } from './adapters/fs.ts';
import { parseArguments, USAGE } from './cli/lint-arguments.ts';
export type { ArgumentParseResult } from './cli/lint-arguments.ts';
export { parseArguments } from './cli/lint-arguments.ts';

interface ExplainEntry {
  readonly line: number;
  readonly cost: FrameCost;
}

interface LintOptions {
  readonly useJson: boolean;
  readonly useStrict: boolean;
  readonly useExplain: boolean;
}

// One checked input: the exit status it earns and everything it prints.
interface LintReport {
  readonly status: 0 | 1;
  readonly json: object;
  readonly stdout: string;
  readonly stderr: string;
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

type TextFileRead =
  | { readonly kind: 'contents'; readonly text: string }
  | { readonly kind: 'error'; readonly message: string };

function readTextFile(filePath: string): TextFileRead {
  try {
    return { kind: 'contents', text: fs.readFileSync(filePath, 'utf8') };
  } catch (error) {
    return { kind: 'error', message: getErrorMessage(error) };
  }
}

/* eslint-disable feynman/no-local-mutation -- Invocation-owned stream buffer accumulates stdin
   until end and never aliases caller data. Test: tests/commands-coverage.test.ts. */
function readStdin(onEnd: (contents: string) => void): void {
  let inputBuffer = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (chunk: string) => {
    inputBuffer += chunk;
  });
  process.stdin.on('end', () => {
    onEnd(inputBuffer);
  });
}
/* eslint-enable feynman/no-local-mutation */

function explainFrames(text: string): ExplainEntry[] {
  if (!text.includes('┌')) return [];
  const lines = text.split('\n');
  return Array.from(iterateFrames(lines))
    .filter(({ closeLi }) => closeLi >= 0)
    .map(({ topLi, closeLi, inner }) => ({
      line: topLi + 1,
      cost: estimateFrameCost({
        top: lines[topLi] ?? '',
        inner,
        bottom: lines[closeLi] ?? '',
      }),
    }));
}

function explainText(displayName: string, explain: readonly ExplainEntry[]): string {
  if (explain.length === 0) return '';
  const lines = explain.map(
    (e) =>
      `${displayName}:${e.line}: explain: framing block: ~${e.cost.framing_chars} chars (border: ${e.cost.border_chars}, padding: ${e.cost.padding_chars}, content: ${e.cost.content_chars})\n` +
      `${displayName}:${e.line}: explain: equivalent dot-leader: ~${e.cost.dotleader_equivalent} chars\n` +
      `${displayName}:${e.line}: explain: saving: -${e.cost.saving} chars`,
  );
  return lines.join('\n') + '\n';
}

function summaryText(displayName: string, issues: ReturnType<typeof lint>['issues']): string {
  const errCount = issues.filter((i) => i.severity === 'error').length;
  const warnCount = issues.filter((i) => i.severity === 'warn').length;
  const parts = [
    errCount > 0 ? `${errCount} error${errCount !== 1 ? 's' : ''}` : null,
    warnCount > 0 ? `${warnCount} warning${warnCount !== 1 ? 's' : ''}` : null,
  ].filter((part): part is string => part !== null);
  return `${displayName}: ${parts.join(', ')}\n`;
}

function lintReport(markdown: string, displayName: string, options: LintOptions): LintReport {
  const result = lint(markdown);
  const { issues } = result;
  const explain = options.useExplain ? explainFrames(markdown) : null;
  const failed = options.useStrict ? issues.length > 0 : !result.passed;
  const status = failed ? 1 : 0;
  const json = {
    file: displayName,
    passed: !failed,
    issues,
    ...(explain === null ? {} : { explain }),
  };
  if (options.useJson) return { status, json, stdout: '', stderr: '' };

  // gcc mode
  const output = format(issues, 'gcc', displayName, process.stdout.isTTY);
  return {
    status,
    json,
    stdout: explainText(displayName, explain ?? []) + (output ? output + '\n' : ''),
    stderr: failed ? summaryText(displayName, issues) : '',
  };
}

function printReports(reports: readonly LintReport[], options: LintOptions, single: boolean): void {
  if (options.useJson) {
    // A single file keeps the one-object output; several files print an array of those objects.
    const [only] = reports;
    if (single && only !== undefined) {
      process.stdout.write(JSON.stringify(only.json, null, 2) + '\n');
    } else if (!single) {
      process.stdout.write(
        JSON.stringify(
          reports.map(({ json }) => json),
          null,
          2,
        ) + '\n',
      );
    }
    return;
  }
  for (const { stdout, stderr } of reports) {
    if (stdout !== '') process.stdout.write(stdout);
    if (stderr !== '') process.stderr.write(stderr);
  }
}

function lintFile(filePath: string, options: LintOptions): LintReport | null {
  const absPath = path.resolve(filePath);
  if (!fs.existsSync(absPath)) {
    process.stderr.write(`feynman-lint: file not found: ${filePath}\n`);
    return null;
  }
  const read = readTextFile(absPath);
  if (read.kind === 'error') {
    process.stderr.write(`feynman-lint: cannot read file: ${filePath}: ${read.message}\n`);
    return null;
  }
  return lintReport(read.text, filePath, options);
}

// --fix mode: read the file, run autofix, write back. Returns 0 on success, 2 on an I/O error.
function fixFile(filePath: string): 0 | 2 {
  const read = readTextFile(filePath);
  if (read.kind === 'error') {
    process.stderr.write(`feynman-lint: cannot read ${filePath}: ${read.message}\n`);
    return 2;
  }
  const before = read.text;
  const after = autofix(before, {
    processFenced: true,
    convertL11: true,
    convertL15: true,
  });
  if (after === before) return 0;
  try {
    atomicWrite(filePath, after);
  } catch (error) {
    process.stderr.write(`feynman-lint: cannot write ${filePath}: ${getErrorMessage(error)}\n`);
    return 2;
  }
  return 0;
}

// The exit status of a run is the worst status of its files: 2 beats 1 beats 0.
function lintFiles(paths: readonly string[], options: LintOptions): 0 | 1 | 2 {
  const reports = paths.map((filePath) => lintFile(filePath, options));
  const checked = reports.filter((report): report is LintReport => report !== null);
  printReports(checked, options, paths.length === 1);
  if (checked.length < paths.length) return 2;
  return checked.some(({ status }) => status === 1) ? 1 : 0;
}

// Exporting the entrypoint keeps the CLI testable without spawning a second
// process (which Node's coverage collector cannot merge).
/* eslint-disable feynman/no-local-mutation -- The CLI boundary records the lint status for stdin,
   files and --fix, letting stdout and stderr drain before process exit. Test:
   tests/lint-execution.test.ts. */
export function main(argv: readonly string[] = process.argv.slice(2)): void {
  const parsed = parseArguments(argv);
  if (parsed.kind === 'help') {
    process.stdout.write(USAGE);
    process.exit(0);
  }
  if (parsed.kind === 'error') {
    process.stderr.write(parsed.message);
    process.exit(2);
  }
  if (parsed.kind === 'fix') {
    // Every file is attempted, so one unreadable file does not leave the others unrepaired.
    const statuses = parsed.filePaths.map(fixFile);
    // exitCode, not exit(): a pipe may still hold the stderr messages of many failed files.
    process.exitCode = statuses.includes(2) ? 2 : 0;
    return;
  }

  const { input, ...options } = parsed;
  if (input.kind === 'stdin') {
    readStdin((contents) => {
      const report = lintReport(contents, '<stdin>', options);
      printReports([report], options, true);
      process.exitCode = report.status;
    });
  } else {
    process.exitCode = lintFiles(input.paths, options);
  }
}
/* eslint-enable feynman/no-local-mutation */

if (import.meta.main) main();
