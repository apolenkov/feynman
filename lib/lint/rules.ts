import { type ASTNode, type Issue, issue } from './lint-diagnostics.ts';
import { visualCharacters } from './width.ts';
import { DIAGRAM_CHAR_RE } from './frame-economy.ts';
import { hasFlowArrow } from './arrows.ts';
import { fenceOpening, splitLines } from './fences.ts';
export type { Issue } from './lint-diagnostics.ts';
export type { ASTNode } from './lint-diagnostics.ts';
export { L02_tree_chars } from './flow-rules.ts';
export { L03_arrow_style } from './flow-rules.ts';
export { L04_column_widths } from './flow-rules.ts';
export { L05_flow_integrity } from './flow-rules.ts';
export { L06_priority_scale } from './flow-rules.ts';
export { L07_no_mermaid_mix } from './flow-rules.ts';
export { L08_frame_width } from './frame-geometry.ts';
export { L09_right_edge_alignment } from './frame-geometry.ts';
export { L11_overdecoration } from './frame-economy.ts';
export type { FrameCost } from './frame-economy.ts';
export type { FrameNode } from './frame-economy.ts';
export { estimateFrameCost } from './frame-economy.ts';
export { L12_token_budget } from './frame-economy.ts';
export { L13_double_wrap } from './frame-economy.ts';
export { L15_homogeneous_frame } from './frame-economy.ts';

// ---------------------------------------------------------------------------
// L01 — Box closure
// Every ┌ must have a matching └ at the same column.
// Every ─┐ must have a matching ─┘ at the same column.
// ---------------------------------------------------------------------------
interface BoxCorner {
  readonly character: string;
  readonly line: number;
  readonly col: number;
  readonly visualCol: number;
}

function visibleCharacters(line: string): ReturnType<typeof visualCharacters> {
  return visualCharacters(line).filter(({ character }) => !/\s/u.test(character));
}

/* eslint-disable feynman/no-local-mutation -- A forward pass records sibling branch columns and
   per-column stacks consume each corner once, keeping L01 linear. Test: tests/lint.test.ts. */
function topRightColumns(lines: readonly string[]): ReadonlySet<number> {
  const columns = new Set<number>();
  for (const line of lines) {
    const visible = visibleCharacters(line);
    const last = visible[visible.length - 1];
    if (visible[0]?.character === '┌' && last?.character === '┐') columns.add(last.column);
  }
  return columns;
}

function isFrameRule(
  line: string,
  frameColumns: Readonly<Pick<ReadonlySet<number>, 'has'>>,
): boolean {
  const visible = visibleCharacters(line);
  const first = visible[0]?.character;
  const last = visible[visible.length - 1];
  if (last === undefined) return false;
  const beforeLast = visible[visible.length - 2]?.character;
  const closedRule =
    (last.character === '┐' || last.character === '┤' || last.character === '┘') &&
    frameColumns.has(last.column) &&
    (visible.length === 2 || beforeLast === '─');
  const openRule = last.character === '─' && beforeLast === '─' && visible.length > 4;
  return (first === '┌' || first === '├' || first === '└') && (closedRule || openRule);
}

function treeBranchMarkers(
  line: string,
  frameColumns: Readonly<Pick<ReadonlySet<number>, 'has'>>,
): readonly { readonly character: string; readonly visualCol: number }[] {
  if (isFrameRule(line, frameColumns)) return [];
  const characters = visualCharacters(line);
  return characters.flatMap(({ character, column }, index) => {
    const next = characters[index + 1]?.character;
    return (character === '├' || character === '└') && next === '─'
      ? [{ character, visualCol: column }]
      : [];
  });
}

