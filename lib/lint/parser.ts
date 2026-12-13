#!/usr/bin/env node
// lib/lint/parser.ts — ASCII diagram block parser
// Returns AST: [{type:'diagram', content, startLine, endLine, indent}]
// Detection: plain fenced blocks (fence rule in fences.ts) OR standalone blocks of ≥3 non-space chars
// with ≥15% box-drawing chars or a tree, flow, priority or table pattern
// Zero deps. ESM only.

import { hasFlowArrow } from './arrows.ts';
import { boxes } from './boxes.ts';
import { fenceOpening, nextFenceLine, splitLines } from './fences.ts';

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

/* eslint-disable feynman/no-local-mutation -- Local counters collect non-whitespace and
   drawing-character totals in a single pass. Test: tests/lint-bounded-work.test.ts. */
function countDiagramChars(text: string): DiagramCharStats {
  let boxDrawingCount = 0;
  let nonSpaceCount = 0;
  for (const ch of text) {
    if (/\s/.test(ch)) continue;
    nonSpaceCount++;
    if (BOX_DRAWING_CHARS.has(ch)) boxDrawingCount++;
  }
  return { boxDrawingCount, nonSpaceCount };
}
/* eslint-enable feynman/no-local-mutation */

function isProseLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed) return true;
  const wordChars = (trimmed.match(/[a-zA-Z]/g) ?? []).length;
  const boxChars = Array.from(trimmed).filter((ch) => BOX_DRAWING_CHARS.has(ch)).length;
  return wordChars > 5 && boxChars > 0 && wordChars > boxChars * 3;
}

function hasDiagramDensity(
  boxDrawingCount: number,
  nonSpaceCount: number,
  isProse: boolean,
): boolean {
  return nonSpaceCount >= 3 && boxDrawingCount / nonSpaceCount >= 0.15 && !isProse;
}

// An ASCII tree branch, `+-- name`, as rules/feynman-contract.md asks for: `+--` and a space.
// `+-->` is a flow branch, `+---` a table border, `+--x` and a bare `+--` are not branches
// either. A line `+-- text` is one, so an SQL comment added in a diff can read as a tree (see the
// change record). A line scan keeps the work linear.
function isAsciiTreeBranch(line: string): boolean {
  const first = Array.from(line).findIndex((ch) => !' \t|│'.includes(ch));
  const at = first < 0 ? line.length : first;
  return line.startsWith('+--', at) && [' ', '\t'].includes(line.charAt(at + 3));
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

  // Must have minimum content
  if (nonSpaceCount < 3) return false;

  if (hasDiagramDensity(boxDrawingCount, nonSpaceCount, lines.every(isProseLine))) return true;

  // Check for structural patterns (these override prose check)
  // Tree structure: lines starting with ├── or └──, or the ASCII +-- of rules/feynman-contract.md
  if (/^[\s│]*[├└]──/m.test(text) || lines.some(isAsciiTreeBranch)) return true;

  // Flow diagram: [Box] connected with arrows
  if (hasFlowArrow(text) && boxes(text).next().done !== true) return true;

  // Priority scale: ▲ or ▼ on their own
  if (/^[\s]*[▲▼]/m.test(text)) return true;

  // Table: multiple lines starting with |
  const tableRows = lines.filter((l) => /^\s*\|.*\|/.test(l));
  if (tableRows.length >= 2) return true;

  return false;
}

// On a rejected block, a suffix cannot introduce a structural indicator. Its
// character density and all-prose classification can still change.
/* eslint-disable feynman/no-local-mutation -- A backward cursor accumulates suffix density and
   prose state once per line and records the earliest eligible diagram start. Test:
   tests/lint-bounded-work.test.ts. */
function diagramSuffixStart(lines: readonly string[]): number {
  let start = -1;
  let boxDrawingCount = 0;
  let nonSpaceCount = 0;
  let isProse = true;
  for (let i = lines.length - 1; i > 0; i--) {
    const line = lines[i];
    if (line === undefined) break;
    const stats = countDiagramChars(line);
    boxDrawingCount += stats.boxDrawingCount;
    nonSpaceCount += stats.nonSpaceCount;
    isProse = isProse && isProseLine(line);
    if (
      !line.trimStart().startsWith('<!--') &&
      hasDiagramDensity(boxDrawingCount, nonSpaceCount, isProse)
    ) {
      start = i;
    }
  }
  return start;
}
/* eslint-enable feynman/no-local-mutation */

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

/**
 * Parse markdown string into AST of diagram nodes.
 * @param {string} markdown
 * @returns {Array<DiagramNode>}
 */
/* eslint-disable feynman/no-local-mutation -- Source cursors and owned buffers retain coordinates
   when emitting fenced blocks, standalone blocks and accepted suffixes. Test:
   tests/lint-bounded-work.test.ts. */
