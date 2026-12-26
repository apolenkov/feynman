import { type Issue, issue } from '../lint-diagnostics.ts';
import { boxes } from '../syntax/boxes.ts';
import {
  afterFenceLine,
  fenceOpening,
  nextFenceLine,
  OUTSIDE_FENCE,
  splitLines,
} from '../syntax/fences.ts';

// ---------------------------------------------------------------------------
// L07 — No mermaid + ASCII mix
// If ``` mermaid ``` block exists alongside ASCII diagram, flag.
// This rule operates on fullText, not a single AST node.
// ---------------------------------------------------------------------------
const LINE_BREAK_CHARS = new Set(['\n', '\r', '\u2028', '\u2029']);
const MERMAID_FENCE_RE = /^mermaid\b/iu;

interface FlowFlags {
  readonly left: boolean;
  readonly arrow: boolean;
}

function opensRightBox(text: string, i: number, arrow: boolean): boolean {
  return arrow && text[i] === '[' && text[i + 1] !== ']';
}

function updateFlowFlags(text: string, i: number, flags: FlowFlags): FlowFlags {
  const ch = text[i] ?? '';
  if (LINE_BREAK_CHARS.has(ch)) return { left: false, arrow: false };
  if (flags.left && text.startsWith('-->', i)) return { left: true, arrow: true };
  return flags;
}

function nextBoxEnd(
  result: Readonly<IteratorResult<{ readonly end: number }>>,
): number | undefined {
  return result.done === true ? undefined : result.value.end;
}

// Labels can span line breaks. Only the gaps on either side of the arrow
// must be on one line. A nested opening can also start the right label.
function hasAsciiFlow(text: string): boolean {
  const labels = boxes(text);
  let next = labels.next();
  const lastClose = text.lastIndexOf(']');
  let flags: FlowFlags = { left: false, arrow: false };
  for (let i = 0; i < lastClose; i++) {
    if (nextBoxEnd(next) === i) {
      flags = { left: true, arrow: flags.arrow };
      next = labels.next();
    }
    if (opensRightBox(text, i, flags.arrow)) return true;
    flags = updateFlowFlags(text, i, flags);
  }
  return false;
}

function isMermaidFenceLine(line: string): boolean {
  return MERMAID_FENCE_RE.test(fenceOpening(line)?.info ?? '');
}

// Index of the first line that opens a ```mermaid block, found with the shared
// fence model, so a ```mermaid line inside another block is content; -1 if none.
function mermaidFenceIndex(lines: readonly string[]): number {
  let open = nextFenceLine(lines, 0, OUTSIDE_FENCE);
  while (open < lines.length) {
    const line = lines[open] ?? '';
    if (isMermaidFenceLine(line)) return open;
    const fence = fenceOpening(line) ?? OUTSIDE_FENCE;
    const close = nextFenceLine(lines, open + 1, fence);
    open = nextFenceLine(lines, afterFenceLine(lines, close, fence), OUTSIDE_FENCE);
  }
  return -1;
}

function mermaidBlockLines(lines: readonly string[], open: number, end: number): readonly string[] {
  const line = lines[open] ?? '';
  return isMermaidFenceLine(line)
    ? Array.from({ length: end - open + 1 }, () => '')
    : lines.slice(open, end + 1);
}

// Text with every mermaid block (fences and body) blanked out. Non-mermaid
// fenced blocks and prose are retained so an ASCII Visual before or after a
// mermaid block still counts.
function textOutsideMermaidBlocks(lines: readonly string[]): string {
  const chunks: (readonly string[])[] = [];
  let open = nextFenceLine(lines, 0, OUTSIDE_FENCE);
  let from = 0;
  while (open < lines.length) {
    chunks.push(lines.slice(from, open));
    const line = lines[open] ?? '';
    const fence = fenceOpening(line) ?? OUTSIDE_FENCE;
    const close = nextFenceLine(lines, open + 1, fence);
    from = afterFenceLine(lines, close, fence);
    chunks.push(mermaidBlockLines(lines, open, from - 1));
    open = nextFenceLine(lines, from, OUTSIDE_FENCE);
  }
  chunks.push(lines.slice(from));
  return chunks.flat().join('\n');
}

function checkNoMermaidMix(fullText: string): Issue[] {
  if (!fullText) return [];
  const lines = splitLines(fullText);
  const mermaidIndex = mermaidFenceIndex(lines);
  if (mermaidIndex === -1) return [];

  const outsideMermaid = textOutsideMermaidBlocks(lines);
  const hasAscii =
    /[┌┐└┘─│├┤┬┴┼→←↑↓▲▼]/.test(outsideMermaid) ||
    /[├└]──/.test(outsideMermaid) ||
    hasAsciiFlow(outsideMermaid);
  if (!hasAscii) return [];

  const mermaidLine = mermaidIndex + 1;
  return [
    issue({
      rule: 'L07',
      severity: 'warn',
      line: mermaidLine,
      column: 1,
      message: `Response mixes Mermaid (line ${String(mermaidLine)}) and ASCII diagrams — use one format only`,
      suggestion: `Remove the \`\`\`mermaid block and use ASCII diagrams throughout`,
    }),
  ];
}

export { checkNoMermaidMix as L07_no_mermaid_mix };
