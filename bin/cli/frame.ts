// bin/cli/frame.ts — closed ┌─ title ─┐ frame renderer for console banners.
// Width comes from the longest row (terminal columns, ANSI-safe), so the top
// border, every content row and the bottom border end in the same column.

import { visualWidth } from '../../lib/lint/width.ts';

const DEFAULT_MIN_INNER_WIDTH = 48;

/**
 * Render a titled frame as lines: top border, rows closed with │, bottom border.
 * @param title Text placed in the top border after "┌─ ".
 * @param rows Content rows; may carry ANSI colour sequences.
 * @param minInnerWidth Lower bound for the width between the corner columns.
 * @returns Lines whose terminal width is identical.
 */
export function renderFrame(
  title: string,
  rows: readonly string[],
  minInnerWidth: number = DEFAULT_MIN_INNER_WIDTH,
): readonly string[] {
  const head = `─ ${title} `;
  const widest = rows.reduce((max, row) => Math.max(max, visualWidth(row) + 2), 0);
  const inner = Math.max(widest, visualWidth(head) + 1, minInnerWidth);
  const body = rows.map((row) => `│ ${row}${' '.repeat(inner - 1 - visualWidth(row))}│`);
  return [`┌${head}${'─'.repeat(inner - visualWidth(head))}┐`, ...body, `└${'─'.repeat(inner)}┘`];
}

/** Print a closed frame to stdout, one console.log call per line. */
export function printFrame(
  title: string,
  rows: readonly string[],
  minInnerWidth: number = DEFAULT_MIN_INNER_WIDTH,
): void {
  for (const line of renderFrame(title, rows, minInnerWidth)) console.log(line);
}