function treeBranchStartKeys(lines: readonly string[]): ReadonlySet<string> {
  const frameColumns = topRightColumns(lines);
  const siblingColumns = new Set<number>();
  const starts = new Set<string>();
  for (const [index, line] of lines.entries()) {
    if (isFrameRule(line, frameColumns)) {
      siblingColumns.clear();
      continue;
    }
    const markers = treeBranchMarkers(line, frameColumns);
    if (markers.length === 0) {
      if (visibleCharacters(line)[0]?.character !== '│') siblingColumns.clear();
      continue;
    }
    for (const marker of markers) {
      if (marker.character === '└' && siblingColumns.has(marker.visualCol)) {
        starts.add(`${index}:${marker.visualCol}`);
      } else if (marker.character === '├') {
        siblingColumns.add(marker.visualCol);
      }
    }
  }
  return starts;
}

function closureIssues(corners: readonly BoxCorner[], open: string, close: string): Issue[] {
  const pending = new Map<number, BoxCorner[]>();
  const unmatched = new Set<BoxCorner>();
  const orphan: BoxCorner[] = [];
  for (const corner of corners) {
    if (corner.character === open) {
      const column = pending.get(corner.visualCol);
      if (column) column.push(corner);
      else pending.set(corner.visualCol, [corner]);
      unmatched.add(corner);
    } else if (corner.character === close) {
      const top = pending.get(corner.visualCol)?.pop();
      if (top) unmatched.delete(top);
      else orphan.push(corner);
    }
  }
  const unclosed = [...unmatched];
  return [
    ...unclosed.map(({ line, col }) =>
      issue(
        'L01',
        'error',
        line,
        col,
        `Unclosed box: '${open}' at line ${line}, col ${col} has no matching '${close}' at same column`,
        `Add a closing ${close} at the same column position`,
      ),
    ),
    ...orphan.map(({ line, col }) =>
      issue(
        'L01',
        'error',
        line,
        col,
        `Orphan closing '${close}' at line ${line}, col ${col} has no matching '${open}' at same column`,
        `Add an opening ${open} at the same column position`,
      ),
    ),
  ];
}

/* eslint-enable feynman/no-local-mutation */

export function L01_box_closure(ast: ASTNode): Issue[] {
  if (!ast.content || (!ast.content.includes('┌') && !ast.content.includes('┐'))) return [];
  const lines = ast.content.split('\n');
  const treeBranches = treeBranchStartKeys(lines);
  const corners = lines.flatMap((line, index) =>
    visualCharacters(line)
      .filter(({ character }) => /[┌┐└┘]/u.test(character))
      .filter(
        ({ character, column }) => character !== '└' || !treeBranches.has(`${index}:${column}`),
      )
      .map(({ character, column, sourceColumn }) => ({
        character,
        line: ast.startLine + index,
        visualCol: column,
        col: sourceColumn,
      })),
  );
  return [...closureIssues(corners, '┌', '└'), ...closureIssues(corners, '┐', '┘')];
}

// ---------------------------------------------------------------------------
// L10 — mixed-script (Cyrillic + Latin within one word)
// ---------------------------------------------------------------------------
// Severity: warn (not error). Hyphenated kebab-case tokens, numeric-suffixed
// idents are whitelisted. Operates on raw text, not AST — runs in addition to other
// rules without disturbing them.

export function L10_mixed_script(textOrAst: string | ASTNode | null | undefined): Issue[] {
  // Accept both shapes: the linter passes the full document text (lib/lint/index.ts);
  // a diagram node offsets reported lines by its startLine.
  const text = typeof textOrAst === 'string' ? textOrAst : (textOrAst?.content ?? '');
  const lineOffset = typeof textOrAst === 'string' ? 0 : (textOrAst?.startLine ?? 1) - 1;
  const lines = splitLines(text);
  // Word = run of letters/digits/_/-, including Cyrillic via \p{L}.
  const tokenRe = /[\p{L}\p{N}_-]+/gu;
  return lines.flatMap((line, i) =>
    Array.from(line.matchAll(tokenRe)).flatMap((m) => {
      const token = m[0];
      // Any token with a hyphen counts as an identifier (package, branch or
      // service name) and is skipped regardless of script.
      if (token.includes('-')) return [];
      // Numeric-suffixed alpha (foo123) — code identifier, whitelist.
      if (/^[A-Za-zА-Яа-яЁё]+\d+$/.test(token)) return [];
      const hasCyr = /[А-Яа-яЁё]/.test(token);
      const hasLat = /[A-Za-z]/.test(token);
      return hasCyr && hasLat
        ? [
            {
              rule: 'L10',
              line: lineOffset + i + 1,
              column: m.index + 1,
              severity: 'warn',
              token,
              message: `mixed-script token: ${token}`,
            },
          ]
        : [];
    }),
  );
}