/* eslint-disable-next-line max-lines-per-function -- One pass over the lines finds fenced blocks,
   standalone blocks and diagram suffixes and keeps their line numbers; fence boundaries come from
   fences.ts. Test: tests/lint-document.test.ts. */
export function parse(markdown: string): readonly DiagramNode[] {
  // Normalise CRLF/CR to LF first: a trailing \r left on each line inflates
  // visualWidth, skewing the width-sensitive rules (L08/L11/L12). Splitting on
  // the line-ending family keeps the same line count, so line numbers are intact.
  const lines = splitLines(markdown);
  const nodes: DiagramNode[] = [];

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (line === undefined) break;
    const trimmed = line.trim();

    // A fenced block, found with the fence model autofix uses (fences.ts):
    // tagged blocks hold code or another format and are skipped; a plain block
    // is a diagram candidate.
    const fence = fenceOpening(line);
    if (fence !== undefined) {
      const close = nextFenceLine(lines, i + 1, fence);
      const startLine = i + 2; // 1-based number of the first content line
      const endLine = close + 1; // 1-based number of the closing line
      const indent = getIndent(line);
      const blockLines = lines.slice(i + 1, close);
      i = close + 1;
      if (fence.tagged) continue;

      // Check if it looks like a diagram
      // Fenced blocks: also accept multiple [Box] tokens (even without arrows)
      // since those are clearly intended as flow diagrams (L05 will catch missing arrows)
      const hasFencedBoxPattern = blockLines.some((line) => {
        const [, secondBox] = boxes(line);
        return secondBox !== undefined;
      });
      if (blockLines.length >= 1 && (looksLikeDiagram(blockLines) || hasFencedBoxPattern)) {
        nodes.push({
          type: 'diagram',
          content: blockLines.join('\n'),
          startLine,
          endLine,
          indent,
        });
      }
      continue;
    }

    // Standalone block detection: accumulate consecutive non-empty lines
    // that collectively look like a diagram
    if (trimmed.length > 0 && !trimmed.startsWith('#') && !trimmed.startsWith('<!--')) {
      const startLine = i + 1; // 1-based
      const indent = getIndent(line);
      const blockLines = [line];
      let j = i + 1;

      // Extend block: include lines until we hit blank or markdown heading/fence
      while (j < lines.length) {
        const nextLine = lines[j];
        if (nextLine === undefined || endsStandaloneBlock(nextLine)) break;
        blockLines.push(nextLine);
        j++;
      }

      // Check for structural diagram indicators (order matters — strongest first)
      const text = blockLines.join('\n');
      const { boxDrawingCount, nonSpaceCount } = countDiagramChars(text);
      const hasBoxToken = hasFlowArrow(text) && boxes(text).next().done !== true;
      // Multiple [Box] tokens on one line without natural language between them
      // (even without arrows — L05 will catch missing arrows)
      // "Natural language between" means: word chars NOT in brackets between the boxes
      const hasMultiBox = blockLines.some((l) => {
        const matches = [...boxes(l)];
        if (matches.length < 2) return false;
        // Check what's between the first and last box
        const first = matches[0];
        const last = matches.at(-1);
        if (!first || !last) return false;
        const firstEnd = first.end;
        const lastStart = last.start;
        const between = l.slice(firstEnd, lastStart);
        // If "between" contains regular English words (sequences of alpha), it's prose
        // Allow: spaces, arrows, punctuation, special chars
        if (/[a-zA-Z]{3,}/.test(between)) return false; // prose words between boxes
        return true;
      });
      const hasTree = /[├└]──/.test(text) || blockLines.some(isAsciiTreeBranch);
      const hasPriority = /^[\s]*[▲▼]/m.test(text);
      const hasTable = blockLines.filter((l) => /^\s*\|.*\|/.test(l)).length >= 2;

      const isDiagram =
        hasBoxToken ||
        hasMultiBox ||
        hasTree ||
        hasPriority ||
        hasTable ||
        hasDiagramDensity(boxDrawingCount, nonSpaceCount, blockLines.every(isProseLine));

      if (isDiagram) {
        nodes.push({
          type: 'diagram',
          content: text,
          startLine,
          endLine: j, // 1-based (last line index + 1)
          indent,
        });
      } else if (boxDrawingCount > 0) {
        const suffix = diagramSuffixStart(blockLines);
        const first = blockLines[suffix];
        if (first !== undefined) {
          nodes.push({
            type: 'diagram',
            content: blockLines.slice(suffix).join('\n'),
            startLine: startLine + suffix,
            endLine: j,
            indent: getIndent(first),
          });
        }
      }
      i = j;
      continue;
    }

    i++;
  }

  return nodes;
}
/* eslint-enable feynman/no-local-mutation */
