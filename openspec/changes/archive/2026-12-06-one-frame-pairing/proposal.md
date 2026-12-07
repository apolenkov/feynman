## Why

Four pieces of code pair the opening and closing rows of an ASCII frame. `lib/lint/frames.ts` holds two of them: `iterateFrames`, used by autofix, L11, L12, L13, L15 and `--explain`, and `nextFrame`, a slower copy that only a test calls. L08 tracks an open frame with its own loop, and L09 indexes closing rows by column with its own maps. Autofix repeats the opening-row pattern of `frames.ts`. Each copy needs its own registry records, and the spec names `nextFrame`, a function production code no longer calls.

## What Changes

- `lib/lint/frames.ts` gets one pairing function, `pairFrames`: an opening row pairs with the nearest later closing row that has the same key, and a frame inside a closed frame is skipped. `iterateFrames` keys whole-row frames by indent with it. L09 keys rows holding `┌`/`┐` and `└`/`┘` by the column of the left corner, and L08 gives such rows one key, so both keep their current results.
- `nextFrame` is removed; the property test that compared `iterateFrames` with it compares with a plain reference in the test.
- Autofix asks `frames.ts` whether a row opens a frame instead of repeating the pattern.
- Registry records for the removed loops go; one record covers `pairFrames` and two cover the rows of an `iterateFrames` frame, which are read only on request because the rows after unclosed openers overlap.

## Impact

Affects `lib/lint/frames.ts`, `lib/lint/frame-geometry.ts`, `lib/lint/autofix.ts`, `tests/lint-bounded-work.test.ts`, `tests/autofix.test.ts`, `tests/fixtures/mutation-policy.json`, `tests/fixtures/size-policy.json` and `eslint-suppressions.json`. Lint, `--fix` and `--explain` output on the tracked Markdown files is unchanged.

## Non-goals

- Making L08 pair frames as L09 does. The requirement below names L08 among the users of the frame definition, but L08 closes a frame at the next row holding `└` and `┘` in any column and checks an unclosed frame to the end of the block. Pairing it by column would drop three L08 diagnostics on the tracked files: one in prose of an archived spec, two on an unclosed frame that L01 already reports.
- L01, which matches single corners rather than rows.
- The inner-row filter of L15 (rows that start with `│`), which differs from the fully bordered rows of the frame definition.
