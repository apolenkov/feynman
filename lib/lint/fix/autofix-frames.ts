import { STATE_MARKER_RE } from '../markers.ts';
import { arrowStart, hasFlowArrow } from '../syntax/arrows.ts';
import { visualWidth } from '../width.ts';

const MIN_LEADER_GAP = 4;
const MAX_TERMINAL_COLS = 80;
const DEFAULT_LEADER_PADDING = 6;
const MIN_DOT_LEADER_DOTS = 3;
const MAX_L11_ITEMS = 5;
const MIN_TABLE_BARS_PER_ROW = 3;

// Strip indent prefix and the outer │ chars from an inner line. Returns the
// raw cell content without trailing space.
function unwrapInner(line: string, indent: string): string {
  const withoutIndent = indent && line.startsWith(indent) ? line.slice(indent.length) : line;
  // Drop leading │ and trailing │ (the latter may have padding before it).
  return withoutIndent.replace(/^│/, '').replace(/\s*│\s*$/, '');
}

export interface FrameNodeFull {
  readonly kind?: string;
  readonly top: string;
  readonly inner: readonly string[];
  readonly bottom: string;
  readonly indent: string;
}

function titleFromTop(top: string): string | null {
  const left = top.indexOf('┌');
  const right = top.lastIndexOf('┐');
  if (left === -1 || right <= left) return null;
  const topInner = top.slice(left + 1, right);
  if (/^─+$/.test(topInner)) return null;
  const title = topInner.replace(/^─+/, '').replace(/─+$/, '').trim();
  return title.length === 0 ? null : title;
}

function formatTopBar(indent: string, titleSegment: string | null, width: number): string {
  if (titleSegment === null) return `${indent}┌${'─'.repeat(width)}┐`;
  const trailing = '─'.repeat(Math.max(1, width - visualWidth(titleSegment)));
  return `${indent}┌${titleSegment}${trailing}┐`;
}

export function autofixFrame(node: FrameNodeFull): string {
  const indent = node.indent;
  const inner = node.inner.map((line) => unwrapInner(line, indent));
  // Compute target inner width using full topInner visual width so titled tops
  // like `┌─ Title ─┐` don't collapse to a dash-count that ignores the title.
  const topInner = node.top.slice(node.top.indexOf('┌') + 1, node.top.lastIndexOf('┐'));
  const title = titleFromTop(node.top);
  const titleSegment = title === null ? null : `─ ${title} `;
  const width = Math.max(
    1,
    visualWidth(topInner),
    titleSegment === null ? 0 : visualWidth(titleSegment) + 1,
    ...inner.map(visualWidth),
  );
  const top = formatTopBar(indent, titleSegment, width);
  const bot = `${indent}└${'─'.repeat(width)}┘`;
  const fixed = inner.map((content) => {
    const pad = ' '.repeat(Math.max(0, width - visualWidth(content)));
    return `${indent}│${content}${pad}│`;
  });
  return [top, ...fixed, bot].join('\n');
}

interface PatternRow {
  readonly kind: 'pattern';
  readonly label: string;
  readonly state: string;
}

interface BulletRow {
  readonly kind: 'bullet';
  readonly content: string;
}

type RowKind = PatternRow | BulletRow;

function classifyDotLeaderRow(content: string): RowKind {
  const re = new RegExp(STATE_MARKER_RE.source, STATE_MARKER_RE.flags);
  const stateMatch = re.exec(content);
  if (!stateMatch) return { kind: 'bullet', content };
  const matchedState = stateMatch[0].trim();
  const glyphIndex = content.search(/[✓✗◐⌛→←]/u);
  // A `→` state keeps its shaft: `──→ Queue`, not `→ Queue` after a `──` label.
  // Other markers start at the glyph; the shaft of `←` follows it.
  const glyphStart = content[glyphIndex] === '→' ? arrowStart(content, glyphIndex) : glyphIndex;
  const stateIndex = glyphIndex === -1 ? content.lastIndexOf(matchedState) : glyphStart;
  const state = content.slice(stateIndex).trim();
  // Label = everything before state, with trailing dots/whitespace stripped.
  const label = content.slice(0, stateIndex).replace(/[\s.]+$/, '');
  return label ? { kind: 'pattern', label, state } : { kind: 'bullet', content };
}

function formatMixedBullets(
  indent: string,
  titleLine: readonly string[],
  rows: readonly RowKind[],
): string {
  return [
    ...titleLine,
    ...rows.map((row) => {
      const text = row.kind === 'pattern' ? `${row.label} ${row.state}` : row.content;
      return `${indent}- ${text}`;
    }),
  ].join('\n');
}

