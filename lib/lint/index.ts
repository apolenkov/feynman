// lib/lint/index.ts — diagram linter orchestrator
// lint(markdown, options) => {issues, passed}
// format(issues, mode) => string
// Zero deps. ESM only.

import { parse } from './parser.ts';
import type { ASTNode, Issue } from './rules.ts';
import * as rules from './rules.ts';

export type { Issue } from './rules.ts';

export interface LintOptions {
  readonly rules?: readonly string[];
}

export interface LintResult {
  readonly issues: readonly Issue[];
  readonly passed: boolean;
}

// ---------------------------------------------------------------------------
// Rule registry — single source of truth for id, scope, fn, and description.
// Exported so that tests and hooks can derive rule lists without hard-coding.
// ---------------------------------------------------------------------------

export type RuleScope = 'pernode' | 'fulltext';

interface RuleEntryBase {
  readonly id: string;
  readonly description: string;
}

export interface PerNodeRuleEntry extends RuleEntryBase {
  readonly scope: 'pernode';
  readonly fn: (node: ASTNode, fullText: string) => readonly Issue[];
}

export interface FullTextRuleEntry extends RuleEntryBase {
  readonly scope: 'fulltext';
  readonly fn: (fullText: string) => readonly Issue[];
}

export type RuleEntry = PerNodeRuleEntry | FullTextRuleEntry;

/**
 * Canonical registry of all 15 lint rules (L01–L15).
 * Descriptions are part of the CLI's stable diagnostic output.
 */
const ruleEntries: readonly RuleEntry[] = [
  {
    id: 'L01',
    scope: 'pernode',
    fn: (node) => rules.L01_box_closure(node),
    description:
      'Box closure: every ┌─...─┐ opening must have a matching └─...─┘ at the same column',
  },
  {
    id: 'L02',
    scope: 'pernode',
    fn: (node) => rules.L02_tree_chars(node),
    description: 'Tree chars: last child must use └── not ├──',
  },
  {
    id: 'L03',
    scope: 'pernode',
    fn: (node) => rules.L03_arrow_style(node),
    description: 'Arrow style: use only one arrow style per diagram (-->, →, ─→, or ──>)',
  },
  {
    id: 'L04',
    scope: 'pernode',
    fn: (node) => rules.L04_column_widths(node),
    description: 'Column widths: all table rows must have the same number of columns',
  },
  {
    id: 'L05',
    scope: 'pernode',
    fn: (node) => rules.L05_flow_integrity(node),
    description:
      'Flow integrity: two [Box] tokens on the same line must have a complete connection between them',
  },
  {
    id: 'L06',
    scope: 'pernode',
    fn: (node) => rules.L06_priority_scale(node),
    description: 'Priority scale: if ▲ appears, ▼ must also appear (and vice versa)',
  },
  {
    id: 'L07',
    scope: 'fulltext',
    fn: (fullText) => rules.L07_no_mermaid_mix(fullText),
    description:
      'Mermaid+ASCII mix: use either Mermaid or ASCII diagrams, not both in the same response',
  },
  {
    id: 'L08',
    scope: 'pernode',
    fn: (node) => rules.L08_frame_width(node),
    description: 'Frame width: all rows inside a ┌─ frame must have the same display width',
  },
  {
    id: 'L09',
    scope: 'pernode',
    fn: (node) => rules.L09_right_edge_alignment(node),
    description:
      'Right-edge alignment: every inner │ and bottom ┘ must land at the same visual column as the top ┐',
  },
  {
    id: 'L10',
    scope: 'fulltext',
    fn: (fullText) => rules.L10_mixed_script(fullText),
    description: 'Mixed-script: avoid mixing Cyrillic and Latin characters within a single token',
  },
  {
    id: 'L11',
    scope: 'pernode',
    fn: (node) => rules.L11_overdecoration(node),
    description: 'Overdecoration: frames with ≤5 items should use a dot-leader list instead',
  },
  {
    id: 'L12',
    scope: 'pernode',
    fn: (node) => rules.L12_token_budget(node),
    description:
      'Token budget: padding-dominated frame (padding > content) — consider a lighter visual',
  },
  {
    id: 'L13',
    scope: 'pernode',
    fn: (node) => rules.L13_double_wrap(node),
    description:
      'Double wrap: tree inside a frame — tree indentation already conveys hierarchy; drop the frame',
  },
  {
    id: 'L14',
    scope: 'pernode',
    fn: (node, fullText) => rules.L14_blank_line_separation(node, fullText),
    description:
      'Blank-line separation: fenced diagram blocks should have a blank line before and after',
  },
  {
    id: 'L15',
    scope: 'pernode',
    fn: (node) => rules.L15_homogeneous_frame(node),
    description:
      'Homogeneous frame: frame wraps uniform content (bullets/kv/prose) — consider plain format',
  },
];

