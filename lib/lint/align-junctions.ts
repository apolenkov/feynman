import { hasFlowArrow } from './arrows.ts';
import { visualWidth } from './width.ts';

export interface ArrowRow {
  readonly line: string;
  readonly start: number;
  readonly left: string;
  readonly rest: string;
  readonly head: number;
  readonly end: number;
  readonly fixed: boolean;
}

export interface JunctionRow {
  readonly line: string;
  readonly left: string;
  readonly arm: string;
  readonly rest: string;
  readonly corner: number;
  readonly end: number;
  readonly junctionEnd: number;
  readonly continues: boolean;
}

export interface JunctionHelpers {
  readonly arrowRow: (line: string) => ArrowRow | undefined;
  readonly alignArrowRows: (rows: readonly ArrowRow[]) => readonly string[] | undefined;
}

type Move =
  | { readonly kind: 'held' }
  | { readonly kind: 'normal' }
  | { readonly kind: 'spaced'; readonly gap: number }
  | { readonly kind: 'glued' };

interface ArrowRun {
  readonly start: number;
  readonly end: number;
}

function arrowGrouped(arrows: readonly (ArrowRow | undefined)[], index: number): boolean {
  return arrows[index - 1] !== undefined || arrows[index + 1] !== undefined;
}

function moveOf(
  row: JunctionRow,
  arrow: ArrowRow | undefined,
  arrows: readonly (ArrowRow | undefined)[],
  index: number,
): Move {
  if (row.continues) return { kind: 'held' };
  if (arrow === undefined) return { kind: 'normal' };
  const grouped = arrowGrouped(arrows, index);
  if (grouped && arrow.fixed && arrow.start < row.junctionEnd) return { kind: 'held' };
  if (!grouped || arrow.start < row.junctionEnd) return { kind: 'normal' };
  if (arrow.start === row.junctionEnd) return { kind: 'glued' };
  const between = row.line.slice(row.junctionEnd, arrow.start);
  if (!arrow.fixed && /^ +$/.test(between)) return { kind: 'spaced', gap: between.length };
  return { kind: 'held' };
}

function targetOf(rows: readonly JunctionRow[], moves: readonly Move[]): number | undefined {
  const held = [
    ...new Set(rows.flatMap((row, offset) => (moves[offset]?.kind === 'held' ? [row.corner] : []))),
  ];
  if (held.length > 1) return undefined;
  return held[0] ?? Math.max(...rows.map((row) => row.corner), ...rows.map((row) => row.end));
}

function normalLine(row: JunctionRow, target: number): string | undefined {
  if (row.end > target) return undefined;
  const gap = target - visualWidth(row.left) - visualWidth(row.arm);
  return row.left + ' '.repeat(gap) + row.rest;
}

function spacedLine(
  row: JunctionRow,
  arrow: ArrowRow,
  target: number,
  gap: number,
): string | undefined {
  const move = target - row.corner;
  if (move < 0 || move > gap - 1) return undefined;
  const shaftStart = row.junctionEnd - row.arm.length;
  const beforeArrow = row.line.slice(shaftStart, arrow.start);
  return (
    row.line.slice(0, shaftStart) +
    ' '.repeat(move) +
    beforeArrow.slice(0, beforeArrow.length - move) +
    row.line.slice(arrow.start)
  );
}

function gluedLine(row: JunctionRow, target: number): string | undefined {
  const move = target - row.corner;
  if (move < 0) return undefined;
  const shaftStart = row.junctionEnd - row.arm.length;
  return row.line.slice(0, shaftStart) + ' '.repeat(move) + row.line.slice(shaftStart);
}

function lineFor(
  row: JunctionRow,
  arrow: ArrowRow | undefined,
  move: Move,
  target: number,
): string | undefined {
  if (move.kind === 'held') return row.line;
  if (move.kind === 'normal') return normalLine(row, target);
  if (move.kind === 'glued') return gluedLine(row, target);
  return arrow === undefined ? undefined : spacedLine(row, arrow, target, move.gap);
}

