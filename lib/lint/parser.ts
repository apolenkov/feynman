#!/usr/bin/env node
// lib/lint/parser.ts — ASCII diagram block parser
// Returns AST: [{type:'diagram', content, startLine, endLine, indent}]
// Detection: plain fenced blocks (fence rule in fences.ts) OR standalone blocks of ≥3 non-space chars
// with ≥15% box-drawing chars or a tree, flow, priority or table pattern
// Zero deps. ESM only.

import { hasFlowArrow } from './syntax/arrows.ts';
import { boxes } from './syntax/boxes.ts';
import {
  afterFenceLine,
  fenceOpening,
  type FenceState,
  nextFenceLine,
  splitLines,
} from './syntax/fences.ts';

const MIN_PROSE_WORD_CHARS = 5;
const PROSE_TO_BOX_CHAR_RATIO = 3;
const MIN_DIAGRAM_NON_SPACE_CHARS = 3;
const MIN_BOX_DRAWING_RATIO = 0.15;
const ASCII_TREE_BRANCH = '+--';

// Box-drawing Unicode specifically (high-confidence indicators)
const BOX_DRAWING_CHARS = new Set([
  '┌',
  '┐',
  '└',
  '┘',
  '─',
  '│',
  '├',
  '┤',
  '┬',
  '┴',
  '┼',
  '→',
  '←',
  '↑',
  '↓',
  '▲',
  '▼',
]);

export interface DiagramNode {
  readonly type: 'diagram';
  readonly content: string;
  readonly startLine: number;
  readonly endLine: number;
  readonly indent: number;
}

interface DiagramCharStats {
  readonly boxDrawingCount: number;
  readonly nonSpaceCount: number;
}

function countDiagramChars(text: string): DiagramCharStats {
  let boxDrawingCount = 0;
  let nonSpaceCount = 0;
  for (const ch of text) {
    nonSpaceCount += /\s/.test(ch) ? 0 : 1;
    boxDrawingCount += BOX_DRAWING_CHARS.has(ch) ? 1 : 0;
  }
  return { boxDrawingCount, nonSpaceCount };
}

function isProseLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed) return true;
  const wordChars = (trimmed.match(/[a-zA-Z]/g) ?? []).length;
  const boxChars = Array.from(trimmed).filter((ch) => BOX_DRAWING_CHARS.has(ch)).length;
  return (
    wordChars > MIN_PROSE_WORD_CHARS &&
    boxChars > 0 &&
    wordChars > boxChars * PROSE_TO_BOX_CHAR_RATIO
  );
}

function hasDiagramDensity(
  boxDrawingCount: number,
  nonSpaceCount: number,
  isProse: boolean,
): boolean {
  return (
    nonSpaceCount >= MIN_DIAGRAM_NON_SPACE_CHARS &&
    boxDrawingCount / nonSpaceCount >= MIN_BOX_DRAWING_RATIO &&
    !isProse
  );
}

// An ASCII tree branch, `+-- name`, as rules/feynman-contract.md asks for: `+--` and a space.
// `+-->` is a flow branch, `+---` a table border, `+--x` and a bare `+--` are not branches
// either. A line `+-- text` is one, so an SQL comment added in a diff can read as a tree (see the
// change record). A line scan keeps the work linear.
function isAsciiTreeBranch(line: string): boolean {
  const first = Array.from(line).findIndex((ch) => !' \t|│'.includes(ch));
  const at = first < 0 ? line.length : first;
  return (
    line.startsWith(ASCII_TREE_BRANCH, at) &&
    [' ', '\t'].includes(line.charAt(at + ASCII_TREE_BRANCH.length))
  );
}

