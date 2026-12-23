#!/usr/bin/env node
import fs from 'node:fs';

import { visualWidth } from '../../../lib/lint/width.ts';

interface FencedLine {
  readonly lineNumber: number;
  readonly text: string;
  readonly width: number;
}

export interface FencedCodeBlock {
  readonly startLine: number;
  /** Closing fence line; the last quoted line when the quote ended it; null at EOF. */
  readonly endLine: number | null;
  readonly fence: '`' | '~';
  readonly lines: readonly FencedLine[];
}

interface WidthViolation {
  readonly lineNumber: number;
  readonly blockStartLine: number;
  readonly text: string;
  readonly width: number;
  readonly maxColumns: number;
  readonly taskId?: string;
  readonly message: string;
}

export interface WidthCheckResult {
  readonly ok: boolean;
  readonly blocks: readonly FencedCodeBlock[];
  readonly violations: readonly WidthViolation[];
}

/** Terminal display width, including wide CJK characters, combining marks and emoji. */
export function displayWidth(value: string): number {
  return visualWidth(value);
}

interface ParsedFence {
  readonly fence: '`' | '~';
  readonly length: number;
  readonly quoteDepth: number;
  readonly indent: number;
  readonly info: string;
}

interface LinePrefix {
  readonly quoteDepth: number;
  readonly indent: number;
  readonly markerIndex: number;
}

const isBlank = (char: string | undefined): boolean => char === ' ' || char === '\t';

/** Index after one blockquote marker at `from`, or -1 when the line has none. */
function afterQuoteMarker(line: string, from: number): number {
  let cursor = from;
  while (isBlank(line[cursor])) cursor += 1;
  if (line[cursor] !== '>') return -1;
  cursor += 1;
  if (isBlank(line[cursor])) cursor += 1;
  return cursor;
}

/** Walks the quote markers and indentation character by character, never backtracking. */
function parseLinePrefix(line: string): LinePrefix {
  let index = 0;
  let quoteDepth = 0;
  for (;;) {
    const next = afterQuoteMarker(line, index);
    if (next < 0) break;
    quoteDepth += 1;
    index = next;
  }
  const indentedFrom = index;
  while (isBlank(line[index])) index += 1;
  return { quoteDepth, indent: index - indentedFrom, markerIndex: index };
}

const MIN_FENCE_LENGTH = 3;

function parseFenceLine(line: string): ParsedFence | null {
  const prefix = parseLinePrefix(line);
  const marker = line[prefix.markerIndex];
  if (marker !== '`' && marker !== '~') return null;
  let end = prefix.markerIndex;
  while (line[end] === marker) end += 1;
  const length = end - prefix.markerIndex;
  if (length < MIN_FENCE_LENGTH) return null;
  return {
    fence: marker,
    length,
    quoteDepth: prefix.quoteDepth,
    indent: prefix.indent,
    info: line.slice(end),
  };
}

function openingFence(line: string): ParsedFence | null {
  const parsed = parseFenceLine(line);
  if (parsed === null) return null;
  if (parsed.fence === '`' && parsed.info.includes('`')) return null;
  return parsed;
}

function closingFence(line: string, open: OpenFence): boolean {
  const parsed = parseFenceLine(line);
  if (parsed === null) return false;
  return (
    parsed.fence === open.fence &&
    parsed.length >= open.length &&
    parsed.quoteDepth === open.quoteDepth &&
    parsed.info.trim().length === 0
  );
}

/** Removes the blockquote markers and list indentation that surround a fenced block. */
function stripFencePrefix(text: string, quoteDepth: number, indent: number): string {
  let index = 0;
  for (let depth = 0; depth < quoteDepth; depth += 1) {
    const next = afterQuoteMarker(text, index);
    if (next < 0) break;
    index = next;
  }
  let stripped = 0;
  while (stripped < indent && isBlank(text[index])) {
    stripped += 1;
    index += 1;
  }
  return text.slice(index);
}

