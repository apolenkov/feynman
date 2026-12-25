import { type ASTNode, type Issue, issue } from '../lint-diagnostics.ts';
import { boxes } from '../syntax/boxes.ts';

export { L07_no_mermaid_mix } from './mermaid-rules.ts';

// ---------------------------------------------------------------------------
// L02 — Tree chars
// Last child must use └── not ├──
// Detect: line with ├── where the NEXT tree-level sibling doesn't exist
// (i.e. ├── is used as the last item in its group)
// ---------------------------------------------------------------------------
const TREE_BRANCH_RE = /^\s*(?:│\s*)*[├└]──/;

function isTreeSibling(next: string, prefix: string): boolean {
  return next.startsWith(`${prefix}├──`) || next.startsWith(`${prefix}└──`);
}

function endsTreeGroup(next: string, prefix: string): boolean {
  return next.trim() === '' || (TREE_BRANCH_RE.test(next) && !next.startsWith(prefix));
}

function hasNextTreeSibling(lines: readonly string[], startIndex: number, prefix: string): boolean {
  for (let lj = startIndex; lj < lines.length; lj++) {
    const next = lines[lj] ?? '';
    if (isTreeSibling(next, prefix)) return true;
    if (endsTreeGroup(next, prefix)) return false;
  }
  return false;
}

function treeBranchIssue(lines: readonly string[], li: number, baseLineNum: number): Issue[] {
  const line = lines[li] ?? '';
  const branchMatch = /^(\s*(?:│\s*)*)├──/.exec(line);
  if (!branchMatch) return [];
  const prefix = branchMatch[1] ?? '';
  if (hasNextTreeSibling(lines, li + 1, prefix)) return [];
  return [
    issue({
      rule: 'L02',
      severity: 'error',
      line: baseLineNum + li,
      column: prefix.length + 1,
      message: `Last tree child uses '├──' but should use '└──'`,
      suggestion: `Replace '├──' with '└──' for the last child in each group`,
    }),
  ];
}

function checkTreeChars(ast: ASTNode): Issue[] {
  if (ast.content.length === 0) return [];
  if (!ast.content.includes('├') && !ast.content.includes('└')) return [];
  const lines = ast.content.split('\n');
  return lines.flatMap((_, li) => treeBranchIssue(lines, li, ast.startLine));
}

// ---------------------------------------------------------------------------
// L03 — Arrow style
// Only ONE arrow style allowed per diagram.
// Allowed styles: -->, →, ─→, ──>, and seq-msg family (->> / -->>)
//
// Sequence family: ->> (sync call) and -->> (return) are two variants of ONE
// logical style. Both map to name 'seq-msg' so a normal sequence diagram that
// uses both does NOT trigger L03 mixed-styles.
//
// Pattern order matters — longest / most-specific first so that -->> is
// matched before --> (which would otherwise eat the first two dashes).
// ---------------------------------------------------------------------------
const ARROW_PATTERNS: readonly { readonly name: string; readonly re: RegExp }[] = [
  // seq-msg family: -->> first (return), then ->> (sync call, not tail of -->>)
  { name: 'seq-msg', re: /-{2}>>/ },
  { name: 'seq-msg', re: /(?<!-)->>/ },
  // The (?!>) lookahead ensures --> inside -->> isn't double-counted as a flow arrow.
  { name: '-->', re: /-{2}>(?!>)/ },
  { name: '→', re: /(?<![─-])→/ },
  { name: '─→', re: /─→/ },
  { name: '──>', re: /──>/ },
];

function matchedArrowStyles(line: string): readonly string[] {
  return ARROW_PATTERNS.filter(({ re }) => re.test(line)).map(({ name }) => name);
}

function collectArrowStyles(lines: readonly string[], baseLineNum: number): Map<string, number> {
  const found = new Map<string, number>();
  for (const [li, line] of lines.entries()) {
    const unseen = matchedArrowStyles(line).filter((style) => !found.has(style));
    for (const name of unseen) found.set(name, baseLineNum + li);
  }
  return found;
}

