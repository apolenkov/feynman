// Keep the first opening bracket, including nested openings in the label.
// Each delimiter search resumes after the previous closing bracket.
interface BoxStep {
  readonly box: { start: number; end: number } | undefined;
  readonly next: number;
}

function nextBox(text: string, cursor: number): BoxStep | undefined {
  const start = text.indexOf('[', cursor);
  if (start < 0) return undefined;
  const close = text.indexOf(']', start + 1);
  if (close < 0) return undefined;
  const box = close > start + 1 ? { start, end: close + 1 } : undefined;
  return { box, next: close + 1 };
}

export function* boxes(text: string): Generator<{ start: number; end: number }> {
  for (let step = nextBox(text, 0); step !== undefined; step = nextBox(text, step.next)) {
    if (step.box !== undefined) yield step.box;
  }
}
