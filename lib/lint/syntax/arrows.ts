// Token offsets are UTF-16 indices, as used by String.slice.
const FLOW_ARROWS = ['─→', '→', '──>', '-->'] as const;

function firstArrow(line: string, from: number): { index: number; length: number } | undefined {
  return FLOW_ARROWS.reduce<{ index: number; length: number } | undefined>((earliest, token) => {
    const index = line.indexOf(token, from);
    if (index === -1 || (earliest !== undefined && index >= earliest.index)) return earliest;
    return { index, length: token.length };
  }, undefined);
}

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
export function arrowStart(line: string, index: number): number {
  const shaft = line[index] === '-' ? '-' : '─';
  let start = index;
  while (start > 0 && line[start - 1] === shaft) start--;
  const before = line[start - 1];
  return before === '<' || before === '←' ? start - 1 : start;
}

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