function checkArrowStyle(ast: ASTNode): Issue[] {
  if (ast.content.length === 0) return [];
  const found = collectArrowStyles(ast.content.split('\n'), ast.startLine);
  if (found.size <= 1) return [];

  const styles = [...found.entries()];
  const firstStyle = styles[0]?.[0] ?? '';
  return styles.slice(1).map(([name, lineNum]) =>
    issue({
      rule: 'L03',
      severity: 'error',
      line: lineNum,
      column: 1,
      message: `Mixed arrow styles: diagram uses '${firstStyle}' and '${name}' — pick one style`,
      suggestion: `Use a single arrow style throughout the diagram (e.g. '${firstStyle}' only)`,
    }),
  );
}

// ---------------------------------------------------------------------------
// L04 — Column widths (markdown table consistency)
// Rows | col | col | must have same column count
// Separator |---|---| must match column count
// ---------------------------------------------------------------------------
function isTableRowLine(line: string): boolean {
  const pipeCount = (line.match(/\|/g) ?? []).length;
  return (
    /^\s*\|/.test(line) && pipeCount >= 2 && (/\w/.test(line) || /^\s*\|[\s\-|:]+\|\s*$/.test(line))
  );
}

function countTableCols(line: string): number {
  // Split on unescaped pipes only: a `\|` inside a cell is GFM-escaped content.
  const parts = line.split(/(?<!\\)\|/);
  const start = (parts[0] ?? '').trim() === '' ? 1 : 0;
  const end = (parts.at(-1) ?? '').trim() === '' ? parts.length - 1 : parts.length;
  return end - start;
}

function isTableSeparatorRow(line: string): boolean {
  return /^\s*\|[\s\-|:]+\|?\s*$/.test(line);
}

function checkColumnWidths(ast: ASTNode): Issue[] {
  if (ast.content.length === 0 || !ast.content.includes('|')) return [];
  const tableLines = ast.content
    .split('\n')
    .flatMap((line, li) => (isTableRowLine(line) ? [{ li, line }] : []));
  if (tableLines.length < 2) return [];

  const referenceIndex = tableLines.findIndex(({ line }) => !isTableSeparatorRow(line));
  const reference = tableLines[referenceIndex];
  if (reference === undefined) return [];
  const refCols = countTableCols(reference.line);

  return tableLines.slice(referenceIndex + 1).flatMap(({ li, line }) => {
    const cols = countTableCols(line);
    if (cols === refCols) return [];
    const what = isTableSeparatorRow(line) ? 'separator' : 'row';
    return [
      issue({
        rule: 'L04',
        severity: 'error',
        line: ast.startLine + li,
        column: 1,
        message: `Table ${what} has ${String(cols)} columns but header has ${String(refCols)} columns`,
        suggestion: `Ensure all table rows and separators have ${String(refCols)} columns`,
      }),
    ];
  });
}

// ---------------------------------------------------------------------------
// L05 — Flow integrity
// Two [Box] tokens on same line require an explicit connection between them.
// Connections may be directed or intentionally undirected.
// ---------------------------------------------------------------------------
const BARE_CONNECTION_RE = /^\s*(?:(?:<-+>|<-+|-+>{1,2})|(?:←|↔|→|─+(?:→|>))|-{2,})\s*$/;
const CONNECTION_PREFIX_RE = /^<?-{2,}/;
// Try each dash run once, including in malformed connections with many runs.
const CONNECTION_SUFFIX_RE = /(?<!-)-{2,}>?$/;
const INVALID_CONNECTION_LABEL_RE = /[\r\n\u2028\u2029]|<-|->|←|↔|→|─>/;
const PARALLEL_BRANCH_COLUMN_RE = /^\s{3,}\+-{2}>\s*$/;

