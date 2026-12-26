import { detectAndFixJunctions, JUNCTION_RE } from './fix/align-junctions.ts';
import { detectAndFixArrows, detectAndFixSeparators } from './fix/align-rows.ts';
import {
  autofixFrame,
  autofixFrameToDotLeader,
  autofixFrameToPlain,
  type FrameNodeFull,
  isL11Eligible,
} from './fix/autofix-frames.ts';
import { frameIndent, type FrameInfo, iterateFrames } from './frames.ts';
import { hasFlowArrow } from './syntax/arrows.ts';
import {
  advanceFence,
  type FenceState,
  isProtectedFenceBody,
  nextFenceLine,
  OUTSIDE_FENCE,
  splitLines,
} from './syntax/fences.ts';
import { visualWidth } from './width.ts';

export type { FrameNodeFull };
export { autofixFrame, autofixFrameToDotLeader, autofixFrameToPlain, visualWidth };

interface FrameRewrite {
  readonly line: number;
  readonly fence: FenceState;
  readonly original: string;
  readonly replacement: string;
}

export interface AutofixOptions {
  readonly processFenced?: boolean;
  readonly convertL11?: boolean;
  readonly convertL15?: boolean;
}

interface FrameFixFlags {
  readonly processFenced: boolean;
  readonly convertL11: boolean;
  readonly convertL15: boolean;
}

// The line ending of a file whose every line ends with CRLF, or every line
// with CR; undefined for LF or mixed endings.
function soleCrEnding(text: string): string | undefined {
  const ending = /\r\n?/.exec(text)?.[0];
  return ending !== undefined && splitLines(text).join(ending) === text ? ending : undefined;
}

function hasFixableSyntax(text: string): boolean {
  return text.includes('┌') || hasFlowArrow(text) || JUNCTION_RE.test(text) || text.includes('─');
}

function shouldConvertToDotLeader(inner: readonly string[], flags: FrameFixFlags): boolean {
  return flags.convertL11 && isL11Eligible(inner);
}

// Dispatch priority: L15 (plain) > L11 (dot-leader) > alignment.
// If L15 declines (complex/status/single — result still contains ┌),
// fall through to L11 so status frames still get dot-leader conversion.
function rewriteFrameNode(node: FrameNodeFull, flags: FrameFixFlags): string {
  if (!flags.convertL15) {
    return shouldConvertToDotLeader(node.inner, flags)
      ? autofixFrameToDotLeader(node)
      : autofixFrame(node);
  }
  const l15 = autofixFrameToPlain(node);
  if (!l15.includes('┌')) return l15;
  return shouldConvertToDotLeader(node.inner, flags) ? autofixFrameToDotLeader(node) : l15;
}

function hasUnclassifiedBetweenRows(
  lines: readonly string[],
  range: { readonly start: number; readonly end: number },
  inner: readonly string[],
): boolean {
  const borderedRows = new Set(inner);
  return lines
    .slice(range.start, range.end)
    .some((row) => row.trim() !== '' && !borderedRows.has(row));
}

interface FrameRewriteStep {
  readonly emitted: readonly string[];
  readonly nextIndex: number;
}

interface ClosedFrameRequest {
  readonly index: number;
  readonly segmentStart: number;
  readonly frame: FrameInfo | undefined;
}

function emptyFrameStep(
  line: string,
  bottom: string | undefined,
  nextIndex: number,
): FrameRewriteStep {
  return { emitted: bottom === undefined ? [line] : [line, bottom], nextIndex };
}

function rewriteOpenedFrame(
  lines: readonly string[],
  request: ClosedFrameRequest,
  flags: FrameFixFlags,
): FrameRewriteStep {
  const { index, segmentStart, frame } = request;
  const line = lines[index] ?? '';
  if (frame === undefined || frame.closeLi === -1) {
    return { emitted: [line], nextIndex: index + 1 };
  }
  const closeLi = segmentStart + frame.closeLi;
  if (hasUnclassifiedBetweenRows(lines, { start: index + 1, end: closeLi }, frame.inner)) {
    return { emitted: lines.slice(index, closeLi + 1), nextIndex: closeLi + 1 };
  }
  const bottom = lines[closeLi];
  if (frame.inner.length === 0) return emptyFrameStep(line, bottom, closeLi + 1);
  if (bottom === undefined) return { emitted: [], nextIndex: lines.length };
  const node: FrameNodeFull = {
    kind: 'frame',
    top: line,
    inner: frame.inner,
    bottom,
    indent: frame.indent,
  };
  return { emitted: [rewriteFrameNode(node, flags)], nextIndex: closeLi + 1 };
}

interface WalkCursor {
  readonly index: number;
  readonly fence: FenceState;
}

