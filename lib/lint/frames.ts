// lib/lint/frames.ts — the one frame pairing used by lint rules and autofix.
// A frame is an opening row and the nearest later closing row with the same
// key. A frame inside an earlier closed frame is skipped, so frames come in
// source order and do not overlap.

export interface FramePair<K> {
  /** 0-based index of the opening row. */
  readonly topLi: number;
  /** 0-based index of the closing row; -1 when no later row closes it. */
  readonly closeLi: number;
  readonly key: K;
}

/**
 * Pair rows with one walk back and one walk forward. `opens` and `closes`
 * give a row's key, or undefined when the row does not open or close a frame.
 */
/* eslint-disable feynman/no-local-mutation -- One walk back records the nearest later closer for
   each key in a local map, one walk forward yields frames with a cursor that skips frames inside a
   closed frame, so every row is read twice. Test: tests/lint-bounded-work.test.ts. */
export function* pairFrames<K>(
  lines: readonly string[],
  opens: (line: string) => K | undefined,
  closes: (line: string) => K | undefined,
): Generator<FramePair<K>, void, unknown> {
  const nearestCloser = new Map<K, number>();
  const pairs: FramePair<K>[] = [];
  // Walking back makes the nearest later closer known for each key. A row is
  // paired as an opener before it is recorded as a closer.
  for (let li = lines.length - 1; li >= 0; li--) {
    const line = lines[li] ?? '';
    const key = opens(line);
    if (key !== undefined) pairs.push({ topLi: li, closeLi: nearestCloser.get(key) ?? -1, key });
    const closeKey = closes(line);
    if (closeKey !== undefined) nearestCloser.set(closeKey, li);
  }
  let cursor = 0;
  for (const pair of pairs.toReversed()) {
    if (pair.topLi < cursor) continue;
    yield pair;
    cursor = pair.closeLi === -1 ? pair.topLi + 1 : pair.closeLi + 1;
  }
}
/* eslint-enable feynman/no-local-mutation */

export interface FrameInfo {
  readonly topLi: number;
  readonly closeLi: number;
  /** Whitespace-only prefix of the opener (the indent string). */
  readonly indent: string;
  /** Fully bordered rows between opener and closer, or after an unclosed opener. */
  readonly inner: readonly string[];
}

// A whole-row opener `┌─…─┐`, titled or not, and a whole-row closer `└─…┘`,
// including `└┘`; both are keyed by their indent.
const TOP_RE = /^(\s*)┌─[^┌\n]*┐\s*$/;
const BOT_RE = /^(\s*)└─*┘\s*$/;
const INNER_RE = /^\s*│.*│\s*$/;

/** The indent of a whole-row frame opener, or undefined for any other row. */
export function frameIndent(line: string): string | undefined {
  return TOP_RE.exec(line)?.[1];
}

/** True for a whole-row closing border `└─…─┘`, and false for a tree branch. */
export function isBottomBorderRow(line: string): boolean {
  return BOT_RE.test(line);
}

/** Whole-row frames keyed by indent, in source order. */
/* eslint-disable feynman/no-local-mutation -- Each yielded frame declares one local memo slot for
   its inner rows; pairing and order come from pairFrames. Test: tests/lint-bounded-work.test.ts.
   Nested inner: The accessor filters the frame rows once and memoizes them, so the overlapping rows
   after unclosed openers are read only on request. Test: tests/lint-bounded-work.test.ts. */
export function* iterateFrames(lines: readonly string[]): Generator<FrameInfo, void, unknown> {
  const closes = (line: string) => BOT_RE.exec(line)?.[1];
  for (const { topLi, closeLi, key } of pairFrames(lines, frameIndent, closes)) {
    const end = closeLi === -1 ? lines.length : closeLi;
    let inner: readonly string[] | undefined;
    yield {
      topLi,
      closeLi,
      indent: key,
      // Rows after unclosed openers overlap, so they are read only on request.
      get inner() {
        inner ??= lines.slice(topLi + 1, end).filter((row) => INNER_RE.test(row));
        return inner;
      },
    };
  }
}
/* eslint-enable feynman/no-local-mutation */