interface OpenFence {
  readonly startLine: number;
  readonly fence: '`' | '~';
  readonly length: number;
  readonly quoteDepth: number;
  readonly indent: number;
}

function closeBlock(
  open: OpenFence,
  endLine: number | null,
  content: readonly FencedLine[],
): FencedCodeBlock {
  return {
    startLine: open.startLine,
    endLine,
    fence: open.fence,
    lines: Object.freeze([...content]),
  };
}

function openFenceAt(line: string, startLine: number): OpenFence | null {
  const opening = openingFence(line);
  return opening === null ? null : { startLine, ...opening };
}

interface FenceScanState {
  readonly open: OpenFence | null;
  readonly content: readonly FencedLine[];
  readonly closed?: FencedCodeBlock;
}

function stepOpenFence(state: FenceScanState, text: string, index: number): FenceScanState {
  const { open, content } = state;
  if (open === null) return { open: openFenceAt(text, index + 1), content: [] };
  const insideQuote = parseLinePrefix(text).quoteDepth >= open.quoteDepth;
  if (insideQuote && closingFence(text, open)) {
    return { open: null, content: [], closed: closeBlock(open, index + 1, content) };
  }
  if (insideQuote) {
    const contentText = stripFencePrefix(text, open.quoteDepth, open.indent);
    const nextLine: FencedLine = {
      lineNumber: index + 1,
      text: contentText,
      width: visualWidth(contentText),
    };
    return { open, content: [...content, nextLine] };
  }
  return {
    open: openFenceAt(text, index + 1),
    content: [],
    closed: closeBlock(open, index, content),
  };
}

/**
 * Finds every fenced code block without treating a longer opener as a closer.
 * A fence opened inside a blockquote also ends with the last line of that
 * quote: the end of the quote closes a fence that was never closed explicitly,
 * and following lines outside it are read on their own.
 */
export function findFencedCodeBlocks(markdown: string): readonly FencedCodeBlock[] {
  const blocks: FencedCodeBlock[] = [];
  let state: FenceScanState = { open: null, content: [] };
  for (const [index, text] of markdown.split(/\r?\n/u).entries()) {
    state = stepOpenFence(state, text, index);
    if (state.closed !== undefined) blocks.push(state.closed);
  }
  if (state.open !== null) blocks.push(closeBlock(state.open, null, state.content));
  return Object.freeze(blocks);
}

/**
 * Checks every content line of every fenced block. Opening and closing fences
 * are not measured; a line exactly at the budget passes.
 */
export function checkFencedWidths(
  markdown: string,
  maxColumns: number,
  taskId?: string,
): WidthCheckResult {
  if (!Number.isSafeInteger(maxColumns) || maxColumns <= 0) {
    throw new Error(`Invalid maximum display width: ${String(maxColumns)}`);
  }
  const blocks = findFencedCodeBlocks(markdown);
  const violations = blocks.flatMap((block) =>
    block.lines
      .filter((line) => line.width > maxColumns)
      .map((line): WidthViolation => ({
        lineNumber: line.lineNumber,
        blockStartLine: block.startLine,
        text: line.text,
        width: line.width,
        maxColumns,
        ...(taskId === undefined ? {} : { taskId }),
        message: `Line ${String(line.lineNumber)} is ${String(line.width)} display columns wide; maximum is ${String(maxColumns)}`,
      })),
  );
  return { ok: violations.length === 0, blocks, violations };
}

/** Full inspection result for callers that want the structured result. */
export function inspectFencedWidths(markdown: string, maxColumns: number): WidthCheckResult {
  return checkFencedWidths(markdown, maxColumns);
}

/** Checks one answer against the width budget of its associated task. */
export function checkTaskAnswer(
  task: Readonly<{ readonly id?: string; readonly maxColumns: number }>,
  answer: string,
): WidthCheckResult {
  return checkFencedWidths(answer, task.maxColumns, task.id);
}