function hasStructuralDiagramPattern(lines: readonly string[], text: string): boolean {
  // Tree structure: lines starting with ├── or └──, or the ASCII +-- of rules/feynman-contract.md
  if (/^[\s│]*[├└]──/m.test(text) || lines.some(isAsciiTreeBranch)) return true;
  // Flow diagram: [Box] connected with arrows
  if (hasFlowArrow(text) && boxes(text).next().done !== true) return true;
  // Priority scale: ▲ or ▼ on their own
  if (/^[\s]*[▲▼]/m.test(text)) return true;
  // Table: multiple lines starting with |
  return lines.filter((l) => /^\s*\|.*\|/.test(l)).length >= 2;
}

/**
 * Check if a block of text looks like a diagram.
 * Heuristic: box-drawing Unicode dominant OR structural pattern (flow/tree/table/priority)
 * Explicitly excludes prose lines where box-chars appear incidentally in sentences.
 * @param {string[]} lines
 * @returns {boolean}
 */
function looksLikeDiagram(lines: readonly string[]): boolean {
  const text = lines.join('\n');
  const { nonSpaceCount, boxDrawingCount } = countDiagramChars(text);
  if (nonSpaceCount < MIN_DIAGRAM_NON_SPACE_CHARS) return false;
  return (
    hasDiagramDensity(boxDrawingCount, nonSpaceCount, lines.every(isProseLine)) ||
    hasStructuralDiagramPattern(lines, text)
  );
}

// On a rejected block, a suffix cannot introduce a structural indicator. Its
// character density and all-prose classification can still change.
function diagramSuffixStart(lines: readonly string[]): number {
  let start = -1;
  let boxDrawingCount = 0;
  let nonSpaceCount = 0;
  let isProse = true;
  for (let i = lines.length - 1; i > 0; i--) {
    const line = lines[i] ?? '';
    const stats = countDiagramChars(line);
    boxDrawingCount += stats.boxDrawingCount;
    nonSpaceCount += stats.nonSpaceCount;
    isProse = isProse && isProseLine(line);
    const qualifies =
      !line.trimStart().startsWith('<!--') &&
      hasDiagramDensity(boxDrawingCount, nonSpaceCount, isProse);
    if (qualifies) start = i;
  }
  return start;
}

/**
 * Get leading indent (number of spaces) of a line
 * @param {string} line
 * @returns {number}
 */
function getIndent(line: string): number {
  return /^ */.exec(line)?.[0].length ?? 0;
}

// A blank line, a heading or a fence opening ends a standalone block.
function endsStandaloneBlock(line: string): boolean {
  const trimmed = line.trim();
  return trimmed === '' || trimmed.startsWith('#') || fenceOpening(line) !== undefined;
}

interface ParseStepResult {
  readonly nextIndex: number;
  readonly node?: DiagramNode;
}

function hasFencedBoxPattern(blockLines: readonly string[]): boolean {
  // Fenced blocks also accept multiple [Box] tokens without arrows (L05 catches missing arrows).
  return blockLines.some((line) => {
    const [, secondBox] = boxes(line);
    return secondBox !== undefined;
  });
}

function parseFencedBlock(
  lines: readonly string[],
  startIndex: number,
  fence: FenceState,
): ParseStepResult {
  const close = nextFenceLine(lines, startIndex + 1, fence);
  const nextIndex = afterFenceLine(lines, close, fence);
  if (fence.tagged) return { nextIndex };

  const blockLines = lines.slice(startIndex + 1, close);
  const isCandidate =
    blockLines.length >= 1 && (looksLikeDiagram(blockLines) || hasFencedBoxPattern(blockLines));
  if (!isCandidate) return { nextIndex };

  return {
    nextIndex,
    node: {
      type: 'diagram',
      content: blockLines.join('\n'),
      startLine: startIndex + 2, // 1-based number of the first content line
      endLine: close + 1, // 1-based number of the closing line
      indent: getIndent(lines[startIndex] ?? ''),
    },
  };
}

