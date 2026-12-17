import { arrowStart, flowArrowSpan, hasExactlyOneArrow, hasFlowArrow } from './arrows.ts';
import { advanceFence, isProtectedFenceBody, OUTSIDE_FENCE } from './fences.ts';
import { visualWidth } from './width.ts';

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

// The run of defined rows that starts at `at`.
/* eslint-disable feynman/no-local-mutation -- Indexed lookahead collects one run into an owned
   array without repeated copying. Test: tests/autofix.test.ts. */
function regionAt<Row>(rows: readonly (Row | undefined)[], at: number): readonly Row[] {
  const region: Row[] = [];
  for (let row = rows[at]; row !== undefined; row = rows[at + region.length]) region.push(row);
  return region;
}
/* eslint-enable feynman/no-local-mutation */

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

/* eslint-disable feynman/no-local-mutation -- A cursor steps over arrow-row regions and splices
   aligned rows into a copied output array; avoids repeated whole-document copies. Test:
   tests/autofix-patterns.test.ts. */
export function detectAndFixArrows(text: string, processFenced: boolean): string {
  if (!hasFlowArrow(text)) return text;
  const lines = text.split('\n');
  const skip = buildSkipSet(lines, processFenced);
  const rows = arrowRows(lines, (index) => skip.has(index));
  const result = [...lines];
  let i = 0;
  while (i < lines.length) {
    const region = regionAt(rows, i);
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
// region is left alone when they cannot. In that last case only, a row held for
// the arrow after its junction may move right: into the spaces before the arrow,
// or with an arrow written against the junction when the arrow groups allow it.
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

// How a held row with an arrow after its junction may still move right: at most
// `room` columns, taking them from the spaces before the arrow or carrying it.
interface Follower {
  readonly arrowAt: number;
  readonly room: number;
  readonly carries: boolean;
}

function followerOf(row: JunctionRow, arrow: ArrowRow | undefined): Follower | undefined {
  if (row.continues || arrow === undefined || arrow.start < row.junctionEnd) return undefined;
  const between = row.line.slice(row.junctionEnd, arrow.start);
  if (between === '') return { arrowAt: arrow.start, room: Infinity, carries: true };
  if (arrow.fixed || between.trim() !== '') return undefined;
  return { arrowAt: arrow.start, room: between.length - 1, carries: false };
}

interface PlacedRow extends JunctionRow {
  readonly held: boolean;
  readonly follower: Follower | undefined;
}

function placedLine(row: PlacedRow, target: number): string | undefined {
  if (row.held) return row.line;
  if (row.follower === undefined) {
    if (row.end > target) return undefined;
    const gap = target - visualWidth(row.left) - visualWidth(row.arm);
    return row.left + ' '.repeat(gap) + row.rest;
  }
  const { arrowAt, room, carries } = row.follower;
  const shift = target - row.corner;
  if (shift < 0 || shift > room) return undefined;
  const shaftAt = row.line.length - row.rest.length;
  return (
    row.line.slice(0, shaftAt) +
    ' '.repeat(shift) +
    row.line.slice(shaftAt, arrowAt - (carries ? 0 : shift)) +
    row.line.slice(arrowAt)
  );
}

function alignJunctionGroup(
  rows: readonly JunctionRow[],
  arrows: readonly (ArrowRow | undefined)[],
  start: number,
  follow: boolean,
): readonly string[] | undefined {
  const corners = rows.map((row) => row.corner);
  const min = Math.min(...corners);
  const max = Math.max(...corners);
  if (max - min > 3 || min === max) return undefined;
  const placed = rows.map((row, offset): PlacedRow => {
    const held = row.continues || heldByArrows(arrows, start + offset, row.junctionEnd);
    const follower = follow && held ? followerOf(row, arrows[start + offset]) : undefined;
    return { ...row, held: held && follower === undefined, follower };
  });
  const heldCorners = [...new Set(placed.flatMap((row) => (row.held ? [row.corner] : [])))];
  const target = heldCorners[0] ?? Math.max(...corners, ...rows.map((row) => row.end));
  const lines = placed.map((row) => placedLine(row, target));
  const complete = lines.every((line) => line !== undefined);
  return heldCorners.length > 1 || !complete ? undefined : lines;
}

// An arrow group keeps its shape when heads that shared a column still do and
// the arrow step would leave the new rows as they are.
function keepsShape(before: readonly ArrowRow[], after: readonly ArrowRow[]): boolean {
  const heads = new Set(before.map((row) => row.head));
  const moves = new Set(before.map((row, i) => `${String(row.head)}:${String(after[i]?.head)}`));
  const aligned = alignArrowRows(after);
  return (
    heads.size === moves.size && (aligned?.every((line, i) => line === after[i]?.line) ?? true)
  );
}

// A carried arrow moves its head. That needs a fan with a row without an arrow,
// which also bounds the arrow groups to read. A group whose heads move must hold
// no junction row of another fan, so that no later fan can change what was read
// here, and must keep its shape.
/* eslint-disable feynman/no-local-mutation -- Cursors widen the fan over the arrow rows next to it
   and step over each group once, so long input costs linear time. Test:
   tests/autofix-junction-shafts.test.ts. */
function keepsArrowGroups(
  aligned: readonly string[],
  current: readonly string[],
  arrows: readonly (ArrowRow | undefined)[],
  start: number,
  rows: readonly (JunctionRow | undefined)[],
): boolean {
  const end = start + aligned.length;
  const foreign = (row: JunctionRow | undefined, index: number): boolean =>
    row !== undefined && (index < start || index >= end);
  const carried = aligned.some((line, offset) => {
    const index = start + offset;
    const grouped = arrows[index - 1] !== undefined || arrows[index + 1] !== undefined;
    return grouped && arrowRow(line)?.head !== arrowRow(current[index] ?? '')?.head;
  });
  if (!carried) return true;
  if (aligned.every(hasFlowArrow)) return false;
  let from = start;
  while (arrows[from - 1] !== undefined) from--;
  let to = end;
  while (arrows[to] !== undefined) to++;
  const lines = current.slice(from, to);
  const read = (line: string, i: number): ArrowRow | undefined =>
    arrows[from + i] === undefined ? undefined : arrowRow(line);
  const before = lines.map(read);
  const after = lines.map((line, i) => read(aligned[from + i - start] ?? line, i));
  let i = 0;
  while (i < before.length) {
    const group = regionAt(before, i);
    const next = regionAt(after, i);
    const moved = group.length >= 2 && group.some((row, k) => row.head !== next[k]?.head);
    const first = from + i;
    const shared =
      moved && rows.slice(first, first + group.length).some((row, k) => foreign(row, first + k));
    if (moved && (shared || !keepsShape(group, next))) return false;
    i += Math.max(group.length, 1);
  }
  return true;
}
/* eslint-enable feynman/no-local-mutation */

/* eslint-disable feynman/no-local-mutation -- Indexed lookahead advances across detected junction
   regions and writes only to a copied output array; preserves unrelated content. Test:
   tests/autofix-patterns.test.ts. */
export function detectAndFixJunctions(text: string, processFenced: boolean): string {
  if (!JUNCTION_RE.test(text)) return text;
  const lines = text.split('\n');
  const skip = buildSkipSet(lines, processFenced);
  const arrows = arrowRows(lines, (index) => skip.has(index));
  const rows = lines.map((line, index) => (skip.has(index) ? undefined : junctionRow(line)));
  const result = [...lines];
  let i = 0;
  while (i < lines.length) {
    const region = regionAt(rows, i);
    const around = region.length >= 2 ? alignJunctionGroup(region, arrows, i, false) : undefined;
    const followed =
      region.length >= 2 && around === undefined
        ? alignJunctionGroup(region, arrows, i, true)
        : undefined;
    const aligned =
      around ??
      (followed && keepsArrowGroups(followed, result, arrows, i, rows) ? followed : undefined);
    if (aligned !== undefined) result.splice(i, aligned.length, ...aligned);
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
   tests/autofix-patterns.test.ts. */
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