function formatDotLeaderRows(
  indent: string,
  titleLine: readonly string[],
  patternRows: readonly PatternRow[],
): string {
  const labelMax = Math.max(...patternRows.map((row) => visualWidth(row.label)));
  const stateMax = Math.max(...patternRows.map((row) => visualWidth(row.state)));
  const indentWidth = visualWidth(indent);
  // Want at least 4 dots so the leader is visible; expand on wide content,
  // capped so the row fits a typical 80-col terminal accounting for indent.
  const wantWidth = labelMax + MIN_LEADER_GAP + stateMax;
  const maxRowWidth = Math.min(
    MAX_TERMINAL_COLS - indentWidth,
    Math.max(wantWidth, labelMax + stateMax + DEFAULT_LEADER_PADDING),
  );
  const dotsCount = Math.max(MIN_DOT_LEADER_DOTS, maxRowWidth - labelMax - stateMax - 2);
  const dots = '.'.repeat(dotsCount);

  return [
    ...titleLine,
    ...patternRows.map((row) => {
      const labelPad = ' '.repeat(Math.max(0, labelMax - visualWidth(row.label)));
      return `${indent}${row.label}${labelPad} ${dots} ${row.state}`;
    }),
  ].join('\n');
}

/**
 * Convert a frame node (≤5 inner lines, no tree, no embedded table) to a
 * dot-leader list. Each inner line becomes one row:
 *   - "<label>  <state>" pattern → "<label> <dots> <state>" column-aligned
 *   - free-form prose             → "- <content>" bullet
 * Border lines stripped. Indentation preserved.
 */
export function autofixFrameToDotLeader(node: FrameNodeFull): string {
  const indent = node.indent;
  const rows = node.inner.map((line) => classifyDotLeaderRow(unwrapInner(line, indent).trim()));
  const title = titleFromTop(node.top);
  const titleLine = title === null ? [] : [indent + title];
  const patternRows = rows.filter((row): row is PatternRow => row.kind === 'pattern');
  if (patternRows.length !== rows.length) {
    return formatMixedBullets(indent, titleLine, rows);
  }
  return formatDotLeaderRows(indent, titleLine, patternRows);
}

// Eligibility check for L11 dot-leader autofix. Matches L11_overdecoration
// whitelist exactly (lib/lint/checks/frame-economy.ts).
export function isL11Eligible(inner: readonly string[]): boolean {
  const count = inner.length;
  if (count < 1 || count > MAX_L11_ITEMS) return false;
  if (inner.some((line) => /[├└]──/.test(line))) return false;
  return !inner.some((line) => (line.match(/│/g) ?? []).length >= MIN_TABLE_BARS_PER_ROW);
}

// ---------------------------------------------------------------------------
// Pattern L15 — homogeneous frame → plain format
// ---------------------------------------------------------------------------
type FrameContentType = 'kv' | 'bullet' | 'prose' | 'status' | 'complex';

function isComplexFrameContent(stripped: readonly string[]): boolean {
  return (
    stripped.length === 0 ||
    stripped.some((line) => /[├└]──/.test(line)) ||
    stripped.some((line) => (line.match(/│/g) ?? []).length >= 2) ||
    stripped.some(hasFlowArrow)
  );
}

function isKeyValueRow(line: string): boolean {
  return /^[^:\n]+:\s+\S/.test(line) || /^[^—\n]+—\s+\S/.test(line);
}

function isProseRow(line: string): boolean {
  return line.length >= 2 && !/[├└┬┴┼]/.test(line);
}

function detectFrameContentType(stripped: readonly string[]): FrameContentType {
  if (isComplexFrameContent(stripped)) return 'complex';
  const stateRe = new RegExp(STATE_MARKER_RE.source, STATE_MARKER_RE.flags);
  if (stripped.every((line) => stateRe.test(line))) return 'status';
  if (stripped.every((line) => /^[-•*◦▸▹·]/.test(line))) return 'bullet';
  if (stripped.every(isKeyValueRow)) return 'kv';
  if (stripped.every(isProseRow)) return 'prose';
  return 'complex';
}

export function autofixFrameToPlain(node: FrameNodeFull): string {
  const indent = node.indent;
  const stripped = node.inner.map((line) => unwrapInner(line, indent).trim());
  // Require ≥2 inner lines — single-item frames are too ambiguous to convert.
  if (stripped.length < 2) return autofixFrame(node);
  const type = detectFrameContentType(stripped);
  if (type === 'complex' || type === 'status') return autofixFrame(node);

  const title = titleFromTop(node.top);
  const titleLine = title === null ? [] : [indent + title];
  const contentLines = stripped.map((line) => {
    const content = type === 'bullet' ? line.replace(/^[-•*◦▸▹·]\s*/, '') : line;
    return type === 'bullet' ? `${indent}- ${content}` : `${indent}${content}`;
  });
  return [...titleLine, ...contentLines].join('\n');
}
