// Keep the first opening bracket, including nested openings in the label.
// Each delimiter search resumes after the previous closing bracket.
/* eslint-disable feynman/no-local-mutation -- A local cursor advances past each closing bracket to
   scan labels in one forward pass. Test: tests/diagram-properties.test.ts. */
export function* boxes(text: string): Generator<{ start: number; end: number }> {
  for (let cursor = 0; cursor < text.length;) {
    const start = text.indexOf('[', cursor);
    if (start < 0) return;
    const close = text.indexOf(']', start + 1);
    if (close < 0) return;
    if (close > start + 1) yield { start, end: close + 1 };
    cursor = close + 1;
  }
}
/* eslint-enable feynman/no-local-mutation */
