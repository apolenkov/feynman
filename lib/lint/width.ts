// lib/lint/width.ts — single source of truth for visual-width calculations.
// Used by rules.ts (L01, L08, L09) and autofix.ts. Zero deps. ESM only.

const ESC = String.fromCodePoint(0x1b);
const ANSI_AT_START_RE = new RegExp(`^${ESC}\\[[0-9;]*m`);
const ZERO_WIDTH_RE = /[\u0300-\u036f]|[\u200b-\u200f]|[\u20d0-\u20ff]|[\ufe00-\ufe0f]|\ufeff/u;

export interface VisualCharacter {
  readonly character: string;
  readonly column: number;
  readonly sourceColumn: number;
}

// East_Asian_Width=W/F ranges from Unicode 17.0 (EastAsianWidth-17.0.0.txt) that the
// legacy CJK/emoji chain in isWide() does not cover: emoji-presentation symbols in the
// BMP (U+231A watch, U+231B hourglass, U+2705, U+2B50 ...), SMP emoji blocks (U+1F680 ..., U+1FA70 ...)
// and the Tangut/Kana/Nushu supplements. Flat sorted [low, high, ...] pairs; A (ambiguous)
// is deliberately excluded so box drawing and arrows keep one column.
const WIDE_RANGES: readonly number[] = [
  0x231a, 0x231b, 0x2329, 0x232a, 0x23e9, 0x23ec, 0x23f0, 0x23f0, 0x23f3, 0x23f3, 0x25fd, 0x25fe,
  0x2614, 0x2615, 0x2630, 0x2637, 0x2648, 0x2653, 0x267f, 0x267f, 0x268a, 0x268f, 0x2693, 0x2693,
  0x26a1, 0x26a1, 0x26aa, 0x26ab, 0x26bd, 0x26be, 0x26c4, 0x26c5, 0x26ce, 0x26ce, 0x26d4, 0x26d4,
  0x26ea, 0x26ea, 0x26f2, 0x26f3, 0x26f5, 0x26f5, 0x26fa, 0x26fa, 0x26fd, 0x26fd, 0x2705, 0x2705,
  0x270a, 0x270b, 0x2728, 0x2728, 0x274c, 0x274c, 0x274e, 0x274e, 0x2753, 0x2755, 0x2757, 0x2757,
  0x2795, 0x2797, 0x27b0, 0x27b0, 0x27bf, 0x27bf, 0x2b1b, 0x2b1c, 0x2b50, 0x2b50, 0x2b55, 0x2b55,
  0x4dc0, 0x4dff, 0xfe50, 0xfe52, 0xfe54, 0xfe66, 0xfe68, 0xfe6b, 0x16fe0, 0x16fe4, 0x16ff0,
  0x16ff6, 0x17000, 0x18cd5, 0x18cff, 0x18d1e, 0x18d80, 0x18df2, 0x1aff0, 0x1aff3, 0x1aff5, 0x1affb,
  0x1affd, 0x1affe, 0x1b000, 0x1b122, 0x1b132, 0x1b132, 0x1b150, 0x1b152, 0x1b155, 0x1b155, 0x1b164,
  0x1b167, 0x1b170, 0x1b2fb, 0x1d300, 0x1d356, 0x1d360, 0x1d376, 0x1f004, 0x1f004, 0x1f0cf, 0x1f0cf,
  0x1f18e, 0x1f18e, 0x1f191, 0x1f19a, 0x1f200, 0x1f202, 0x1f210, 0x1f23b, 0x1f240, 0x1f248, 0x1f250,
  0x1f251, 0x1f260, 0x1f265, 0x1f680, 0x1f6c5, 0x1f6cc, 0x1f6cc, 0x1f6d0, 0x1f6d2, 0x1f6d5, 0x1f6d8,
  0x1f6dc, 0x1f6df, 0x1f6eb, 0x1f6ec, 0x1f6f4, 0x1f6fc, 0x1f7e0, 0x1f7eb, 0x1f7f0, 0x1f7f0, 0x1fa70,
  0x1fa7c, 0x1fa80, 0x1fa8a, 0x1fa8e, 0x1fac6, 0x1fac8, 0x1fac8, 0x1facd, 0x1fadc, 0x1fadf, 0x1faea,
  0x1faef, 0x1faf8,
];

/** Binary search over the flat sorted [low, high, ...] pairs: O(log n) per code point. */
function inWideRanges(code: number, low = 0, high = WIDE_RANGES.length / 2 - 1): boolean {
  if (low > high) return false;
  const mid = (low + high) >> 1;
  if (code < (WIDE_RANGES[mid * 2] ?? 0)) return inWideRanges(code, low, mid - 1);
  if (code > (WIDE_RANGES[mid * 2 + 1] ?? 0)) return inWideRanges(code, mid + 1, high);
  return true;
}

export function isWide(code: number): boolean {
  return (
    (code >= 0x1100 && code <= 0x115f) ||
    (code >= 0x2e80 && code <= 0x303e) ||
    (code >= 0x3040 && code <= 0x33ff) ||
    (code >= 0x3400 && code <= 0x4dbf) ||
    (code >= 0x4e00 && code <= 0xa4cf) ||
    (code >= 0xa960 && code <= 0xa97f) ||
    (code >= 0xac00 && code <= 0xd7ff) ||
    (code >= 0xf900 && code <= 0xfaff) ||
    (code >= 0xfe10 && code <= 0xfe1f) ||
    (code >= 0xfe30 && code <= 0xfe4f) ||
    (code >= 0xff00 && code <= 0xff60) ||
    (code >= 0xffe0 && code <= 0xffe6) ||
    (code >= 0x1f300 && code <= 0x1f64f) ||
    (code >= 0x1f900 && code <= 0x1f9ff) ||
    (code >= 0x20000 && code <= 0x2fffd) ||
    (code >= 0x30000 && code <= 0x3fffd) ||
    (code >= 0x231a && inWideRanges(code))
  );
}

/**
 * Single-pass terminal-column scanner. The local cursor and result buffer are
 * owned by this call so ANSI sequences and Unicode code points are processed
 * in linear time without copying the remaining suffix on every character.
 */
/* eslint-disable feynman/no-local-mutation -- Owned UTF-16/display cursors and result buffer
   process ANSI sequences and code points once; source coordinates remain separate from display
   columns. Test: tests/lint-document.test.ts. */
export function visualCharacters(line: string): readonly VisualCharacter[] {
  const characters: VisualCharacter[] = [];
  let column = 0;
  let offset = 0;

  while (offset < line.length) {
    if (line.charCodeAt(offset) === 0x1b && line[offset + 1] === '[') {
      const ansi = ANSI_AT_START_RE.exec(line.slice(offset))?.[0];
      if (ansi !== undefined) {
        offset += ansi.length;
        continue;
      }
    }

    const code = line.codePointAt(offset);
    if (code === undefined) break;
    const character = String.fromCodePoint(code);
    const sourceColumn = offset + 1;
    offset += character.length;

    if (ZERO_WIDTH_RE.test(character)) {
      characters.push({ character, column, sourceColumn });
      continue;
    }
    column += columnsOf(code, line.codePointAt(offset));
    characters.push({ character, column, sourceColumn });
  }

  return characters;
}
/* eslint-enable feynman/no-local-mutation */

// U+FE0F asks for emoji presentation, which terminals draw two columns wide,
// so a narrow base such as U+26A0 followed by it takes two columns.
function columnsOf(code: number, next: number | undefined): number {
  return isWide(code) || next === 0xfe0f ? 2 : 1;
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