function hasStandaloneMultiBox(line: string): boolean {
  const matches = [...boxes(line)];
  if (matches.length < 2) return false;
  const first = matches[0];
  const last = matches.at(-1);
  if (!first || !last) return false;
  // Prose words between boxes disqualify the line as an unconnected flow row.
  return !/[a-zA-Z]{3,}/.test(line.slice(first.end, last.start));
}

function isStandaloneDiagramBlock(
  blockLines: readonly string[],
  text: string,
  stats: DiagramCharStats,
): boolean {
  return (
    (hasFlowArrow(text) && boxes(text).next().done !== true) ||
    blockLines.some(hasStandaloneMultiBox) ||
    /[├└]──/.test(text) ||
    blockLines.some(isAsciiTreeBranch) ||
    /^[\s]*[▲▼]/m.test(text) ||
    blockLines.filter((l) => /^\s*\|.*\|/.test(l)).length >= 2 ||
    hasDiagramDensity(stats.boxDrawingCount, stats.nonSpaceCount, blockLines.every(isProseLine))
  );
}

function collectStandaloneLines(lines: readonly string[], startIndex: number): readonly string[] {
  const blockLines = [lines[startIndex] ?? ''];
  let j = startIndex + 1;
  while (j < lines.length && !endsStandaloneBlock(lines[j] ?? '')) {
    blockLines.push(lines[j] ?? '');
    j++;
  }
  return blockLines;
}

function suffixDiagramNode(
  blockLines: readonly string[],
  startLine: number,
  endLine: number,
): DiagramNode | undefined {
  const suffix = diagramSuffixStart(blockLines);
  const first = blockLines[suffix];
  if (first === undefined) return undefined;
  return {
    type: 'diagram',
    content: blockLines.slice(suffix).join('\n'),
    startLine: startLine + suffix,
    endLine,
    indent: getIndent(first),
  };
}

function parseStandaloneBlock(lines: readonly string[], startIndex: number): ParseStepResult {
  const blockLines = collectStandaloneLines(lines, startIndex);
  const nextIndex = startIndex + blockLines.length;
  const startLine = startIndex + 1; // 1-based
  const text = blockLines.join('\n');
  const stats = countDiagramChars(text);

  if (isStandaloneDiagramBlock(blockLines, text, stats)) {
    return {
      nextIndex,
      node: {
        type: 'diagram',
        content: text,
        startLine,
        endLine: nextIndex,
        indent: getIndent(blockLines[0] ?? ''),
      },
    };
  }

  const node =
    stats.boxDrawingCount > 0 ? suffixDiagramNode(blockLines, startLine, nextIndex) : undefined;
  return node === undefined ? { nextIndex } : { nextIndex, node };
}

function startsStandaloneBlock(line: string): boolean {
  const trimmed = line.trim();
  return trimmed.length > 0 && !trimmed.startsWith('#') && !trimmed.startsWith('<!--');
}

function parseStep(lines: readonly string[], index: number): ParseStepResult {
  const line = lines[index] ?? '';
  const fence = fenceOpening(line);
  if (fence !== undefined) return parseFencedBlock(lines, index, fence);
  if (startsStandaloneBlock(line)) return parseStandaloneBlock(lines, index);
  return { nextIndex: index + 1 };
}

/**
 * Parse markdown string into AST of diagram nodes.
 * @param {string} markdown
 * @returns {Array<DiagramNode>}
 */
export function parse(markdown: string): readonly DiagramNode[] {
  // Normalise CRLF/CR to LF first: a trailing \r left on each line inflates
  // visualWidth, skewing the width-sensitive rules (L08/L11/L12). Splitting on
  // the line-ending family keeps the same line count, so line numbers are intact.
  const lines = splitLines(markdown);
  const nodes: DiagramNode[] = [];

  let i = 0;
  while (i < lines.length) {
    const step = parseStep(lines, i);
    if (step.node !== undefined) nodes.push(step.node);
    i = step.nextIndex;
  }

  return nodes;
}
