import { pairFrames } from '../frames.ts';
import { type ASTNode, type Issue, issue } from '../lint-diagnostics.ts';
import { firstVisualColumnOf, lastVisualColumnOf, visualWidth } from '../width.ts';

// A row holding both corners opens or closes a frame, keyed by the visual
// column of its first left corner, so a frame closes at the nearest later row
// whose └ is under its ┌.
function corners(left: string, right: string): (line: string) => number | undefined {
  return (line) =>
    line.includes(left) && line.includes(right) ? firstVisualColumnOf(line, left) : undefined;
}

interface CheckedRow {
  readonly line: string;
  readonly docLine: number;
  readonly closing: boolean;
}

// Each closed frame with its opening row and the rows L08 and L09 check: the
// rows after it that carry │ (decorative gap rows are skipped), then its closing
// row. Neither rule checks a frame with no closing row; L01 reports a ┌ with no
// └ under it.
function checkedFrames(ast: ASTNode): { top: string; topLine: number; rows: CheckedRow[] }[] {
  if (!ast.content.includes('┌')) return [];
  const lines = ast.content.split('\n');
  const pairs = Array.from(pairFrames(lines, corners('┌', '┐'), corners('└', '┘')));
  return pairs
    .filter(({ closeLi }) => closeLi !== -1)
    .map(({ topLi, closeLi }) => ({
      top: lines[topLi] ?? '',
      topLine: ast.startLine + topLi,
      rows: lines.slice(topLi + 1, closeLi + 1).flatMap((line, offset) => {
        const closing = topLi + 1 + offset === closeLi;
        const docLine = ast.startLine + topLi + 1 + offset;
        return closing || line.includes('│') ? [{ line, docLine, closing }] : [];
      }),
    }));
}

// ---------------------------------------------------------------------------
// L08 — Frame width discipline
// All rows inside ┌─...─┐ frame have consistent display width
// ---------------------------------------------------------------------------
function checkFrameWidth(ast: ASTNode): Issue[] {
  return checkedFrames(ast).flatMap(({ top, topLine, rows }) => {
    const width = visualWidth(top.trimEnd());
    return rows.flatMap(({ line, docLine, closing }) => {
      const rowWidth = visualWidth(line.trimEnd());
      if (rowWidth === width) return [];
      const message = closing
        ? `Frame close row width ${String(rowWidth)} differs from frame open width ${String(width)} (line ${String(topLine)})`
        : `Frame row width ${String(rowWidth)} differs from frame header width ${String(width)} (line ${String(topLine)})`;
      return [
        issue({
          rule: 'L08',
          severity: 'error',
          line: docLine,
          column: 1,
          message,
          suggestion: 'Make all frame rows the same display width',
        }),
      ];
    });
  });
}

// ---------------------------------------------------------------------------
// L09 — Right-edge alignment (severity: error)
// For each frame, the closing │ on every inner row and the bottom ┘ MUST land
// at the same VISUAL column as the top ┐. ANSI escapes, combining marks, and
// zero-width joiners are stripped before column comparison; CJK wide chars
// count as 2 cols (shared with L08 via lib/lint/width.ts).
// ---------------------------------------------------------------------------
function checkRightEdgeAlignment(ast: ASTNode): Issue[] {
  return checkedFrames(ast).flatMap(({ top, topLine, rows }) => {
    const anchorCol = lastVisualColumnOf(top, '┐');
    return rows.flatMap(({ line, docLine, closing }) => {
      const actualCol = lastVisualColumnOf(line, closing ? '┘' : '│');
      if (actualCol === anchorCol) return [];
      const message = closing
        ? `Frame bottom '┘' at col ${String(actualCol)} does not align with top '┐' at col ${String(anchorCol)} (line ${String(topLine)})`
        : `Frame inner row '│' at col ${String(actualCol)} does not align with top '┐' at col ${String(anchorCol)} (line ${String(topLine)})`;
      const fix = `Pad or trim the row so the closing │/┘ lands at column ${String(anchorCol)}`;
      return [
        issue({
          rule: 'L09',
          severity: 'error',
          line: docLine,
          column: anchorCol,
          message,
          suggestion: fix,
        }),
      ];
    });
  });
}

export { checkFrameWidth as L08_frame_width, checkRightEdgeAlignment as L09_right_edge_alignment };
