## Why

L07 currently looks for ASCII Visual indicators throughout the full response, so
characters that appear only inside Mermaid labels can be mistaken for a separate
ASCII Visual. A response that contains only Mermaid can therefore be flagged as a
mixed-format response.

## What Changes

- L07 reports a mix only when a response has a Mermaid fenced block and an ASCII
  Visual outside all Mermaid blocks.
- Content inside Mermaid fences does not count as an ASCII Visual.
- The warning continues to point to the Mermaid opening fence line, and the
  severity remains `warn`.
- Regression tests cover Mermaid-only content with box-drawing and tree
  connector labels, ASCII outside Mermaid, ASCII after Mermaid, and the opening
  fence line.

## Impact

- Affected specs: `diagram-lint`
- Affected code: `lib/lint/flow-rules.ts`
- Affected tests: `tests/lint.test.ts`
