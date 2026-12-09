#!/usr/bin/env node
/* eslint-disable feynman/no-local-mutation -- The line walker and CLI accumulate local state
   before returning an immutable result. Test: tests/ascii-width.test.ts. */
import fs from 'node:fs';
import { visualWidth } from '../lib/lint/width.ts';

export interface FencedLine {
  readonly lineNumber: number;
  readonly text: string;
  readonly width: number;
}

export interface FencedCodeBlock {
  readonly startLine: number;
  readonly endLine: number | null;
  readonly fence: '`' | '~';
  readonly lines: readonly FencedLine[];
}

export interface WidthViolation {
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

function parseFenceLine(line: string): ParsedFence | null {
  const match =
    /^(?<quotes>(?:[ \t]*>[ \t]?)*)(?<indent>[ \t]*)(?<marker>`{3,}|~{3,})(?<info>.*)$/u.exec(line);
  if (match === null) return null;
  const quotes = match.groups?.['quotes'] ?? '';
  const marker = match.groups?.['marker'] ?? '';
  return {
    fence: marker.startsWith('`') ? '`' : '~',
    length: marker.length,
    quoteDepth: (quotes.match(/>/gu) ?? []).length,
    indent: (match.groups?.['indent'] ?? '').length,
    info: match.groups?.['info'] ?? '',
  };
}

function openingFence(line: string): ParsedFence | null {
  const parsed = parseFenceLine(line);
  if (parsed === null) return null;
  if (parsed.fence === '`' && parsed.info.includes('`')) return null;
  return parsed;
}

function closingFence(line: string, fence: '`' | '~', length: number, quoteDepth: number): boolean {
  const parsed = parseFenceLine(line);
  if (parsed === null) return false;
  return (
    parsed.fence === fence &&
    parsed.length >= length &&
    parsed.quoteDepth === quoteDepth &&
    parsed.info.trim().length === 0
  );
}

/** Removes the blockquote markers and list indentation that surround a fenced block. */
function stripFencePrefix(text: string, quoteDepth: number, indent: number): string {
  let rest = text;
  for (let depth = 0; depth < quoteDepth; depth += 1) {
    const match = /^[ \t]*>[ \t]?/u.exec(rest);
    if (match === null) break;
    rest = rest.slice(match[0].length);
  }
  let removed = 0;
  while (removed < indent && (rest[removed] === ' ' || rest[removed] === '\t')) removed += 1;
  return rest.slice(removed);
}

/** Finds every fenced code block without treating a longer opener as a closer. */
export function findFencedCodeBlocks(markdown: string): readonly FencedCodeBlock[] {
  const lines = markdown.split(/\r?\n/u);
  const blocks: FencedCodeBlock[] = [];
  let open: Readonly<{
    startLine: number;
    fence: '`' | '~';
    length: number;
    quoteDepth: number;
    indent: number;
  }> | null = null;
  let content: FencedLine[] = [];
  for (let index = 0; index < lines.length; index += 1) {
    const text = lines[index] ?? '';
    if (open === null) {
      const opening = openingFence(text);
      if (opening !== null) {
        open = {
          startLine: index + 1,
          fence: opening.fence,
          length: opening.length,
          quoteDepth: opening.quoteDepth,
          indent: opening.indent,
        };
      }
      continue;
    }
    if (closingFence(text, open.fence, open.length, open.quoteDepth)) {
      blocks.push({
        startLine: open.startLine,
        endLine: index + 1,
        fence: open.fence,
        lines: Object.freeze([...content]),
      });
      open = null;
      content = [];
      continue;
    }
    const contentText = stripFencePrefix(text, open.quoteDepth, open.indent);
    content.push({ lineNumber: index + 1, text: contentText, width: visualWidth(contentText) });
  }
  if (open !== null) {
    blocks.push({
      startLine: open.startLine,
      endLine: null,
      fence: open.fence,
      lines: Object.freeze([...content]),
    });
  }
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
    throw new Error(`Invalid maximum display width: ${maxColumns}`);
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
        message: `Line ${line.lineNumber} is ${line.width} display columns wide; maximum is ${maxColumns}`,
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

export function formatWidthViolations(violations: readonly WidthViolation[]): string {
  return violations
    .map(
      (violation) =>
        `line ${violation.lineNumber}: ${violation.width} display columns ` +
        `(maximum ${violation.maxColumns}): ${violation.text}`,
    )
    .join('\n');
}

export function assertFencedWidths(markdown: string, maxColumns: number): void {
  const { violations } = checkFencedWidths(markdown, maxColumns);
  if (violations.length > 0) throw new Error(formatWidthViolations(violations));
}

export interface WidthCliArguments {
  readonly file: string;
  readonly maxColumns: number;
  readonly json: boolean;
}

function parseWidthArguments(args: readonly string[]): WidthCliArguments {
  let file: string | null = null;
  let maxColumns: number | null = null;
  let json = false;
  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    if (argument === undefined) continue;
    if (argument === '--json') {
      json = true;
      continue;
    }
    if (
      argument === '--file' ||
      argument === '--max-columns' ||
      argument === '--maxColumns' ||
      argument === '--width'
    ) {
      const value = args[index + 1];
      if (value === undefined) throw new Error(`${argument} requires a value`);
      index += 1;
      if (argument === '--file') file = value;
      else {
        const parsedWidth = Number(value);
        if (!Number.isSafeInteger(parsedWidth) || parsedWidth <= 0) {
          throw new Error(`Invalid maximum display width: ${value}`);
        }
        maxColumns = parsedWidth;
      }
      continue;
    }
    if (argument.startsWith('-')) throw new Error(`Unknown argument: ${argument}`);
    if (file === null) file = argument;
    else if (maxColumns === null) {
      const parsedWidth = Number(argument);
      if (!Number.isSafeInteger(parsedWidth) || parsedWidth <= 0) {
        throw new Error(`Invalid maximum display width: ${argument}`);
      }
      maxColumns = parsedWidth;
    } else throw new Error(`Unknown argument: ${argument}`);
  }
  if (file === null || maxColumns === null) {
    throw new Error('usage: node scripts/ascii-width.ts <answer-file> <max-columns> [--json]');
  }
  return { file, maxColumns, json };
}

/** CLI entry used by the freeze script; returns a process exit code. */
export function runWidthCheckCli(args: readonly string[]): number {
  try {
    const parsed = parseWidthArguments(args);
    const markdown = fs.readFileSync(parsed.file, 'utf8');
    const result = checkFencedWidths(markdown, parsed.maxColumns);
    if (parsed.json) {
      process.stdout.write(
        `${JSON.stringify(
          {
            ok: result.ok,
            maxColumns: parsed.maxColumns,
            violations: result.violations,
          },
          null,
          2,
        )}\n`,
      );
    } else if (result.ok) {
      process.stdout.write(
        `${parsed.file}: all ${result.blocks.length} fenced block(s) fit within ${parsed.maxColumns} columns\n`,
      );
    } else {
      process.stderr.write(`${formatWidthViolations(result.violations)}\n`);
    }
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
/* eslint-enable feynman/no-local-mutation */