interface FrameReader {
  readonly reset: () => void;
  readonly next: (
    index: number,
    fence: FenceState,
  ) => { readonly segmentStart: number; readonly frame: FrameInfo | undefined };
}

function createFrameReader(lines: readonly string[]): FrameReader {
  let segmentStart = 0;
  let frames: ReturnType<typeof iterateFrames> | undefined;
  return {
    reset: () => {
      frames = undefined;
    },
    next: (index, fence) => {
      if (frames === undefined) {
        segmentStart = index;
        frames = iterateFrames(lines.slice(index, nextFenceLine(lines, index + 1, fence)));
      }
      const step = frames.next();
      return { segmentStart, frame: step.done === true ? undefined : step.value };
    },
  };
}

interface WalkContext {
  readonly lines: readonly string[];
  readonly flags: FrameFixFlags;
  readonly reader: FrameReader;
}

interface WalkStep {
  readonly cursor: WalkCursor;
  readonly emitted: readonly string[];
  readonly frame?: FrameRewrite;
}

function advanceWalkCursor(ctx: WalkContext, cursor: WalkCursor): WalkStep {
  const line = ctx.lines[cursor.index] ?? '';
  const step = advanceFence(cursor.fence, line);
  if (step.endedContainer) ctx.reader.reset();
  if (step.fenceLine) {
    ctx.reader.reset();
    return { cursor: { index: cursor.index + 1, fence: step.state }, emitted: [line] };
  }
  if (
    isProtectedFenceBody(step.state, ctx.flags.processFenced) ||
    frameIndent(line) === undefined
  ) {
    return { cursor: { index: cursor.index + 1, fence: step.state }, emitted: [line] };
  }
  const { segmentStart, frame } = ctx.reader.next(cursor.index, step.state);
  const rewrite = rewriteOpenedFrame(
    ctx.lines,
    { index: cursor.index, segmentStart, frame },
    ctx.flags,
  );

  return {
    cursor: { index: rewrite.nextIndex, fence: step.state },
    emitted: rewrite.emitted,
    frame: describeFrame(ctx, { index: cursor.index, fence: step.state }, rewrite),
  };
}

function describeFrame(
  ctx: WalkContext,
  cursor: WalkCursor,
  rewrite: FrameRewriteStep,
): FrameRewrite {
  return {
    line: cursor.index + 1,
    fence: cursor.fence,
    original: ctx.lines.slice(cursor.index, rewrite.nextIndex).join('\n'),
    replacement: rewrite.emitted.join('\n'),
  };
}

function rewriteDocumentFrames(
  lines: readonly string[],
  flags: FrameFixFlags,
): readonly WalkStep[] {
  const out: WalkStep[] = [];
  const ctx: WalkContext = { lines, flags, reader: createFrameReader(lines) };
  let cursor: WalkCursor = { index: 0, fence: OUTSIDE_FENCE };
  while (cursor.index < lines.length) {
    const next = advanceWalkCursor(ctx, cursor);
    out.push(next);
    cursor = next.cursor;
  }
  return out;
}

// Walk text, locate frame regions (sequence of lines starting with ┌ … ending
// with └), build node objects, and rewrite each region in place.
//
// Two orthogonal opt-ins, both default OFF to keep programmatic use conservative:
//   - opts.processFenced — also process frames inside plain ``` fenced blocks.
//     Fences with a language tag are never rewritten.
//   - opts.convertL11 — for L11-eligible frames (1-5 inner lines, no nested
//     tree, no embedded table column), convert to dot-leader list.
export function autofix(text: string, opts?: AutofixOptions): string {
  return autofixWithFrames(text, opts).after;
}

export function autofixWithFrames(
  text: string,
  opts?: AutofixOptions,
): { after: string; frames: readonly FrameRewrite[] } {
  // Lines split at LF below, so a CRLF or CR file is fixed as LF and keeps its ending.
  const ending = soleCrEnding(text);
  if (ending !== undefined) {
    const result = autofixWithFrames(splitLines(text).join('\n'), opts);
    return { ...result, after: result.after.replaceAll('\n', ending) };
  }
  if (!text || !hasFixableSyntax(text)) return { after: text, frames: [] };

  const flags: FrameFixFlags = {
    processFenced: opts?.processFenced === true,
    convertL11: opts?.convertL11 === true,
    convertL15: opts?.convertL15 === true,
  };
  const steps = rewriteDocumentFrames(text.split('\n'), flags);
  const framesFixed = steps.flatMap((step) => step.emitted).join('\n');
  const frames = steps.flatMap((step) => step.frame ?? []);
  const arrowsFixed = detectAndFixArrows(framesFixed, flags.processFenced);
  const junctionsFixed = detectAndFixJunctions(arrowsFixed, flags.processFenced);
  return { after: detectAndFixSeparators(junctionsFixed, flags.processFenced), frames };
}
