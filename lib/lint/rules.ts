import { DIAGRAM_CHAR_RE } from './checks/frame-economy.ts';
import { isBottomBorderRow } from './frames.ts';
import { type ASTNode, type Issue, issue } from './lint-diagnostics.ts';
import { hasFlowArrow } from './syntax/arrows.ts';
import { fenceOpening, splitLines } from './syntax/fences.ts';
import { visualCharacters } from './width.ts';
export { L02_tree_chars } from './checks/flow-rules.ts';
export { L03_arrow_style } from './checks/flow-rules.ts';
export { L04_column_widths } from './checks/flow-rules.ts';
export { L05_flow_integrity } from './checks/flow-rules.ts';
export { L06_priority_scale } from './checks/flow-rules.ts';
export { L07_no_mermaid_mix } from './checks/flow-rules.ts';
export type { FrameCost } from './checks/frame-economy.ts';
export type { FrameNode } from './checks/frame-economy.ts';
export { L11_overdecoration } from './checks/frame-economy.ts';
export { estimateFrameCost } from './checks/frame-economy.ts';
export { L12_token_budget } from './checks/frame-economy.ts';
export { L13_double_wrap } from './checks/frame-economy.ts';
export { L15_homogeneous_frame } from './checks/frame-economy.ts';
export { L08_frame_width } from './checks/frame-geometry.ts';
export { L09_right_edge_alignment } from './checks/frame-geometry.ts';
export type { Issue } from './lint-diagnostics.ts';
export type { ASTNode } from './lint-diagnostics.ts';

interface CornerPos {
  readonly character: string;
  readonly line: number;
  readonly visualCol: number;
  readonly col: number;
}

interface CornerMatchSpec {
  readonly primary: readonly CornerPos[];
  readonly counterpart: readonly CornerPos[];
  readonly char: string;
  readonly expected: string;
  readonly kind: 'unclosed' | 'orphan';
}

function collectBoxCorners(lines: readonly string[], baseLineNum: number): readonly CornerPos[] {
  return lines.flatMap((line, lineIndex) =>
    visualCharacters(line)
      .filter(({ character }) => /[┌┐└┘]/u.test(character))
      .map(({ character, column, sourceColumn }) => ({
        character,
        line: baseLineNum + lineIndex,
        visualCol: column,
        col: sourceColumn,
      })),
  );
}

function hasMatchingCorner(
  corner: CornerPos,
  counterpart: readonly CornerPos[],
  kind: 'unclosed' | 'orphan',
): boolean {
  return counterpart.some(
    (other) =>
      other.visualCol === corner.visualCol &&
      (kind === 'unclosed' ? other.line > corner.line : other.line < corner.line),
  );
}

function unmatchedCornerIssues(spec: CornerMatchSpec): Issue[] {
  const prefix = spec.kind === 'unclosed' ? 'Unclosed box:' : 'Orphan closing';
  const action = spec.kind === 'unclosed' ? 'a closing' : 'an opening';
  return spec.primary.flatMap((pos) =>
    hasMatchingCorner(pos, spec.counterpart, spec.kind)
      ? []
      : [
          issue({
            rule: 'L01',
            severity: 'error',
            line: pos.line,
            column: pos.col,
            message: `${prefix} '${spec.char}' at line ${String(pos.line)}, col ${String(pos.col)} has no matching '${spec.expected}' at same column`,
            suggestion: `Add ${action} ${spec.expected} at the same column position`,
          }),
        ],
  );
}

const CORNER_PAIR_CHECKS = [
  { char: '┌', expected: '└', kind: 'unclosed' },
  { char: '└', expected: '┌', kind: 'orphan' },
  { char: '┐', expected: '┘', kind: 'unclosed' },
  { char: '┘', expected: '┐', kind: 'orphan' },
] as const;

// ---------------------------------------------------------------------------
// L01 — Box closure
// Every ┌ must have a matching └ at the same column.
// Every ─┐ must have a matching ─┘ at the same column.
// Vertical │ chars must align between top and bottom.
// ---------------------------------------------------------------------------
function checkBoxClosure(ast: ASTNode): Issue[] {
  if (!ast.content) return [];
  const lines = ast.content.split('\n');
  // A bottom border alone still counts: a frame that lost its top row leaves two orphan corners.
  const hasTopCorner = ast.content.includes('┌') || ast.content.includes('┐');
  if (!hasTopCorner && !lines.some(isBottomBorderRow)) return [];

  const corners = collectBoxCorners(lines, ast.startLine);
  const byChar = (ch: string): readonly CornerPos[] =>
    corners.filter(({ character }) => character === ch);

  return CORNER_PAIR_CHECKS.flatMap(({ char, expected, kind }) =>
    unmatchedCornerIssues({
      primary: byChar(char),
      counterpart: byChar(expected),
      char,
      expected,
      kind,
    }),
  );
}