function isCompleteConnection(value: string): boolean {
  if (BARE_CONNECTION_RE.test(value)) return true;
  const connection = value.trim();
  const prefix = CONNECTION_PREFIX_RE.exec(connection)?.[0];
  const suffix = CONNECTION_SUFFIX_RE.exec(connection);
  if (prefix === undefined || suffix === null) return false;

  const gap = connection.slice(prefix.length, suffix.index);
  const label = gap.trim();
  if (label.length > 0) return !INVALID_CONNECTION_LABEL_RE.test(label);

  // Preserve dash-only captures when the boundary has a spare dash.
  return (
    suffix[0].startsWith('---') || (prefix.endsWith('---') && !/[^\r\n\u2028\u2029]/.test(gap))
  );
}

function hasUnconnectedBoxPair(
  line: string,
  labels: readonly { readonly start: number; readonly end: number }[],
): boolean {
  return labels.slice(0, -1).some((currentBox, bi) => {
    const nextBox = labels[bi + 1];
    if (nextBox === undefined) return false;
    const between = line.slice(currentBox.end, nextBox.start);
    // Pure whitespace (≥3 spaces) or parallel branch indicates separate columns.
    if (/^\s{3,}$/.test(between) || PARALLEL_BRANCH_COLUMN_RE.test(between)) return false;
    return !isCompleteConnection(between);
  });
}

function flowIntegrityLineIssue(line: string, docLine: number): Issue[] {
  const labels = [...boxes(line)];
  if (labels.length < 2 || !hasUnconnectedBoxPair(line, labels)) return [];
  const labelText = labels.map(({ start, end }) => line.slice(start, end)).join(', ');
  return [
    issue({
      rule: 'L05',
      severity: 'error',
      line: docLine,
      column: (labels[0]?.start ?? 0) + 1,
      message: `${String(labels.length)} boxes on same line with no connection between them: ${labelText}`,
      suggestion: `Add a connection (for example --, -->, or →) between consecutive boxes`,
    }),
  ];
}

function checkFlowIntegrity(ast: ASTNode): Issue[] {
  if (ast.content.length === 0 || !ast.content.includes('[')) return [];
  return ast.content
    .split('\n')
    .flatMap((line, li) => flowIntegrityLineIssue(line, ast.startLine + li));
}

// ---------------------------------------------------------------------------
// L06 — Priority scale
// If ▲ appears, ▼ must also appear (and vice versa)
// ---------------------------------------------------------------------------
const PRIORITY_MARKERS = {
  up: { present: '▲', missing: '▼', re: /^(\s*)▲\s+\S/, endLabel: 'low' },
  down: { present: '▼', missing: '▲', re: /^(\s*)▼\s+\S/, endLabel: 'high' },
} as const;

function priorityScaleIssue(
  lines: readonly string[],
  kind: keyof typeof PRIORITY_MARKERS,
  baseLineNum: number,
): Issue[] {
  const { present, missing, re, endLabel } = PRIORITY_MARKERS[kind];
  for (const [li, line] of lines.entries()) {
    const match = re.exec(line);
    if (match !== null) {
      return [
        issue({
          rule: 'L06',
          severity: 'warn',
          line: baseLineNum + li,
          column: (match[1] ?? '').length + 1,
          message: `Priority scale has '${present}' but missing '${missing}' — scales require both ends`,
          suggestion: `Add a '${missing}' marker to indicate the ${endLabel} end of the priority scale`,
        }),
      ];
    }
  }
  return [];
}

function checkPriorityScale(ast: ASTNode): Issue[] {
  if (ast.content.length === 0) return [];
  const hasUp = /^[\s]*▲\s+\S/m.test(ast.content);
  const hasDown = /^[\s]*▼\s+\S/m.test(ast.content);
  if (hasUp === hasDown) return [];
  return priorityScaleIssue(ast.content.split('\n'), hasUp ? 'up' : 'down', ast.startLine);
}

export {
  checkTreeChars as L02_tree_chars,
  checkArrowStyle as L03_arrow_style,
  checkColumnWidths as L04_column_widths,
  checkFlowIntegrity as L05_flow_integrity,
  checkPriorityScale as L06_priority_scale,
};