function formatWidthViolations(violations: readonly WidthViolation[]): string {
  return violations
    .map(
      (violation) =>
        `line ${String(violation.lineNumber)}: ${String(violation.width)} display columns ` +
        `(maximum ${String(violation.maxColumns)}): ${violation.text}`,
    )
    .join('\n');
}

interface WidthCliArguments {
  readonly file: string;
  readonly maxColumns: number;
  readonly json: boolean;
}

const WIDTH_VALUE_FLAGS = new Set(['--file', '--max-columns', '--maxColumns', '--width']);

interface PartialWidthArgs {
  readonly file: string | null;
  readonly maxColumns: number | null;
  readonly json: boolean;
}

function parsePositiveWidth(value: string): number {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new Error(`Invalid maximum display width: ${value}`);
  }
  return parsed;
}

function applyWidthFlag(state: PartialWidthArgs, flag: string, value: string): PartialWidthArgs {
  return flag === '--file'
    ? { ...state, file: value }
    : { ...state, maxColumns: parsePositiveWidth(value) };
}

function applyPositionalWidthArg(state: PartialWidthArgs, argument: string): PartialWidthArgs {
  if (argument.startsWith('-')) throw new Error(`Unknown argument: ${argument}`);
  if (state.file === null) return { ...state, file: argument };
  if (state.maxColumns === null) return { ...state, maxColumns: parsePositiveWidth(argument) };
  throw new Error(`Unknown argument: ${argument}`);
}

function stepWidthArgument(
  args: readonly string[],
  index: number,
  state: PartialWidthArgs,
): Readonly<{ state: PartialWidthArgs; nextIndex: number }> {
  const argument = args[index] ?? '';
  if (argument === '--json') return { state: { ...state, json: true }, nextIndex: index + 1 };
  if (WIDTH_VALUE_FLAGS.has(argument)) {
    const value = args[index + 1];
    if (value === undefined) throw new Error(`${argument} requires a value`);
    return { state: applyWidthFlag(state, argument, value), nextIndex: index + 2 };
  }
  return { state: applyPositionalWidthArg(state, argument), nextIndex: index + 1 };
}

function parseWidthArguments(args: readonly string[]): WidthCliArguments {
  let state: PartialWidthArgs = { file: null, maxColumns: null, json: false };
  for (let index = 0; index < args.length;) {
    const step = stepWidthArgument(args, index, state);
    state = step.state;
    index = step.nextIndex;
  }
  if (state.file === null || state.maxColumns === null) {
    throw new Error('usage: node evals/runner/judge/width.ts <answer-file> <max-columns> [--json]');
  }
  return { file: state.file, maxColumns: state.maxColumns, json: state.json };
}

function writeWidthCliOutput(parsed: WidthCliArguments, result: WidthCheckResult): void {
  if (parsed.json) {
    const payload = { ok: result.ok, maxColumns: parsed.maxColumns, violations: result.violations };
    process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
    return;
  }
  if (result.ok) {
    process.stdout.write(
      `${parsed.file}: all ${String(result.blocks.length)} fenced block(s) fit within ${String(parsed.maxColumns)} columns\n`,
    );
    return;
  }
  process.stderr.write(`${formatWidthViolations(result.violations)}\n`);
}

/** CLI entry used by the freeze script; returns a process exit code. */
function runWidthCheckCli(args: readonly string[]): number {
  try {
    const parsed = parseWidthArguments(args);
    const result = checkFencedWidths(fs.readFileSync(parsed.file, 'utf8'), parsed.maxColumns);
    writeWidthCliOutput(parsed, result);
    return result.ok ? 0 : 1;
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    return 1;
  }
}

function main(): void {
  process.exitCode = runWidthCheckCli(process.argv.slice(2));
}

if (import.meta.main) {
  main();
}
