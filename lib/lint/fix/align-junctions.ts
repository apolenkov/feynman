import { arrowStart, hasFlowArrow } from '../syntax/arrows.ts';
import { visualWidth } from '../width.ts';
import {
  alignArrowRows,
  alignRowRegions,
  type ArrowRow,
  arrowRow,
  arrowRows,
  buildSkipSet,
  continuesConnector,
  regionAt,
} from './align-rows.ts';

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

const MAX_JUNCTION_CORNER_SPREAD = 3;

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
  const junctionEnd = m.index + m[0].length; // '──' plus the corner glyph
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

function placedFollowerLine(
  row: PlacedRow,
  follower: Follower,
  target: number,
): string | undefined {
  const shift = target - row.corner;
  if (shift < 0 || shift > follower.room) return undefined;
  const shaftAt = row.line.length - row.rest.length;
  return (
    row.line.slice(0, shaftAt) +
    ' '.repeat(shift) +
    row.line.slice(shaftAt, follower.arrowAt - (follower.carries ? 0 : shift)) +
    row.line.slice(follower.arrowAt)
  );
}

function placedLine(row: PlacedRow, target: number): string | undefined {
  if (row.held) return row.line;
  if (row.follower !== undefined) return placedFollowerLine(row, row.follower, target);
  if (row.end > target) return undefined;
  const gap = target - visualWidth(row.left) - visualWidth(row.arm);
  return row.left + ' '.repeat(gap) + row.rest;
}

interface JunctionAlignContext {
  readonly arrows: readonly (ArrowRow | undefined)[];
  readonly start: number;
  readonly follow: boolean;
}

function alignJunctionGroup(
  rows: readonly JunctionRow[],
  ctx: JunctionAlignContext,
): readonly string[] | undefined {
  const corners = rows.map((row) => row.corner);
  const min = Math.min(...corners);
  const max = Math.max(...corners);
  if (max - min > MAX_JUNCTION_CORNER_SPREAD || min === max) return undefined;
  const placed = rows.map((row, offset): PlacedRow => {
    const held = row.continues || heldByArrows(ctx.arrows, ctx.start + offset, row.junctionEnd);
    const follower =
      ctx.follow && held ? followerOf(row, ctx.arrows[ctx.start + offset]) : undefined;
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

interface ArrowGroupContext {
  readonly current: readonly string[];
  readonly arrows: readonly (ArrowRow | undefined)[];
  readonly rows: readonly (JunctionRow | undefined)[];
  readonly start: number;
}

interface MovedGroupCheck {
  readonly group: readonly ArrowRow[];
  readonly next: readonly ArrowRow[];
  readonly first: number;
}

interface ArrowGroupComparison {
  readonly before: readonly (ArrowRow | undefined)[];
  readonly after: readonly (ArrowRow | undefined)[];
  readonly from: number;
  readonly end: number;
}

function hasCarriedArrow(aligned: readonly string[], ctx: ArrowGroupContext): boolean {
  return aligned.some((line, offset) => {
    const index = ctx.start + offset;
    const grouped = ctx.arrows[index - 1] !== undefined || ctx.arrows[index + 1] !== undefined;
    return grouped && arrowRow(line)?.head !== arrowRow(ctx.current[index] ?? '')?.head;
  });
}

function expandedArrowRange(
  arrows: readonly (ArrowRow | undefined)[],
  start: number,
  end: number,
): { readonly from: number; readonly to: number } {
  let from = start;
  while (arrows[from - 1] !== undefined) from--;
  let to = end;
  while (arrows[to] !== undefined) to++;
  return { from, to };
}

function isForeignJunction(
  row: JunctionRow | undefined,
  index: number,
  bounds: { readonly start: number; readonly end: number },
): boolean {
  return row !== undefined && (index < bounds.start || index >= bounds.end);
}

function movedGroupBreaksConstraint(
  check: MovedGroupCheck,
  ctx: ArrowGroupContext,
  end: number,
): boolean {
  const { group, next, first } = check;
  if (group.length < 2 || !group.some((row, k) => row.head !== next[k]?.head)) return false;
  const bounds = { start: ctx.start, end };
  const shared = ctx.rows
    .slice(first, first + group.length)
    .some((row, k) => isForeignJunction(row, first + k, bounds));
  return shared || !keepsShape(group, next);
}

function allMovedGroupsIntact(comparison: ArrowGroupComparison, ctx: ArrowGroupContext): boolean {
  let i = 0;
  while (i < comparison.before.length) {
    const group = regionAt(comparison.before, i);
    const next = regionAt(comparison.after, i);
    if (
      movedGroupBreaksConstraint({ group, next, first: comparison.from + i }, ctx, comparison.end)
    ) {
      return false;
    }
    i += Math.max(group.length, 1);
  }
  return true;
}

// A carried arrow moves its head. That needs a fan with a row without an arrow,
// which also bounds the arrow groups to read. A group whose heads move must hold
// no junction row of another fan, so that no later fan can change what was read
// here, and must keep its shape.
function keepsArrowGroups(aligned: readonly string[], ctx: ArrowGroupContext): boolean {
  if (!hasCarriedArrow(aligned, ctx)) return true;
  if (aligned.every(hasFlowArrow)) return false;
  const end = ctx.start + aligned.length;
  const { from, to } = expandedArrowRange(ctx.arrows, ctx.start, end);
  const slice = ctx.current.slice(from, to);
  const read = (line: string, i: number): ArrowRow | undefined =>
    ctx.arrows[from + i] === undefined ? undefined : arrowRow(line);
  const before = slice.map(read);
  const after = slice.map((line, i) => read(aligned[from + i - ctx.start] ?? line, i));
  return allMovedGroupsIntact({ before, after, from, end }, ctx);
}

export function detectAndFixJunctions(text: string, processFenced: boolean): string {
  if (!JUNCTION_RE.test(text)) return text;
  const lines = text.split('\n');
  const skip = buildSkipSet(lines, processFenced);
  const arrows = arrowRows(lines, (index) => skip.has(index));
  const rows = lines.map((line, index) => (skip.has(index) ? undefined : junctionRow(line)));
  return alignRowRegions(lines, rows, (region, startIndex, result) => {
    const around = alignJunctionGroup(region, { arrows, start: startIndex, follow: false });
    if (around !== undefined) return around;
    const followed = alignJunctionGroup(region, { arrows, start: startIndex, follow: true });
    return followed &&
      keepsArrowGroups(followed, { current: result, arrows, rows, start: startIndex })
      ? followed
      : undefined;
  });
}