// ---------------------------------------------------------------------------
// L10 — mixed-script (Cyrillic + Latin within one word)
// ---------------------------------------------------------------------------
// Severity: warn (not error). Hyphenated kebab-case tokens, numeric-suffixed
// idents are whitelisted. Operates on raw text, not AST — runs in addition to other
// rules without disturbing them.

const TOKEN_RE = /[\p{L}\p{N}_-]+/gu;

function mixedScriptTokenIssue(token: string, column: number, lineNumber: number): Issue[] {
  // Hyphenated tokens (package, branch, service names) and numeric-suffixed identifiers are exempt.
  if (token.includes('-') || /^[A-Za-zА-Яа-яЁё]+\d+$/.test(token)) return [];
  if (!/[А-Яа-яЁё]/.test(token) || !/[A-Za-z]/.test(token)) return [];
  return [
    {
      rule: 'L10',
      line: lineNumber,
      column,
      severity: 'warn',
      token,
      message: `mixed-script token: ${token}`,
    },
  ];
}

function checkMixedScript(textOrAst: string | ASTNode | null | undefined): Issue[] {
  // Accept both shapes: the linter passes the full document text (lib/lint/index.ts);
  // a diagram node offsets reported lines by its startLine.
  const text = typeof textOrAst === 'string' ? textOrAst : (textOrAst?.content ?? '');
  const lineOffset = typeof textOrAst === 'string' ? 0 : (textOrAst?.startLine ?? 1) - 1;
  return splitLines(text).flatMap((line, i) =>
    Array.from(line.matchAll(TOKEN_RE)).flatMap((match) =>
      mixedScriptTokenIssue(match[0], match.index + 1, lineOffset + i + 1),
    ),
  );
}

// ---------------------------------------------------------------------------
// L14 — Blank-line separation
// Severity: warn. A fenced ASCII/diagram block should have a blank line before
// and after it (monospace equivalent of vertical margin; improves scannability).
// Only applies to fenced blocks (opening fence is at startLine-1 in 1-based terms).
// Conservative: only warn on a clear prose-line directly touching the fence.
// Skips: indented/list-adjacent blocks, blocks at file boundaries.
// ---------------------------------------------------------------------------

interface FenceBoundaryCheck {
  readonly adjacentIndex: number;
  readonly fenceIndex: number;
  readonly fix: string;
}

function checkFenceBoundary(lines: readonly string[], boundary: FenceBoundaryCheck): Issue[] {
  const { adjacentIndex, fenceIndex, fix } = boundary;
  if (adjacentIndex < 0 || adjacentIndex >= lines.length) return [];
  const line = lines[adjacentIndex] ?? '';
  const trimmed = line.trim();
  const isExempt =
    trimmed === '' ||
    fenceOpening(line) !== undefined ||
    /^\s*(?:[-*+]|\d+\.)\s/.test(line) ||
    trimmed.startsWith('#');
  return isExempt
    ? []
    : [
        issue({
          rule: 'L14',
          severity: 'warn',
          line: fenceIndex + 1,
          column: 1,
          message: 'diagram block should be separated from surrounding text by a blank line',
          suggestion: fix,
        }),
      ];
}

function untaggedFenceBounds(
  ast: ASTNode,
  lines: readonly string[],
): { readonly openFenceLi: number; readonly closeFenceLi: number } | undefined {
  const openFenceLi = ast.startLine - 2;
  if (openFenceLi < 0) return undefined;
  const opening = fenceOpening(lines[openFenceLi] ?? '');
  if (opening === undefined || opening.tagged) return undefined;
  return { openFenceLi, closeFenceLi: ast.endLine - 1 };
}

function isSeparationCandidate(ast: ASTNode): boolean {
  if (ast.content.length === 0 || ast.indent > 0) return false;
  return DIAGRAM_CHAR_RE.test(ast.content) || hasFlowArrow(ast.content);
}

function checkBlankLineSeparation(ast: ASTNode, fullText: string): Issue[] {
  if (!isSeparationCandidate(ast)) return [];
  const lines = splitLines(fullText);
  const bounds = untaggedFenceBounds(ast, lines);
  if (bounds === undefined) return [];
  const opening = lines[bounds.openFenceLi]?.trim() ?? '';
  const closing = lines[bounds.closeFenceLi]?.trim() ?? '';

  return [
    ...checkFenceBoundary(lines, {
      adjacentIndex: bounds.openFenceLi - 1,
      fenceIndex: bounds.openFenceLi,
      fix: `add a blank line before the opening ${opening} fence`,
    }),
    ...checkFenceBoundary(lines, {
      adjacentIndex: bounds.closeFenceLi + 1,
      fenceIndex: bounds.closeFenceLi,
      fix: `add a blank line after the closing ${closing} fence`,
    }),
  ];
}

export {
  checkBoxClosure as L01_box_closure,
  checkMixedScript as L10_mixed_script,
  checkBlankLineSeparation as L14_blank_line_separation,
};
