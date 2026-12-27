#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

import { autofix, autofixWithFrames } from '../lib/lint/autofix.ts';
import { iterateFrames } from '../lib/lint/frames.ts';
import { format, lint } from '../lib/lint/index.ts';
import { estimateFrameCost, type FrameCost } from '../lib/lint/rules.ts';
import {
  advanceFence,
  containerLine,
  fenceOpening,
  type FenceState,
  opensHtmlBlock,
  OUTSIDE_FENCE,
  splitLines,
} from '../lib/lint/syntax/fences.ts';
import { atomicWrite, readStdin } from './adapters/fs.ts';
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
      `${displayName}:${String(e.line)}: explain: framing block: ~${String(e.cost.framing_chars)} chars (border: ${String(e.cost.border_chars)}, padding: ${String(e.cost.padding_chars)}, content: ${String(e.cost.content_chars)})\n` +
      `${displayName}:${String(e.line)}: explain: equivalent dot-leader: ~${String(e.cost.dotleader_equivalent)} chars\n` +
      `${displayName}:${String(e.line)}: explain: saving: -${String(e.cost.saving)} chars`,
  );
  return lines.join('\n') + '\n';
}

function formatCount(count: number, noun: string): string | null {
  if (count === 0) return null;
  return `${String(count)} ${noun}${count === 1 ? '' : 's'}`;
}

function summaryText(displayName: string, issues: ReturnType<typeof lint>['issues']): string {
  const errCount = issues.filter((i) => i.severity === 'error').length;
  const warnCount = issues.filter((i) => i.severity === 'warn').length;
  const parts = [formatCount(errCount, 'error'), formatCount(warnCount, 'warning')].filter(
    (part): part is string => part !== null,
  );
  return `${displayName}: ${parts.join(', ')}\n`;
}

function buildJsonPayload(
  file: string,
  result: { readonly passed: boolean; readonly issues: ReturnType<typeof lint>['issues'] },
  explain: readonly ExplainEntry[] | null,
): object {
  return explain === null ? { file, ...result } : { file, ...result, explain };
}

function formatGccOutput(
  displayName: string,
  issues: ReturnType<typeof lint>['issues'],
  explain: readonly ExplainEntry[] | null,
): string {
  // gcc mode
  const output = format(issues, 'gcc', displayName, process.stdout.isTTY);
  const prefix = explainText(displayName, explain ?? []);
  return output === '' ? prefix : `${prefix}${output}\n`;
}

function lintReport(markdown: string, displayName: string, options: LintOptions): LintReport {
  const result = lint(markdown);
  const { issues } = result;
  const explain = options.useExplain ? explainFrames(markdown) : null;
  const failed = options.useStrict ? issues.length > 0 : !result.passed;
  const status = failed ? 1 : 0;
  const json = buildJsonPayload(displayName, { passed: !failed, issues }, explain);
  if (options.useJson) return { status, json, stdout: '', stderr: '' };
  return {
    status,
    json,
    stdout: formatGccOutput(displayName, issues, explain),
    stderr: failed ? summaryText(displayName, issues) : '',
  };
}

function printJsonReports(reports: readonly LintReport[], single: boolean): void {
  // A single file keeps the one-object output; several files print an array of those objects.
  if (!single) {
    const payload = reports.map(({ json }) => json);
    process.stdout.write(JSON.stringify(payload, null, 2) + '\n');
    return;
  }
  const [only] = reports;
  if (only !== undefined) process.stdout.write(JSON.stringify(only.json, null, 2) + '\n');
}

function printGccReports(reports: readonly LintReport[]): void {
  for (const { stdout, stderr } of reports) {
    if (stdout !== '') process.stdout.write(stdout);
    if (stderr !== '') process.stderr.write(stderr);
  }
}

