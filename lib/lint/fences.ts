// lib/lint/fences.ts — the one fence model shared by the linter and autofix,
// following CommonMark for backtick fences. Outside a block a line opens one
// when, after leading whitespace, it starts with a run of 3 or more backticks;
// the rest of the line (trimmed) is the info string, which cannot hold a
// backtick (```npm ci``` in prose is inline code, not a fence), and a non-empty
// info string makes the block "tagged" (```ts, ```bash, ```mermaid, ```text,
// ```c++, ``` ts, ```ts title="a.ts"), which holds code or another format.
// Inside a block only a line made of backticks alone, at least as many as the
// opening run, closes it; any other line, including ```ts inside ```markdown,
// is content. `~~~` is not a fence here. The linter checks plain blocks and
// skips tagged ones; autofix never rewrites a tagged block.

export interface FenceState {
  // Length of the opening backtick run; 0 outside a block.
  readonly ticks: number;
  readonly tagged: boolean;
}

export const OUTSIDE_FENCE: FenceState = Object.freeze({ ticks: 0, tagged: false });

export function advanceFence(
  state: FenceState,
  line: string,
): { readonly state: FenceState; readonly fenceLine: boolean } {
  const trimmed = line.trim();
  if (state.ticks > 0) {
    const closes = /^`{3,}$/.test(trimmed) && trimmed.length >= state.ticks;
    return closes ? { state: OUTSIDE_FENCE, fenceLine: true } : { state, fenceLine: false };
  }
  const open = /^(`{3,})([^`]*)$/.exec(trimmed);
  if (open === null) return { state, fenceLine: false };
  const [, run = '', info = ''] = open;
  return { state: { ticks: run.length, tagged: info.trim() !== '' }, fenceLine: true };
}

// The block a line opens when it sits outside any block, or undefined.
export function fenceOpening(line: string): FenceState | undefined {
  const step = advanceFence(OUTSIDE_FENCE, line);
  return step.fenceLine ? step.state : undefined;
}

// Index of the next fence line (one that opens or closes a block) at or after
// `from`, or lines.length if none. `state` is the fence state at `from`. The
// parser reads a block up to its closing line with it; autofix bounds frame
// detection to one fence-free segment, so a frame never spans a fence boundary.
/* eslint-disable feynman/no-local-mutation -- Forward cursor returns at the next fence without
   materializing and searching a suffix copy. Test: tests/autofix.test.ts. */
export function nextFenceLine(lines: readonly string[], from: number, state: FenceState): number {
  for (let k = from; k < lines.length; k++) {
    const line = lines[k];
    if (line !== undefined && advanceFence(state, line).fenceLine) return k;
  }
  return lines.length;
}
/* eslint-enable feynman/no-local-mutation */

// True for a line inside a block that autofix must leave alone: any block when
// the caller does not process fences, a tagged block always.
export function isProtectedFenceBody(state: FenceState, processFenced: boolean): boolean {
  return state.ticks > 0 && (!processFenced || state.tagged);
}

// Lines of a Markdown text for the linter: CRLF, CR and LF each end a line, so a
// trailing \r never widens a row and line numbers match what an editor shows.
export function splitLines(text: string): string[] {
  return text.split(/\r\n?|\n/);
}
