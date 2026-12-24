import { iterateFrames } from '../frames.ts';
import { type ASTNode, type Issue, issue } from '../lint-diagnostics.ts';
import { STATE_MARKER_RE } from '../markers.ts';
import { hasFlowArrow } from '../syntax/arrows.ts';
import { visualWidth } from '../width.ts';

const MAX_DOT_LEADER_ITEMS = 5;
const MIN_TABLE_BARS_PER_ROW = 3;

interface ClosedFrameView {
  readonly topLi: number;
  readonly closeLi: number;
  readonly indent: string;
  readonly top: string;
  readonly bottom: string;
  readonly inner: readonly string[];
  readonly between: readonly string[];
}

function stripInnerBorders(line: string): string {
  return line
    .replace(/^\s*│/, '')
    .replace(/\s*│\s*$/, '')
    .trim();
}

function mapClosedFrames(
  ast: ASTNode,
  mapper: (frame: ClosedFrameView, baseLineNum: number) => readonly Issue[],
): Issue[] {
  if (ast.content.length === 0 || !ast.content.includes('┌')) return [];
  const lines = ast.content.split('\n');
  return Array.from(iterateFrames(lines)).flatMap((frame) => {
    if (frame.closeLi === -1) return [];
    const view: ClosedFrameView = {
      topLi: frame.topLi,
      closeLi: frame.closeLi,
      indent: frame.indent,
      top: lines[frame.topLi] ?? '',
      bottom: lines[frame.closeLi] ?? '',
      inner: frame.inner,
      between: lines.slice(frame.topLi + 1, frame.closeLi),
    };
    return mapper(view, ast.startLine);
  });
}

function dotLeaderSaving(frame: ClosedFrameView): number {
  const frameChars =
    visualWidth(frame.top) +
    visualWidth(frame.bottom) +
    frame.inner.reduce((total, line) => total + visualWidth(line), 0);
  const dotLeaderChars = frame.inner.reduce(
    (total, line) => total + visualWidth(stripInnerBorders(line)) + 1,
    0,
  );
  return Math.max(0, frameChars - dotLeaderChars);
}

function overdecorationIssue(frame: ClosedFrameView, baseLineNum: number): Issue[] {
  const { topLi, indent, inner } = frame;
  if (inner.length < 1 || inner.length > MAX_DOT_LEADER_ITEMS) return [];

  const hasTree = inner.some((line) => /[├└]──/.test(line));
  const hasEmbeddedTable = inner.some(
    (line) => (line.match(/│/g) ?? []).length >= MIN_TABLE_BARS_PER_ROW,
  );
  if (hasTree || hasEmbeddedTable) return [];

  const saving = dotLeaderSaving(frame);
  return [
    issue({
      rule: 'L11',
      severity: 'warn',
      line: baseLineNum + topLi,
      column: indent.length + 1,
      message: `frame used for ${String(inner.length)} items; consider dot-leader list (saves ~${String(saving)} chars)`,
      suggestion: `Replace frame with dot-leader list — see docs/lint-rules.md#l11`,
    }),
  ];
}

// ---------------------------------------------------------------------------
// L11 — Overdecoration (frame for ≤5 items)
// Severity: warn. Trigger-table prescribes dot-leader for ≤5 items; frame
// wastes ~50% on padding/borders. Whitelist: nested tree (├──/└──) or
// embedded table column (≥3 │ chars on a single inner line) inside the frame.
// ---------------------------------------------------------------------------
function checkOverdecoration(ast: ASTNode): Issue[] {
  return mapClosedFrames(ast, overdecorationIssue);
}

// ---------------------------------------------------------------------------
// L12 — Token budget (padding-dominated visual)
// Severity: warn. For each frame, compute padding/content ratio. Warn if
// padding_chars > content_chars. estimateFrameCost is exported so callers
// such as the --explain CLI flag can report the same breakdown.
// ---------------------------------------------------------------------------

export interface FrameCost {
  readonly framing_chars: number;
  readonly content_chars: number;
  readonly border_chars: number;
  readonly padding_chars: number;
  readonly dotleader_equivalent: number;
  readonly saving: number;
}

export interface FrameNode {
  readonly top?: string;
  readonly bottom?: string;
  readonly inner?: readonly string[];
}

/**
 * Estimate token-cost breakdown of a single frame block.
 * Used by L12 detection and by the --explain CLI flag.
 * @param {{top:string, inner:string[], bottom:string}} node
 * @returns {FrameCost}
 */
export function estimateFrameCost(node: FrameNode): FrameCost {
  const inner = node.inner ?? [];
  const border_chars = visualWidth(node.top ?? '') + visualWidth(node.bottom ?? '');
  const { content_chars, inner_chars } = inner.reduce(
    (totals, line) => ({
      inner_chars: totals.inner_chars + visualWidth(line),
      content_chars: totals.content_chars + visualWidth(stripInnerBorders(line)),
    }),
    { content_chars: 0, inner_chars: 0 },
  );

  const framing_chars = border_chars + inner_chars;
  const padding_chars = Math.max(0, inner_chars - content_chars);
  const dotleader_equivalent = content_chars + inner.length;
  const saving = Math.max(0, framing_chars - dotleader_equivalent);

  return {
    framing_chars,
    content_chars,
    border_chars,
    padding_chars,
    dotleader_equivalent,
    saving,
  };
}

