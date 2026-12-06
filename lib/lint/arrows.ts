// Token offsets are UTF-16 indices, as used by String.slice.
const FLOW_ARROWS = ['─→', '→', '──>', '-->'] as const;

function firstArrow(line: string, from: number): { index: number; length: number } | undefined {
  let first;
  for (const token of FLOW_ARROWS) {
    const index = line.indexOf(token, from);
    if (index !== -1 && (first === undefined || index < first.index))
      first = { index, length: token.length };
  }
  return first;
}

export function hasFlowArrow(text: string): boolean {
  return flowArrowIndex(text) !== -1;
}

// The token list holds the shortest form of each arrow, so a longer shaft
// (`──→`, `───>`, `--->`) is matched one or more characters into the arrow.
// An arrow starts at its shaft: padding inserted before it, or a row split at
// it, then never separates the shaft from the head.
export function arrowStart(line: string, index: number): number {
  const shaft = line[index] === '-' ? /-+$/u : /─+$/u;
  return index - (shaft.exec(line.slice(0, index))?.[0].length ?? 0);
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