// ---------------------------------------------------------------------------
// L14 — Blank-line separation
// Severity: warn. A fenced ASCII/diagram block should have a blank line before
// and after it (monospace equivalent of vertical margin; improves scannability).
// Only applies to fenced blocks (opening ``` is at startLine-1 in 1-based terms).
// Conservative: only warn on a clear prose-line directly touching the fence.
// Skips: indented/list-adjacent blocks, blocks at file boundaries.
// ---------------------------------------------------------------------------

/* eslint-disable-next-line max-lines-per-function -- Retained as baseline pending extraction. L14
   splits the text and checks the rows before and after a fenced block, returning warnings in that
   order. The registry records this size as it was found, without changing implementation sources.
   Extraction belongs in a separate behavior-preserving change. Test: tests/lint-golden.test.ts. */
export function L14_blank_line_separation(ast: ASTNode, fullText: string): Issue[] {
  if (ast.content.length === 0) return [];

  // Only fire on diagram blocks with actual diagram chars.
  if (!DIAGRAM_CHAR_RE.test(ast.content) && !hasFlowArrow(ast.content)) return [];

  // Indented / list-adjacent blocks: be lenient.
  if (ast.indent > 0) return [];

  const lines = splitLines(fullText);

  // Determine whether this is a fenced block.
  // Parser: startLine = 1-based first content line; opening ``` is at (startLine-1) 1-based
  // = (startLine-2) 0-indexed.
  const openFenceLi = ast.startLine - 2; // 0-indexed
  if (openFenceLi < 0) return []; // startLine <= 1 — can't be a fenced block
  const opening = fenceOpening(lines[openFenceLi] ?? '');
  if (opening === undefined || opening.tagged) return []; // not a fenced block — standalone

  // Closing fence is at endLine (1-based) = (endLine-1) 0-indexed.
  // For fenced blocks the parser sets endLine to the line index of the closing ```.
  const closeFenceLi = ast.endLine - 1; // 0-indexed

  // --- Check the line BEFORE the opening fence ---
  const beforeLi = openFenceLi - 1; // 0-indexed
  const beforeIssues = (() => {
    if (beforeLi < 0) return [];
    const line = lines[beforeLi] ?? '';
    const trimmed = line.trim();
    const isExempt =
      trimmed === '' ||
      fenceOpening(line) !== undefined ||
      /^\s*(?:[-*+]|\d+\.)\s/.test(line) ||
      trimmed.startsWith('#');
    return isExempt
      ? []
      : [
          issue(
            'L14',
            'warn',
            openFenceLi + 1, // 1-based line of opening fence
            1,
            'diagram block should be separated from surrounding text by a blank line',
            'add a blank line before the opening ``` fence',
          ),
        ];
  })();

  // --- Check the line AFTER the closing fence ---
  const afterLi = closeFenceLi + 1; // 0-indexed
  const afterIssues = (() => {
    if (afterLi >= lines.length) return [];
    const line = lines[afterLi] ?? '';
    const trimmed = line.trim();
    const isExempt =
      trimmed === '' ||
      fenceOpening(line) !== undefined ||
      /^\s*(?:[-*+]|\d+\.)\s/.test(line) ||
      trimmed.startsWith('#');
    return isExempt
      ? []
      : [
          issue(
            'L14',
            'warn',
            closeFenceLi + 1, // 1-based line of closing fence
            1,
            'diagram block should be separated from surrounding text by a blank line',
            'add a blank line after the closing ``` fence',
          ),
        ];
  })();

  return [...beforeIssues, ...afterIssues];
}