function checkTokenBudget(ast: ASTNode): Issue[] {
  return mapClosedFrames(ast, ({ topLi, indent, top, bottom, inner }, baseLineNum) => {
    // Whitelist: tree composition inside frame (consistent with L11)
    if (inner.some((line) => /[├└]──/.test(line))) return [];
    if (inner.length === 0) return [];

    const cost = estimateFrameCost({ top, inner, bottom });

    return cost.padding_chars > cost.content_chars
      ? [
          issue({
            rule: 'L12',
            severity: 'warn',
            line: baseLineNum + topLi,
            column: indent.length + 1,
            message: `frame is padding-dominated (padding=${String(cost.padding_chars)} > content=${String(cost.content_chars)}); consider lighter visual`,
            suggestion: `Use --explain for full cost breakdown; consider dot-leader or trimmed frame`,
          }),
        ]
      : [];
  });
}

function doubleWrapIssue(frame: ClosedFrameView, baseLineNum: number): Issue[] {
  // Check all between-lines (not just │-bearing ones) for tree chars,
  // since L13 cares about any line between top and close.
  if (!frame.between.some((line) => /[├└]──/.test(line))) return [];
  return [
    issue({
      rule: 'L13',
      severity: 'warn',
      line: baseLineNum + frame.topLi,
      column: frame.indent.length + 1,
      message: `tree inside frame block — the tree already conveys hierarchy; drop the frame`,
      suggestion: `Remove the surrounding ┌─...─┐ / └─...─┘ borders; tree indentation suffices`,
    }),
  ];
}

// ---------------------------------------------------------------------------
// L13 — Double wrap (tree inside frame)
// Severity: warn. A tree's indentation already conveys hierarchy; wrapping
// it in a frame adds zero information at full border cost.
// ---------------------------------------------------------------------------
function checkDoubleWrap(ast: ASTNode): Issue[] {
  if (!/[├└]──/.test(ast.content)) return [];
  return mapClosedFrames(ast, doubleWrapIssue);
}

// Matches the box-drawing characters used in diagram frames.
export const DIAGRAM_CHAR_RE = /[┌┐└┘│─├┤┬┴┼]/;

// ---------------------------------------------------------------------------
// L15 — Homogeneous frame → plain format
// Severity: warn. A frame whose inner lines are ALL the same content type
// (k:v pairs, bullet list, or plain prose) adds visual weight without
// structural value. autofix --fix can convert to plain text.
// Whitelist: complex frames (nested trees ├──, arrows →/-->, embedded tables
//            with ≥2 inner │ chars) and status frames (← / ✓/✗ markers)
//            which are handled by L11.
// Requires ≥2 inner lines to avoid false-positives on single-item wraps.
// ---------------------------------------------------------------------------
function classifyHomogeneousContent(lines: readonly string[]): 'bullet' | 'kv' | 'prose' | null {
  if (lines.every((line) => /^[-•*◦▸▹·]/.test(line))) return 'bullet';
  if (lines.every((line) => /^[^:\n]+:\s+\S/.test(line) || /^[^—\n]+—\s+\S/.test(line)))
    return 'kv';
  if (lines.every((line) => line.length >= 2 && !/[├└┬┴┼]/.test(line))) return 'prose';
  return null;
}

function isComplexOrStatusFrame(stripped: readonly string[]): boolean {
  return (
    stripped.some((line) => /[├└]──/.test(line)) ||
    stripped.some((line) => (line.match(/│/g) ?? []).length >= 2) ||
    stripped.some(hasFlowArrow) ||
    stripped.every((line) => STATE_MARKER_RE.test(line))
  );
}

function plainFormatSaving(
  borderLines: readonly (string | undefined)[],
  inner: readonly string[],
  stripped: readonly string[],
): number {
  const borderChars = borderLines.reduce((acc, line) => acc + visualWidth(line), 0);
  const innerChars = inner.reduce((acc, line) => acc + visualWidth(line), 0);
  const plainChars = stripped.reduce((acc, line) => acc + line.length, 0);
  return Math.max(0, borderChars + innerChars - plainChars);
}

function homogeneousFrameIssue(frame: ClosedFrameView, baseLineNum: number): Issue[] {
  // L15 uses startsWith(indent + '│') for inner collection (leading bar only).
  const inner = frame.between.filter((line) => line.startsWith(frame.indent + '│'));
  if (inner.length < 2) return [];

  const stripped = inner.map(stripInnerBorders);
  if (isComplexOrStatusFrame(stripped)) return [];

  const type = classifyHomogeneousContent(stripped);
  if (type === null) return [];

  const saving = plainFormatSaving([frame.top, frame.bottom], inner, stripped);
  return [
    issue({
      rule: 'L15',
      severity: 'warn',
      line: baseLineNum + frame.topLi,
      column: frame.indent.length + 1,
      message: `frame wraps homogeneous ${type} content; consider plain format (saves ~${String(saving)} chars)`,
      suggestion: 'Use feynman-lint --fix to convert to plain text — see docs/lint-rules.md#l15',
    }),
  ];
}

function checkHomogeneousFrame(ast: ASTNode): Issue[] {
  return mapClosedFrames(ast, homogeneousFrameIssue);
}

export {
  checkOverdecoration as L11_overdecoration,
  checkTokenBudget as L12_token_budget,
  checkDoubleWrap as L13_double_wrap,
  checkHomogeneousFrame as L15_homogeneous_frame,
};
