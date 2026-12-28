import { autofix, autofixWithFrames } from './autofix.ts';
import { fenceOpening, OUTSIDE_FENCE, splitLines } from './syntax/fences.ts';
import { blockChange } from './syntax/markdown-blocks.ts';

export function verifiedFix(before: string): string {
  const options = { processFenced: true, convertL11: true, convertL15: true };
  const { after, frames } = autofixWithFrames(before, options);
  if (after === before) return before;
  const lines = splitLines(before);
  const risk = frames
    .map(({ line, fence, original, replacement }) => {
      // A two-line block can straddle either edge of the frame.
      const prior = lines[line - 2] ?? '';
      const above = fenceOpening(prior) === undefined ? prior : '';
      const below = lines[line - 1 + splitLines(original).length] ?? '';
      const context = (body: string) => [above, body, below].join('\n');
      return { line, reason: blockChange(context(original), context(replacement), fence) };
    })
    .find(({ reason }) => reason !== undefined);
  const location = risk === undefined ? '' : ` at line ${String(risk.line)}`;
  if (autofix(after, options) !== after)
    throw new Error('a second pass would change the file' + location);
  const change = risk?.reason ?? blockChange(before, after, OUTSIDE_FENCE);
  if (change !== undefined) throw new Error('the fix would change ' + change + location);
  return after;
}
