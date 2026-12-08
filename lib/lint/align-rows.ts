import { arrowStart, flowArrowSpan, hasFlowArrow, hasExactlyOneArrow } from './arrows.ts';
import { OUTSIDE_FENCE, advanceFence, isProtectedFenceBody } from './fences.ts';
import { visualWidth } from './width.ts';
import { alignJunctionGroupExtended } from './align-junctions.ts';

// ---------------------------------------------------------------------------
// Pattern A — arrow head alignment
// A region is ≥2 consecutive lines each containing exactly one arrow symbol
// (→ / --> / ──> / ─→, with any shaft length). When the heads lie within ±3
// visual columns of each other, the gap between the text and the arrow (one
// space at least) is set so every head lands in one column; heads an author
// lined up with shafts of different lengths stay lined up. A row whose arrow
// continues a box-drawing or ASCII connector (├──→, +-->), or starts the row
// after its indentation, is never rewritten: the other rows line up with it,
// or the region stays as it is when they cannot.
// ---------------------------------------------------------------------------

// Connectors an arrow or junction shaft may continue: box drawing, triangle
// heads, a hyphen, and ASCII corners (+ | \ `) that do not end a word, so a
// label such as `C++` or inline code is not one while `--+-->` is.
const CONNECTOR_RE = /(?:[\u2500-\u257f◀◄▶►-]|(?:^|[\s\u2500-\u257f-])[+|\\`]+)$/u;

function continuesConnector(line: string, index: number): boolean {
  return CONNECTOR_RE.test(line.slice(0, index));
}

interface ArrowRow {
  readonly line: string;
  readonly start: number;
  readonly left: string;
  readonly rest: string;
  // Display column just past the arrow head, and the least one with a gap of one space.
  readonly head: number;
  readonly end: number;
  // The arrow continues a connector or starts the row, so the row cannot move.
  readonly fixed: boolean;
}

function arrowRow(line: string): ArrowRow | undefined {
  const span = hasExactlyOneArrow(line) ? flowArrowSpan(line) : undefined;
  if (span === undefined) return undefined;
  const before = line.slice(0, span.start);
  const left = before.trimEnd();
  return {
    line,
    start: span.start,
    left,
    rest: line.slice(span.start),
    head: visualWidth(line.slice(0, span.end)),
    end: visualWidth(left) + 1 + visualWidth(line.slice(span.start, span.end)),
    fixed: left.trim() === '' || continuesConnector(line, span.start),
  };
}

function alignArrowRows(rows: readonly ArrowRow[]): string[] | undefined {
  const heads = rows.map((row) => row.head);
  if (Math.max(...heads) - Math.min(...heads) > 3) return undefined;
  const fixedHeads = [...new Set(rows.filter((row) => row.fixed).map((row) => row.head))];
  const moving = rows.filter((row) => !row.fixed);
  const column = fixedHeads[0] ?? Math.max(...moving.map((row) => row.end));
  if (fixedHeads.length > 1 || moving.some((row) => row.end > column)) return undefined;
  return rows.map((row) =>
    row.fixed ? row.line : row.left + ' '.repeat(1 + column - row.end) + row.rest,
  );
}

// Build a set of line indices that should be skipped for new-pattern fixes:
// fence lines, protected fence bodies and frame lines.
/* eslint-disable feynman/no-local-mutation -- Single source-order fence scan builds an owned
   membership set without repeated set copying; one immutable fence state value, replaced at each
   fence line, marks tagged fences, and plain fences when processFenced is off, as skipped; plain
   fences stay processed when it is on. Test: tests/autofix.test.ts. */
function buildSkipSet(lines: readonly string[], processFenced: boolean): ReadonlySet<number> {
  const skip = new Set<number>();
  let fence = OUTSIDE_FENCE;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (l === undefined) break;
    const step = advanceFence(fence, l);
    fence = step.state;
    if (step.fenceLine) {
      skip.add(i);
      continue;
    }
    if (isProtectedFenceBody(fence, processFenced)) {
      skip.add(i);
      continue;
    }
    if (/^\s*[┌└│]/.test(l)) skip.add(i); // frame lines
  }
  return skip;
}
/* eslint-enable feynman/no-local-mutation */

// The skip set holds tree branches such as `└──→ a` as frame lines; here a
// skipped row stays in its region only when it is a fixed arrow row.
function arrowRows(
  lines: readonly string[],
  skipped: (index: number) => boolean,
): readonly (ArrowRow | undefined)[] {
  return lines.map((line, index) => {
    const row = arrowRow(line);
    return skipped(index) && row?.fixed !== true ? undefined : row;
  });
}

/* eslint-disable feynman/no-local-mutation -- Indexed lookahead collects arrow-row regions and
   splices aligned rows into a copied output array; avoids repeated whole-document copies. Test:
   tests/autofix.test.ts. */
export function detectAndFixArrows(text: string, processFenced: boolean): string {
  if (!hasFlowArrow(text)) return text;
  const lines = text.split('\n');
  const skip = buildSkipSet(lines, processFenced);
  const rows = arrowRows(lines, (index) => skip.has(index));
  const result = [...lines];
  let i = 0;
  while (i < lines.length) {
    const region: ArrowRow[] = [];
    for (let row = rows[i]; row !== undefined; row = rows[i + region.length]) region.push(row);
    const aligned = region.length >= 2 ? alignArrowRows(region) : undefined;
    if (aligned !== undefined) result.splice(i, aligned.length, ...aligned);
    i += Math.max(region.length, 1);
  }
  return result.join('\n');
}
/* eslint-enable feynman/no-local-mutation */

// ---------------------------------------------------------------------------
// Pattern B — junction fan alignment
// A region is ≥2 consecutive lines each with one junction (──┐ / ──┤ / ──┘),
// the shaft at any length. When the corners differ by 1 to 3 columns, the gap
// before each shaft is set so they land in the rightmost one, or further when a
// row needs it. A row whose shaft continues a connector, or that the arrow
// alignment holds, stays as it is: the other rows line up with it, or the
// region is left alone when they cannot. When that first attempt fails, a
// second one may move an arrow-group row after its junction right into the
// space before its arrow, or with a glued arrow when the arrow group is stable.
// ---------------------------------------------------------------------------

export const JUNCTION_RE = /──[┐┤┘]/;

function hasExactlyOneJunction(line: string): boolean {
  return (line.match(/──[┐┤┘]/g) ?? []).length === 1;
}

interface JunctionRow {
  readonly line: string;
  readonly left: string;
  readonly arm: string;
  readonly rest: string;
  readonly corner: number;
  readonly end: number;
  readonly junctionEnd: number;
  readonly continues: boolean;
}

function junctionRow(line: string): JunctionRow | undefined {
  if (!hasExactlyOneJunction(line)) return undefined;
  const m = JUNCTION_RE.exec(line);
  if (m?.index === undefined) return undefined;
  const junctionEnd = m.index + 3; // '──' plus the corner glyph
  const armStart = arrowStart(line, m.index);
  const left = line.slice(0, armStart).trimEnd();
  const arm = line.slice(armStart, junctionEnd);
  return {
    line,
    left,
    arm,
    rest: line.slice(armStart),
    corner: visualWidth(line.slice(0, junctionEnd)),
    end: visualWidth(left) + (left ? 1 : 0) + visualWidth(arm),
    junctionEnd,
    continues: continuesConnector(line, armStart),
  };
}

// A row of an arrow group stays when the arrow step cannot move it, or when its
// arrow follows the junction, so padding would shift the head. A lone arrow row
// has no head to stay aligned with. Distance between heads does not count here:
// padding one row could bring it within reach on the next run.
function heldByArrows(
  arrows: readonly (ArrowRow | undefined)[],
  index: number,
  junctionEnd: number,
): boolean {
  const arrow = arrows[index];
  if (arrow === undefined) return false;
  const grouped = arrows[index - 1] !== undefined || arrows[index + 1] !== undefined;
  return grouped && (arrow.fixed || arrow.start >= junctionEnd);
}

function alignJunctionGroup(
  rows: readonly JunctionRow[],
  arrows: readonly (ArrowRow | undefined)[],
  start: number,
): readonly string[] | undefined {
  const corners = rows.map((row) => row.corner);
  const min = Math.min(...corners);
  const max = Math.max(...corners);
  if (max - min > 3 || min === max) return undefined;
  const placed = rows.map((row, offset) => ({
    ...row,
    held: row.continues || heldByArrows(arrows, start + offset, row.junctionEnd),
  }));
  const heldCorners = [...new Set(placed.flatMap((row) => (row.held ? [row.corner] : [])))];
  const target = heldCorners[0] ?? Math.max(...corners, ...rows.map((row) => row.end));
  if (heldCorners.length > 1 || placed.some((row) => !row.held && row.end > target)) {
    return undefined;
  }
  return placed.map((row) =>
    row.held
      ? row.line
      : row.left + ' '.repeat(target - visualWidth(row.left) - visualWidth(row.arm)) + row.rest,
  );
}

/* eslint-disable feynman/no-local-mutation -- Indexed lookahead advances across detected junction
   regions, writes only to a copied output array, and refreshes arrow rows after each rewrite;
   preserves unrelated content. Test: tests/autofix.test.ts. */
export function detectAndFixJunctions(text: string, processFenced: boolean): string {
  if (!JUNCTION_RE.test(text)) return text;
  const lines = text.split('\n');
  const skip = buildSkipSet(lines, processFenced);
  let arrows = arrowRows(lines, (index) => skip.has(index));
  const rows = lines.map((line, index) => (skip.has(index) ? undefined : junctionRow(line)));
  const result = [...lines];
  let i = 0;
  while (i < lines.length) {
    const region: JunctionRow[] = [];
    for (let row = rows[i]; row !== undefined; row = rows[i + region.length]) region.push(row);
    const current = region.length >= 2 ? alignJunctionGroup(region, arrows, i) : undefined;
    const aligned =
      current ??
      (region.length >= 2
        ? alignJunctionGroupExtended(region, arrows, i, { arrowRow, alignArrowRows })
        : undefined);
    if (aligned !== undefined) {
      result.splice(i, aligned.length, ...aligned);
      arrows = arrows.map((arrow, index) => {
        if (index < i || index >= i + aligned.length) return arrow;
        const line = aligned[index - i];
        return line === undefined || arrow === undefined ? arrow : (arrowRow(line) ?? arrow);
      });
    }
    i += Math.max(region.length, 1);
  }
  return result.join('\n');
}
/* eslint-enable feynman/no-local-mutation */

// ---------------------------------------------------------------------------
// Pattern C — separator length normalization
// Collects all `─`-only lines (≥3 chars) in the document (global pass).
// Requires ≥2 such lines; normalizes all to the document-maximum length.
// Guards: skips fenced blocks and frame border lines.
// ---------------------------------------------------------------------------

const SEP_RE = /^─{3,}$/;

function isSeparatorLine(line: string): boolean {
  return SEP_RE.test(line.trim()) && line.trim().length >= 3;
}

/* eslint-disable feynman/no-local-mutation -- A private copy receives indexed separator
   replacements; caller lines are never written and repeated document copying is avoided. Test:
   tests/autofix.test.ts. */
export function detectAndFixSeparators(text: string, processFenced: boolean): string {
  if (!text.includes('─')) return text;
  const lines = text.split('\n');
  const skip = buildSkipSet(lines, processFenced);
  const sepIndices = lines.flatMap((line, index) =>
    !skip.has(index) && isSeparatorLine(line) ? [index] : [],
  );
  if (sepIndices.length < 2) return text;
  const maxLen = Math.max(...sepIndices.map((i) => visualWidth(lines[i]?.trim() ?? '')));
  const result = [...lines];
  for (const i of sepIndices) {
    const indent = lines[i]?.match(/^(\s*)/)?.[1] ?? '';
    result[i] = indent + '─'.repeat(maxLen);
  }
  return result.join('\n');
}
/* eslint-enable feynman/no-local-mutation */