function printReports(reports: readonly LintReport[], options: LintOptions, single: boolean): void {
  if (options.useJson) {
    printJsonReports(reports, single);
    return;
  }
  printGccReports(reports);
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

// The linter's inputs are Markdown documents (see openspec/specs/diagram-lint).
// Other files keep their bytes: autofix would pad arrow rows found inside code.
const MARKDOWN_EXTENSIONS = new Set(['.md', '.markdown']);

function isMarkdownFile(filePath: string): boolean {
  return MARKDOWN_EXTENSIONS.has(path.extname(filePath).toLowerCase());
}

const THEMATIC = /^(?:(?:-[ \t]*){3,}|(?:\*[ \t]*){3,}|(?:_[ \t]*){3,})$/u;

function tableCells(text: string): readonly string[] {
  return text
    .replace(/^\|/u, '')
    .replace(/\|$/u, '')
    .split(/(?<!\\)\|/u);
}

function startsTable(previous: string, text: string): boolean {
  if (!previous.includes('|') || !text.includes('-')) return false;
  const cells = tableCells(text);
  return (
    cells.length === tableCells(previous).length &&
    cells.every((cell) => /^:?-+:?$/u.test(cell.trim()))
  );
}

// A spaced rule looks like nested bullets. Inspect the last run of markers
// together with the content left after removing the containers.
function thematicBreak(line: string, text: string): boolean {
  if (THEMATIC.test(text)) return true;
  if (!/^(?:-{1,2}|\*{1,2})$/u.test(text)) return false;
  const markers = line.replaceAll(/[ \t]/gu, '');
  return markers.endsWith('***') || markers.endsWith('---');
}

function continuation(previous: string, text: string): string | undefined {
  if (previous === '') return undefined;
  if (/^(?:=+|--)$/u.test(text)) return 'Setext headings';
  if (startsTable(previous, text)) return 'Markdown tables';
  return undefined;
}

// Only ASCII spaces and tabs separate Markdown fields here. A GitHub footnote
// can contain prose after the colon, unlike a bare reference destination.
const LINK_DEFINITION =
  /^\[(?:\^[^\] \t]+\]:|(?:\\.|[^\]\\[])+\]:[ \t]*(?:$|<|[^ \t]+(?:$|[ \t]+["'(])))/u;

function blockKind(line: string, text: string, previous: string): string | undefined {
  if (opensHtmlBlock(text)) return 'HTML blocks';
  if (/^#{1,6}(?:[ \t]|$)/u.test(text)) return 'Markdown headings';
  if (thematicBreak(line, text)) return 'Markdown thematic breaks';
  if (LINK_DEFINITION.test(text)) return 'link definitions';
  return continuation(previous, text);
}

interface BlockScan {
  readonly fence: FenceState;
  readonly previous: string;
  readonly blocks: string;
}

// Keep the order of block markers, ignoring literal lines inside fences.
function scanLine({ fence, previous, blocks }: BlockScan, line: string): BlockScan {
  const step = advanceFence(fence, line);
  if (step.fenceLine) {
    return { fence: step.state, previous: '', blocks: blocks + '\nMarkdown fences:' + line };
  }
  if (step.state.ticks !== 0) return { fence: step.state, previous: '', blocks };
  const { text } = containerLine(line);
  const kind = blockKind(line, text, previous);
  if (kind === undefined) return { fence: step.state, previous: text, blocks };
  const marker = kind + ':' + line.replaceAll(/\s/gu, '');
  return { fence: step.state, previous: '', blocks: blocks + '\n' + marker };
}

function blockLines(text: string, fence: FenceState): readonly string[] {
  return splitLines(text)
    .reduce<BlockScan>(scanLine, { fence, previous: '', blocks: '' })
    .blocks.split('\n');
}

function blockChange(before: string, after: string, fence: FenceState): string | undefined {
  const original = blockLines(before, fence);
  const candidate = blockLines(after, fence);
  const index = candidate.findIndex((block, i) => block !== original[i]);
  const changed = index < 0 ? original[candidate.length] : candidate[index];
  return changed?.split(':')[0];
}

function verifiedFix(before: string): string {
  const options = { processFenced: true, convertL11: true, convertL15: true };
  const { after, frames } = autofixWithFrames(before, options);
  if (after === before) return before;
  const lines = splitLines(before);
  const risk = frames
    .map(({ line, fence, original, replacement }) => {
      // A two-line block can straddle either edge of the frame.
      const prior = lines[line - 2] ?? '';
      const above = fenceOpening(prior) === undefined ? prior : '';
      const below = lines[line - 1 + splitLines(original).length] ?? '';
      const context = (body: string) => [above, body, below].join('\n');
      return { line, reason: blockChange(context(original), context(replacement), fence) };
    })
    .find(({ reason }) => reason !== undefined);
  const location = risk === undefined ? '' : ` at line ${String(risk.line)}`;
  if (autofix(after, options) !== after)
    throw new Error('a second pass would change the file' + location);
  const change = risk?.reason ?? blockChange(before, after, OUTSIDE_FENCE);
  if (change !== undefined) throw new Error('the fix would change ' + change + location);
  return after;
}

function fixFile(filePath: string): 0 | 2 {
  const read = readTextFile(filePath);
  if (read.kind === 'error') {
    process.stderr.write(`feynman-lint: cannot read ${filePath}: ${read.message}\n`);
    return 2;
  }
  if (!isMarkdownFile(filePath)) {
    process.stderr.write(`feynman-lint: --fix skipped a non-Markdown file: ${filePath}\n`);
    return 0;
  }
  try {
    const after = verifiedFix(read.text);
    if (after === read.text) return 0;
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

function fixFiles(filePaths: readonly string[]): 0 | 2 {
  // Every file is attempted, so one unreadable file does not leave the others unrepaired.
  const statuses = filePaths.map(fixFile);
  return statuses.includes(2) ? 2 : 0;
}

// Exporting the entrypoint keeps the CLI testable without spawning a second
// process (which Node's coverage collector cannot merge).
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
    // exitCode, not exit(): a pipe may still hold the stderr messages of many failed files.
    process.exitCode = fixFiles(parsed.filePaths);
    return;
  }
  const { input, ...options } = parsed;
  if (input.kind === 'stdin') {
    readStdin((contents) => {
      const report = lintReport(contents, '<stdin>', options);
      printReports([report], options, true);
      process.exitCode = report.status;
    });
    return;
  }
  process.exitCode = lintFiles(input.paths, options);
}

if (import.meta.main) main();