function proposedLines(
  rows: readonly JunctionRow[],
  arrows: readonly (ArrowRow | undefined)[],
  start: number,
  moves: readonly Move[],
  target: number,
): readonly string[] | undefined {
  const lines = rows.map((row, offset) =>
    lineFor(row, arrows[start + offset], moves[offset] ?? { kind: 'held' }, target),
  );
  return lines.some((line) => line === undefined)
    ? undefined
    : lines.filter((line): line is string => line !== undefined);
}

function runStart(arrows: readonly (ArrowRow | undefined)[], index: number): number {
  return index > 0 && arrows[index - 1] !== undefined ? runStart(arrows, index - 1) : index;
}

function runEnd(arrows: readonly (ArrowRow | undefined)[], index: number): number {
  return arrows[index + 1] !== undefined ? runEnd(arrows, index + 1) : index + 1;
}

function gluedRuns(
  arrows: readonly (ArrowRow | undefined)[],
  start: number,
  moves: readonly Move[],
): readonly ArrowRun[] {
  const runs = moves.flatMap((move, offset) =>
    move.kind === 'glued'
      ? [{ start: runStart(arrows, start + offset), end: runEnd(arrows, start + offset) }]
      : [],
  );
  return runs.filter(
    (run, index) =>
      runs.findIndex((other) => other.start === run.start && other.end === run.end) === index,
  );
}

function updatedRow(
  index: number,
  start: number,
  lines: readonly string[],
  arrows: readonly (ArrowRow | undefined)[],
  helpers: JunctionHelpers,
): ArrowRow | undefined {
  const arrow = arrows[index];
  if (index < start || index >= start + lines.length) return arrow;
  const line = lines[index - start];
  return line === undefined || arrow === undefined ? arrow : (helpers.arrowRow(line) ?? arrow);
}

function headsStayShared(before: readonly ArrowRow[], after: readonly ArrowRow[]): boolean {
  return before.every((row, index) =>
    before.every(
      (other, offset) =>
        index === offset || row.head !== other.head || after[index]?.head === after[offset]?.head,
    ),
  );
}

function gluedRunOk(
  run: ArrowRun,
  start: number,
  lines: readonly string[],
  arrows: readonly (ArrowRow | undefined)[],
  helpers: JunctionHelpers,
): boolean {
  const before = Array.from(
    { length: run.end - run.start },
    (_, offset) => arrows[run.start + offset],
  );
  if (before.some((row) => row === undefined)) return false;
  const rows = before.filter((row): row is ArrowRow => row !== undefined);
  const after = rows.map(
    (row, offset) => updatedRow(run.start + offset, start, lines, arrows, helpers) ?? row,
  );
  if (!headsStayShared(rows, after)) return false;
  const aligned = helpers.alignArrowRows(after);
  return aligned === undefined || aligned.every((line, offset) => line === after[offset]?.line);
}

export function alignJunctionGroupExtended(
  rows: readonly JunctionRow[],
  arrows: readonly (ArrowRow | undefined)[],
  start: number,
  helpers: JunctionHelpers,
): readonly string[] | undefined {
  const corners = rows.map((row) => row.corner);
  const difference = Math.max(...corners) - Math.min(...corners);
  if (difference < 1 || difference > 3) return undefined;
  const moves = rows.map((row, offset) =>
    moveOf(row, arrows[start + offset], arrows, start + offset),
  );
  const target = targetOf(rows, moves);
  if (target === undefined) return undefined;
  const lines = proposedLines(rows, arrows, start, moves, target);
  if (lines === undefined) return undefined;
  const held: Move = { kind: 'held' };
  const moving = moves.map((move, offset) =>
    move.kind === 'glued' && rows[offset]?.corner === target ? held : move,
  );
  const runs = gluedRuns(arrows, start, moving);
  if (runs.length === 0) return lines;
  if (!rows.some((row) => !hasFlowArrow(row.line))) return undefined;
  return runs.every((run) => gluedRunOk(run, start, lines, arrows, helpers)) ? lines : undefined;
}
