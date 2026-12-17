// lib/lint/width.ts — single source of truth for visual-width calculations.
// Used by rules.ts (L01, L08, L09) and autofix.ts. Zero deps. ESM only.

const ESC_CODE = 0x1b;
const EMOJI_PRESENTATION_SELECTOR = 0xfe0f;
const HEX_RADIX = 16;
const MIN_WIDE_CODE_POINT = 0x1100;

const ESC = String.fromCodePoint(ESC_CODE);
const ANSI_AT_START_RE = new RegExp(`^${ESC}\\[[0-9;]*m`);
const ZERO_WIDTH_RE = /[\u0300-\u036f]|[\u200b-\u200f]|[\u20d0-\u20ff]|[\ufe00-\ufe0f]|\ufeff/u;

export interface VisualCharacter {
  readonly character: string;
  readonly column: number;
  readonly sourceColumn: number;
}

// East_Asian_Width=W/F ranges from Unicode 17.0 (EastAsianWidth-17.0.0.txt) combined with
// the CJK, full-width, and emoji blocks. Each token is a single hex code point or inclusive
// low-high hex pair in ascending order; A (ambiguous) is deliberately excluded so box
// drawing and arrows keep one column.
const WIDE_RANGE_SPEC = [
  '1100-115f 231a-231b 2329-232a 23e9-23ec 23f0 23f3 25fd-25fe',
  '2614-2615 2630-2637 2648-2653 267f 268a-268f 2693 26a1 26aa-26ab',
  '26bd-26be 26c4-26c5 26ce 26d4 26ea 26f2-26f3 26f5 26fa 26fd',
  '2705 270a-270b 2728 274c 274e 2753-2755 2757 2795-2797 27b0 27bf',
  '2b1b-2b1c 2b50 2b55 2e80-303e 3040-33ff 3400-4dbf 4dc0-4dff',
  '4e00-a4cf a960-a97f ac00-d7ff f900-faff fe10-fe1f fe30-fe4f',
  'fe50-fe52 fe54-fe66 fe68-fe6b ff00-ff60 ffe0-ffe6',
  '16fe0-16fe4 16ff0-16ff6 17000-18cd5 18cff-18d1e 18d80-18df2',
  '1aff0-1aff3 1aff5-1affb 1affd-1affe 1b000-1b122 1b132 1b150-1b152',
  '1b155 1b164-1b167 1b170-1b2fb 1d300-1d356 1d360-1d376',
  '1f004 1f0cf 1f18e 1f191-1f19a 1f200-1f202 1f210-1f23b 1f240-1f248',
  '1f250-1f251 1f260-1f265 1f300-1f64f 1f680-1f6c5 1f6cc 1f6d0-1f6d2',
  '1f6d5-1f6d8 1f6dc-1f6df 1f6eb-1f6ec 1f6f4-1f6fc 1f7e0-1f7eb 1f7f0',
  '1f900-1f9ff 1fa70-1fa7c 1fa80-1fa8a 1fa8e-1fac6 1fac8 1facd-1fadc',
  '1fadf-1faea 1faef-1faf8 20000-2fffd 30000-3fffd',
].join(' ');

function parseWideRanges(spec: string): readonly number[] {
  return spec.split(' ').flatMap((token) => {
    const [startHex, endHex] = token.split('-');
    const low = Number.parseInt(startHex ?? '0', HEX_RADIX);
    const high = endHex === undefined ? low : Number.parseInt(endHex, HEX_RADIX);
    return [low, high];
  });
}

const WIDE_RANGES: readonly number[] = parseWideRanges(WIDE_RANGE_SPEC);

/** Binary search over the flat sorted [low, high, ...] pairs: O(log n) per code point. */
function inWideRanges(code: number, low = 0, high = WIDE_RANGES.length / 2 - 1): boolean {
  if (low > high) return false;
  const mid = (low + high) >> 1;
  if (code < (WIDE_RANGES[mid * 2] ?? 0)) return inWideRanges(code, low, mid - 1);
  if (code > (WIDE_RANGES[mid * 2 + 1] ?? 0)) return inWideRanges(code, mid + 1, high);
  return true;
}

export function isWide(code: number): boolean {
  return code >= MIN_WIDE_CODE_POINT && inWideRanges(code);
}

function ansiSequenceLength(line: string, offset: number): number {
  if (line.charCodeAt(offset) !== ESC_CODE || line[offset + 1] !== '[') return 0;
  return ANSI_AT_START_RE.exec(line.slice(offset))?.[0].length ?? 0;
}

// U+FE0F asks for emoji presentation, which terminals draw two columns wide,
// so a narrow base such as U+26A0 followed by it takes two columns.
function columnsOf(code: number, next: number | undefined): number {
  return isWide(code) || next === EMOJI_PRESENTATION_SELECTOR ? 2 : 1;
}

interface VisualStep {
  readonly nextOffset: number;
  readonly column: number;
  readonly entry?: VisualCharacter;
}

function nextVisualStep(line: string, offset: number, column: number): VisualStep {
  const ansiLength = ansiSequenceLength(line, offset);
  if (ansiLength > 0) return { nextOffset: offset + ansiLength, column };

  const code = line.codePointAt(offset);
  if (code === undefined) return { nextOffset: line.length, column };

  const character = String.fromCodePoint(code);
  const nextOffset = offset + character.length;
  const width = ZERO_WIDTH_RE.test(character) ? 0 : columnsOf(code, line.codePointAt(nextOffset));
  const nextColumn = column + width;
  return {
    nextOffset,
    column: nextColumn,
    entry: { character, column: nextColumn, sourceColumn: offset + 1 },
  };
}

/**
 * Single-pass terminal-column scanner. The local cursor and result buffer are
 * owned by this call so ANSI sequences and Unicode code points are processed
 * in linear time without copying the remaining suffix on every character.
 */
export function visualCharacters(line: string): readonly VisualCharacter[] {
  const characters: VisualCharacter[] = [];
  let column = 0;
  let offset = 0;

  while (offset < line.length) {
    const step = nextVisualStep(line, offset, column);
    offset = step.nextOffset;
    column = step.column;
    if (step.entry !== undefined) characters.push(step.entry);
  }

  return characters;
}

export function visualWidth(line: string | undefined | null): number {
  if (line === undefined || line === null || line.length === 0) return 0;
  return visualCharacters(line).at(-1)?.column ?? 0;
}

export function lastVisualColumnOf(line: string, character: string): number {
  return (
    visualCharacters(line)
      .filter((entry) => entry.character === character)
      .at(-1)?.column ?? -1
  );
}

export function firstVisualColumnOf(line: string, character: string): number {
  return visualCharacters(line).find((entry) => entry.character === character)?.column ?? -1;
}
