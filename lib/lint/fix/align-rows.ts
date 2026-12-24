import { flowArrowSpan, hasExactlyOneArrow, hasFlowArrow } from '../syntax/arrows.ts';
import { advanceFence, isProtectedFenceBody, OUTSIDE_FENCE } from '../syntax/fences.ts';
import { visualWidth } from '../width.ts';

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
const MAX_ARROW_HEAD_SPREAD = 3;
const MIN_SEPARATOR_WIDTH = 3;

export function continuesConnector(line: string, index: number): boolean {
  return CONNECTOR_RE.test(line.slice(0, index));
}

export interface ArrowRow {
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

export function arrowRow(line: string): ArrowRow | undefined {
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

export function alignArrowRows(rows: readonly ArrowRow[]): string[] | undefined {
  const heads = rows.map((row) => row.head);
  if (Math.max(...heads) - Math.min(...heads) > MAX_ARROW_HEAD_SPREAD) return undefined;
  const fixedHeads = [...new Set(rows.filter((row) => row.fixed).map((row) => row.head))];
  const moving = rows.filter((row) => !row.fixed);
  const column = fixedHeads[0] ?? Math.max(...moving.map((row) => row.end));
  if (fixedHeads.length > 1 || moving.some((row) => row.end > column)) return undefined;
  return rows.map((row) =>
    row.fixed ? row.line : row.left + ' '.repeat(1 + column - row.end) + row.rest,
  );
}

// The run of defined rows that starts at `at`.
export function regionAt<Row>(rows: readonly (Row | undefined)[], at: number): readonly Row[] {
  const region: Row[] = [];
  for (let row = rows[at]; row !== undefined; row = rows[at + region.length]) region.push(row);
  return region;
}

// Build a set of line indices that should be skipped for new-pattern fixes:
// fence lines, protected fence bodies and frame lines.
export function buildSkipSet(
  lines: readonly string[],
  processFenced: boolean,
): ReadonlySet<number> {
  const skip = new Set<number>();
  let fence = OUTSIDE_FENCE;
  for (const [i, line] of lines.entries()) {
    const step = advanceFence(fence, line);
    fence = step.state;
    const shouldSkip =
      step.fenceLine || isProtectedFenceBody(fence, processFenced) || /^\s*[┌└│]/.test(line);
    if (shouldSkip) skip.add(i);
  }
  return skip;
}

// The skip set holds tree branches such as `└──→ a` as frame lines; here a
// skipped row stays in its region only when it is a fixed arrow row.
export function arrowRows(
  lines: readonly string[],
  skipped: (index: number) => boolean,
): readonly (ArrowRow | undefined)[] {
  return lines.map((line, index) => {
    const row = arrowRow(line);
    return skipped(index) && row?.fixed !== true ? undefined : row;
  });
}

export function alignRowRegions<Row>(
  lines: readonly string[],
  rows: readonly (Row | undefined)[],
  alignRegion: (
    region: readonly Row[],
    startIndex: number,
    result: readonly string[],
  ) => readonly string[] | undefined,
): string {
  const result = [...lines];
  let i = 0;
  while (i < lines.length) {
    const region = regionAt(rows, i);
    const aligned = region.length >= 2 ? alignRegion(region, i, result) : undefined;
    if (aligned !== undefined) result.splice(i, aligned.length, ...aligned);
    i += Math.max(region.length, 1);
  }
  return result.join('\n');
}

export function detectAndFixArrows(text: string, processFenced: boolean): string {
  if (!hasFlowArrow(text)) return text;
  const lines = text.split('\n');
  const skip = buildSkipSet(lines, processFenced);
  const rows = arrowRows(lines, (index) => skip.has(index));
  return alignRowRegions(lines, rows, (region) => alignArrowRows(region));
}

// ---------------------------------------------------------------------------
// Pattern C — separator length normalization
// Collects all `─`-only lines (≥3 chars) in the document (global pass).
// Requires ≥2 such lines; normalizes all to the document-maximum length.
// Guards: skips fenced blocks and frame border lines.
// ---------------------------------------------------------------------------

const SEP_RE = /^─{3,}$/;

function isSeparatorLine(line: string): boolean {
  const trimmed = line.trim();
  return SEP_RE.test(trimmed) && trimmed.length >= MIN_SEPARATOR_WIDTH;
}

export function detectAndFixSeparators(text: string, processFenced: boolean): string {
  if (!text.includes('─')) return text;
  const lines = text.split('\n');
  const skip = buildSkipSet(lines, processFenced);
  const sepIndices = lines.flatMap((line, index) =>
    !skip.has(index) && isSeparatorLine(line) ? [index] : [],
  );
  if (sepIndices.length < 2) return text;
  const maxLen = Math.max(...sepIndices.map((i) => visualWidth(lines[i]?.trim() ?? '')));
  const sepSet = new Set(sepIndices);
  const separator = '─'.repeat(maxLen);
  return lines
    .map((line, index) => (sepSet.has(index) ? (/^(\s*)/.exec(line)?.[1] ?? '') + separator : line))
    .join('\n');
}