export const RULE_REGISTRY: readonly RuleEntry[] = Object.freeze(
  ruleEntries.map((entry) => Object.freeze(entry)),
);

/** Flat map from rule id → description, derived from RULE_REGISTRY. */
export const RULE_DESCRIPTIONS: Readonly<Record<string, string>> = Object.freeze(
  Object.fromEntries(RULE_REGISTRY.map((r) => [r.id, r.description])),
);

/** Ordered list of all rule IDs, derived from RULE_REGISTRY (self-maintaining). */
export const RULE_IDS: readonly string[] = Object.freeze(RULE_REGISTRY.map((r) => r.id));

// ---------------------------------------------------------------------------

function executionFailure(entry: RuleEntry, line: number, error: unknown): Issue {
  return {
    rule: entry.id,
    severity: 'error',
    line,
    column: 1,
    message: `Rule execution failed: ${error instanceof Error ? error.message : String(error)}`,
  };
}

function runPerNode(entry: PerNodeRuleEntry, node: ASTNode, markdown: string): readonly Issue[] {
  try {
    return entry.fn(node, markdown);
  } catch (error: unknown) {
    return [executionFailure(entry, node.startLine, error)];
  }
}

function runFullText(entry: FullTextRuleEntry, markdown: string): readonly Issue[] {
  try {
    return entry.fn(markdown);
  } catch (error: unknown) {
    return [executionFailure(entry, 1, error)];
  }
}

function runRuleEntry(
  entry: RuleEntry,
  ast: readonly ASTNode[],
  markdown: string,
): readonly Issue[] {
  return entry.scope === 'pernode'
    ? ast.flatMap((node) => runPerNode(entry, node, markdown))
    : runFullText(entry, markdown);
}

/**
 * Lint a markdown string for ASCII diagram issues.
 * @param {string} markdown
 * @param {LintOptions} [options] - optional rule filter
 * @returns {LintResult}
 */
export function lint(markdown: unknown, options?: LintOptions): LintResult {
  if (typeof markdown !== 'string') {
    return { issues: [], passed: true };
  }

  const enabledRules = options?.rules;
  const ast = parse(markdown);
  const allIssues = RULE_REGISTRY.filter(
    (entry) => enabledRules === undefined || enabledRules.includes(entry.id),
  ).flatMap((entry) => runRuleEntry(entry, ast, markdown));

  // Sort into source order (line, then column, then rule id) so output is
  // deterministic and reads top-to-bottom regardless of registry dispatch
  // order. Array.prototype.toSorted is stable, so equal keys keep insertion order.
  const sortedIssues = allIssues.toSorted(
    (a, b) => a.line - b.line || a.column - b.column || a.rule.localeCompare(b.rule),
  );

  const errorCount = sortedIssues.filter((i) => i.severity === 'error').length;
  return { issues: sortedIssues, passed: errorCount === 0 };
}

interface FormatPalette {
  readonly reset: string;
  readonly red: string;
  readonly yellow: string;
  readonly bold: string;
}

const PLAIN_PALETTE: FormatPalette = { reset: '', red: '', yellow: '', bold: '' };
const ANSI_PALETTE: FormatPalette = {
  reset: '\x1b[0m',
  red: '\x1b[31m',
  yellow: '\x1b[33m',
  bold: '\x1b[1m',
};

function formatGccLine(iss: Issue, file: string, palette: FormatPalette): string {
  const color = iss.severity === 'error' ? palette.red : palette.yellow;
  return `${file}:${String(iss.line)}:${String(iss.column)}: ${color}${palette.bold}${iss.rule} ${iss.severity}${palette.reset} ${iss.message}`;
}

/**
 * Format issues for output.
 * @param {Issue[]} issues
 * @param {'gcc'|'json'} mode
 * @param {string} [filename] - for gcc mode
 * @param {boolean} [useColor] - ANSI color for TTY
 * @returns {string}
 */
export function format(
  issues: readonly Issue[],
  mode: 'gcc' | 'json',
  ...options: readonly [filename?: string, useColor?: boolean]
): string {
  if (mode === 'json') {
    return JSON.stringify(issues, null, 2);
  }

  // gcc mode: <file>:<line>:<col>: L0X severity message
  if (issues.length === 0) return '';

  const [filename, useColor] = options;
  const palette = useColor === true ? ANSI_PALETTE : PLAIN_PALETTE;
  const file = filename ?? '<input>';

  return issues.map((iss) => formatGccLine(iss, file, palette)).join('\n');
}
