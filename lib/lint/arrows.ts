// Token offsets are UTF-16 indices, as used by String.slice.
const FLOW_ARROWS = ['─→', '→', '──>', '-->'] as const;

/* eslint-disable feynman/no-local-mutation -- Retain the earliest complete token while scanning the
   fixed arrow list. Test: tests/diagram-properties.test.ts. */
function firstArrow(line: string, from: number): { index: number; length: number } | undefined {
  let first;
  for (const token of FLOW_ARROWS) {
    const index = line.indexOf(token, from);
    if (index !== -1 && (first === undefined || index < first.index))
      first = { index, length: token.length };
  }
  return first;
}
/* eslint-enable feynman/no-local-mutation */

export function hasFlowArrow(text: string): boolean {
  return firstArrow(text, 0) !== undefined;
}

// The token list holds the shortest form of each arrow, so a longer shaft
// (`──→`, `───>`, `--->`) is matched one or more characters into the arrow.
// An arrow starts at its shaft: padding inserted before it, or a row split at
// it, then never separates the shaft from the head. A left head written right
// against the shaft (`←──→`, `<──>`, `<-->`) belongs to the arrow too. The walk
// back reads each shaft character once, so a long run of `-` or `─` costs linear
// time.
/* eslint-disable feynman/no-local-mutation -- A local cursor walks back over the arrow shaft and
   reads each character once, so a long run of - or ─ costs linear time. Test:
   tests/lint-bounded-work.test.ts. */
export function arrowStart(line: string, index: number): number {
  const shaft = line[index] === '-' ? '-' : '─';
  let start = index;
  while (start > 0 && line[start - 1] === shaft) start--;
  const before = line[start - 1];
  return before === '<' || before === '←' ? start - 1 : start;
}
/* eslint-enable feynman/no-local-mutation */

// The first arrow of a line, from the start of its shaft to just past its head.
export function flowArrowSpan(line: string): { start: number; end: number } | undefined {
  const first = firstArrow(line, 0);
  if (first === undefined) return undefined;
  return { start: arrowStart(line, first.index), end: first.index + first.length };
}

export function flowArrowIndex(line: string): number {
  return flowArrowSpan(line)?.start ?? -1;
}

export function hasExactlyOneArrow(line: string): boolean {
  const first = firstArrow(line, 0);
  return first !== undefined && firstArrow(line, first.index + first.length) === undefined;
}
